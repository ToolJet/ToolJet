import { QueryRunner } from 'typeorm';
import {
  isSQLModeDisabled,
  transferSequenceOwnershipToTenant,
  transferTableOwnershipToTenant,
} from 'src/helpers/tooljet_db.helper';
import { quoteIdentifier } from './row-default';

/**
 * An empty copy of a physical table, owned by the workspace's role and counting on sequences of its own.
 * Foreign keys and triggers are not copied (`LIKE` skips them). A no-op where the copy already exists.
 */
export async function cloneTable(
  runner: QueryRunner,
  schema: string,
  sourceId: string,
  targetId: string,
  organizationId: string
): Promise<void> {
  const relation = (id: string) => `${quoteIdentifier(schema)}.${quoteIdentifier(id)}`;
  await runner.query(`CREATE TABLE IF NOT EXISTS ${relation(targetId)} (LIKE ${relation(sourceId)} INCLUDING ALL)`);
  if (!isSQLModeDisabled()) {
    await transferTableOwnershipToTenant(runner, schema, targetId, `user_${organizationId}`);
  }

  // LIKE copies a serial column's default verbatim, still counting on the source's sequence. Asked of the catalog,
  // not the sequence's name: Postgres shortens the table id in it when the column name is long.
  // `literal` is the sequence exactly as the expression spells it.
  const serials: { column: string; number: number; expression: string; literal: string }[] = await runner.query(
    `SELECT a.attname AS column, d.adnum AS number, pg_get_expr(d.adbin, d.adrelid) AS expression,
            quote_literal(s.oid::regclass::text) AS literal
       FROM pg_attrdef d
       JOIN pg_depend used ON used.classid = 'pg_attrdef'::regclass AND used.objid = d.oid
                          AND used.refclassid = 'pg_class'::regclass
       JOIN pg_class s ON s.oid = used.refobjid AND s.relkind = 'S'
       JOIN pg_depend owned ON owned.classid = 'pg_class'::regclass AND owned.objid = s.oid
                           AND owned.refobjid = d.adrelid AND owned.deptype = 'a'
       JOIN pg_attribute a ON a.attrelid = d.adrelid AND a.attnum = d.adnum
      WHERE d.adrelid = $1::regclass`,
    [relation(sourceId)]
  );
  const defaults = new Map<number, { column: string; expression: string }>();
  for (const { column, number, expression, literal } of serials) {
    const current = defaults.get(number)?.expression ?? expression;
    if (!current.includes(literal)) throw new Error(`the default of column ${column} can't be copied`);
    // Named by the column's number: its name can hold anything.
    const sequence = relation(`${targetId}_${number}_seq`);
    defaults.set(number, { column, expression: current.split(literal).join(`'${sequence}'`) });
  }
  for (const [number, { column, expression }] of defaults) {
    const sequence = relation(`${targetId}_${number}_seq`);
    await runner.query(`CREATE SEQUENCE IF NOT EXISTS ${sequence}`);
    // OWNED BY needs the sequence and the table to have the same owner.
    if (!isSQLModeDisabled()) {
      await transferSequenceOwnershipToTenant(runner, schema, sequence, `user_${organizationId}`);
    }
    // Only the sequence differs: the rest of the default is the source's own.
    await runner.query(
      `ALTER TABLE ${relation(targetId)} ALTER COLUMN ${quoteIdentifier(column)} SET DEFAULT ${expression}`
    );
    await runner.query(`ALTER SEQUENCE ${sequence} OWNED BY ${relation(targetId)}.${quoteIdentifier(column)}`);
  }
}
