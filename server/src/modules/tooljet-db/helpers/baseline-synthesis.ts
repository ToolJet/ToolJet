import { isUUID } from 'class-validator';
import { QueryRunner } from 'typeorm';
import {
  buildTableSchemaSnapshot,
  TableSchemaSnapshot,
  TableSchemaSnapshotColumn,
  TableSchemaSnapshotConstraint,
  TableSchemaSnapshotForeignKey,
} from '@modules/tooljet-db/helpers/table-schema-snapshot';
import { quoteIdentifier } from './row-default';
import { assertColumnDefinition, assertColumnName, InvalidColumnDefinitionException } from './column-definition';

export interface BaselineMigration {
  sequence: number;
  payload: any;
  resultingSchema: any;
}

/**
 * Pure metadata write: records what the physical table already looks like as one (or two)
 * "baseline" migration rows, fully applied. Never executes DDL against the TJDB — the table's
 * shape already matches what's being recorded. Throws (caller stores the message as
 * baseline_error) for the known unbaselineable cases: missing physical relation, or a foreign
 * key referencing a composite primary key (TJDB's structured-migration format can't represent
 * that shape).
 */
export async function synthesizeBaseline(
  queryRunner: QueryRunner,
  tjdbQueryRunner: QueryRunner,
  schema: string,
  tableId: string,
  configurations: any
): Promise<BaselineMigration[]> {
  const [{ oid }] = await tjdbQueryRunner.query(`SELECT to_regclass($1) AS oid`, [`"${schema}"."${tableId}"`]);
  if (!oid) throw new Error(`physical relation "${schema}"."${tableId}" does not exist`);

  const columnNames = configurations.columns.column_names;
  const snapshot = await buildTableSchemaSnapshot(tjdbQueryRunner, schema, tableId, columnNames);

  // Referenced tables live in this same tenant schema - cross-workspace foreign keys are not
  // reachable through the app (fetchAndCheckIfValidForeignKeyTables scopes candidates to the
  // organization), so the composite-PK check never needs to cross a schema boundary.
  for (const fk of snapshot.foreign_keys) {
    const referencedSnapshot = await buildTableSchemaSnapshot(tjdbQueryRunner, schema, fk.referenced_table, {});
    if (
      referencedSnapshot.primary_key.length > 1 &&
      fk.referenced_column_names.some((c) => referencedSnapshot.primary_key.includes(c))
    ) {
      throw new Error(
        `foreign key "${fk.name}" references composite primary key of "${schema}"."${fk.referenced_table}"`
      );
    }
  }

  // resulting_schema is "shape at authoring time" per migration row, not a shared final shape —
  // the sequence-1 (create) row predates the FKs, so it must not claim them.
  const migrations: BaselineMigration[] = [
    {
      sequence: 1,
      payload: {
        ddl: buildCreateTableDdl(schema, tableId, snapshot.columns, snapshot.primary_key, snapshot.unique_constraints),
        refs: {},
        // Portability contract (also relied on by raw-SQL migrations): the DDL never bakes
        // in a physical relation id. "{{self}}" is the relation this migration is replayed onto;
        // every other placeholder is a key into `refs`, resolved through the FK's co_relation_id
        // to whichever relation stands for that table in the replay target's own environment.
        // column_uuids rides alongside the DDL so replay can assign the same column identities
        // the source table already has, instead of minting fresh ones for the target relation.
        column_uuids: columnNames,
      },
      resultingSchema: {
        columns: snapshot.columns,
        primary_key: snapshot.primary_key,
        unique_constraints: snapshot.unique_constraints,
        indexes: snapshot.indexes,
        foreign_keys: [],
      },
    },
  ];
  if (snapshot.foreign_keys.length) {
    const refs: Record<string, string> = {};
    const ddl = await buildForeignKeyDdl(queryRunner, schema, snapshot.foreign_keys, refs);
    migrations.push({
      sequence: 2,
      payload: { ddl, refs },
      resultingSchema: {
        columns: snapshot.columns,
        primary_key: snapshot.primary_key,
        unique_constraints: snapshot.unique_constraints,
        indexes: snapshot.indexes,
        foreign_keys: snapshot.foreign_keys,
      },
    });
  }

  return migrations;
}

// Schema is baked in as a literal, not a placeholder: TJDB's tenant schema is one per
// organization, shared by every environment - unlike a relation id, it never differs between
// the relation this migration was recorded against and whatever relation replays it.
export function buildCreateTableDdl(
  schema: string,
  tableId: string,
  columns: TableSchemaSnapshotColumn[],
  primaryKeyColumns: string[],
  uniqueConstraints: TableSchemaSnapshotConstraint[] = []
): string {
  const { columns: rewrittenColumns, sequenceDdl, ownershipDdl } = rewriteSerialDefaults(schema, tableId, columns);

  const columnDdl = rewrittenColumns.map((col) => {
    const notNull = col.is_nullable ? '' : ' NOT NULL';
    const withDefault = col.default ? ` DEFAULT ${col.default}` : '';
    return `  ${quoteIdentifier(col.name)} ${col.data_type}${notNull}${withDefault}`;
  });
  if (primaryKeyColumns.length) {
    columnDdl.push(`  PRIMARY KEY (${primaryKeyColumns.map(quoteIdentifier).join(', ')})`);
  }
  // Constraint name is not preserved - Postgres would auto-generate a different one for this
  // relation's id anyway, and every snapshot comparison in this codebase already treats
  // constraint/index names as non-portable. Only the column set has to match.
  for (const constraint of uniqueConstraints) {
    columnDdl.push(`  UNIQUE (${constraint.column_names.map(quoteIdentifier).join(', ')})`);
  }
  const createTable = `CREATE TABLE "${schema}"."{{self}}" (\n${columnDdl.join(',\n')}\n)`;
  return [...sequenceDdl, createTable, ...ownershipDdl].join(';\n');
}

/**
 * A `serial`/identity column's introspected default is `nextval('"<schema>"."<tableId>_..._seq"'::regclass)`
 * - the physical relation id of the table being read from, baked into the sequence name the same
 * way a physical relation id could leak into any other part of generated DDL. Left as a literal, a
 * relation minted from these columns would have its id column default point at the *source's*
 * sequence object - two relations sharing one counter, and a dangling default if the source is later
 * dropped (the sequence is OWNED BY its column). Rewritten here to a `{{self}}`-derived sequence
 * name, to be created fresh for whichever relation this ends up applying to - the same placeholder
 * substitution `{{self}}` already gets for the table name itself.
 *
 * Exported standalone (not just through `buildCreateTableDdl`) so a caller with a `LIKE`-created
 * relation - which inherits the source's default expressions verbatim, sequence name included - can
 * detect and rewrite them the same way generated DDL does, without going through DDL generation at all.
 */
export function rewriteSerialDefaults(
  schema: string,
  tableId: string,
  columns: TableSchemaSnapshotColumn[]
): { columns: TableSchemaSnapshotColumn[]; sequenceDdl: string[]; ownershipDdl: string[] } {
  const sequenceDdl: string[] = [];
  const ownershipDdl: string[] = [];

  const rewritten = columns.map((col) => {
    const suffix = ownSequenceSuffix(schema, tableId, col.default);
    if (!suffix) return col;
    const sequenceRef = `${quoteIdentifier(schema)}.${quoteIdentifier(`{{self}}${suffix}`)}`;
    sequenceDdl.push(`CREATE SEQUENCE ${sequenceRef}`);
    ownershipDdl.push(`ALTER SEQUENCE ${sequenceRef} OWNED BY "${schema}"."{{self}}".${quoteIdentifier(col.name)}`);
    return { ...col, default: `nextval('${sequenceRef.replace(/'/g, "''")}'::regclass)` };
  });

  return { columns: rewritten, sequenceDdl, ownershipDdl };
}

/**
 * A column's default is "its own" sequence only when the sequence name is derived from this
 * exact physical relation id - the pattern Postgres emits for a column it created via
 * `serial`/`GENERATED ... AS IDENTITY`. Returns the suffix after `"<tableId>_"` (e.g. `id_seq`)
 * so the caller can rebuild the same name against `{{self}}`; returns null for every other kind
 * of default (a literal, a different function call, a sequence some other table owns, NULL) -
 * those are copied through unchanged.
 */
function ownSequenceSuffix(schema: string, tableId: string, columnDefault: string | null): string | null {
  if (!columnDefault) return null;
  // Inside the literal a quote in the name is doubled, `"` for the identifier and `'` for the string.
  const match = columnDefault.match(
    new RegExp(`^nextval\\('(?:"${schema}"\\.)?"${tableId}(_(?:[^"']|""|'')+)"'::regclass\\)$`)
  );
  return match ? match[1].replace(/""/g, '"').replace(/''/g, "'") : null;
}

/**
 * A foreign key names its target by physical relation id. For a table created after environments
 * existed that id differs from the table's internal_tables id, so it is mapped through
 * internal_table_relations first. Migration A bakes tables that predate relations: a target it has
 * not reached yet has no relation row, and for every row it does insert relation.id ===
 * internal_table.id, so the relation id is then read as an internal_tables id directly. Normal
 * perform()/replay code resolves through the relation resolver instead.
 */
export async function buildForeignKeyDdl(
  queryRunner: QueryRunner,
  schema: string,
  foreignKeys: TableSchemaSnapshotForeignKey[],
  refs: Record<string, string>
): Promise<string> {
  const coRelationIds = new Map<string, string>();

  for (const fk of foreignKeys) {
    if (coRelationIds.has(fk.referenced_table)) continue;
    const [row] = await queryRunner.query(
      `SELECT co_relation_id FROM internal_tables
       WHERE id = COALESCE((SELECT internal_table_id FROM internal_table_relations WHERE id = $1), $1)`,
      [fk.referenced_table]
    );
    if (!row) throw new Error(`foreign key "${fk.name}" references unknown internal table "${fk.referenced_table}"`);
    coRelationIds.set(fk.referenced_table, row.co_relation_id);
  }

  return buildForeignKeyStatements(schema, foreignKeys, (fk) => coRelationIds.get(fk.referenced_table), refs);
}

/** One statement per key. `refs` is filled with `ref_0..`, one per referenced table in order of first use. */
export function buildForeignKeyStatements(
  schema: string,
  foreignKeys: TableSchemaSnapshotForeignKey[],
  coRelationIdOf: (foreignKey: TableSchemaSnapshotForeignKey) => string,
  refs: Record<string, string>
): string {
  const placeholderByTable = new Map<string, string>();
  const statements: string[] = [];

  for (const fk of foreignKeys) {
    let placeholder = placeholderByTable.get(fk.referenced_table);
    if (!placeholder) {
      placeholder = `ref_${placeholderByTable.size}`;
      placeholderByTable.set(fk.referenced_table, placeholder);
      refs[placeholder] = coRelationIdOf(fk);
    }

    statements.push(
      `ALTER TABLE "${schema}"."{{self}}" ADD CONSTRAINT ${quoteIdentifier(fk.name)} FOREIGN KEY (${fk.column_names
        .map(quoteIdentifier)
        .join(', ')}) REFERENCES "${schema}"."{{${placeholder}}}" (${fk.referenced_column_names
        .map(quoteIdentifier)
        .join(', ')})`
    );
  }

  return statements.join(';\n');
}

const UUID = '[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}';
const AUTHORING_SCHEMA = new RegExp(`(?:CREATE|ALTER) TABLE "(workspace_${UUID})"\\."\\{\\{self\\}\\}"`);
// What replay rewrites by text wherever it finds it: a placeholder, a workspace schema.
const REPLAY_MARKUP = /\{\{[\w.-]+\}\}|"workspace_[0-9a-f-]{36}"/;

/**
 * The payload of a baseline line written elsewhere, rebuilt from the recorded schema (foreign key targets as
 * co_relation_id). The line's ddl only tells the authoring schema and whether the table has a sequence of its own.
 * A line synthesis wrote comes back byte for byte.
 */
export function rebuildBaselinePayload(
  payload: unknown,
  resultingSchema: unknown
): { ddl: string; refs: Record<string, string>; column_uuids?: Record<string, string> } {
  const { ddl, column_uuids: columnUuids } = (payload ?? {}) as { ddl?: unknown; column_uuids?: unknown };
  const snapshot = (resultingSchema ?? {}) as TableSchemaSnapshot;
  const { columns, primary_key, unique_constraints, foreign_keys } = snapshot;
  const schema = typeof ddl === 'string' ? ddl.match(AUTHORING_SCHEMA)?.[1] : undefined;
  const isShaped = [columns, primary_key, unique_constraints, foreign_keys].every(Array.isArray);
  // The create line carries the column ids, the foreign key line the keys.
  if (!schema || !isShaped || (columnUuids !== undefined) === foreign_keys.length > 0) {
    throw new InvalidColumnDefinitionException('this line is not a baseline of its recorded schema');
  }

  if (foreign_keys.length) {
    for (const fk of foreign_keys) {
      for (const name of [fk.name, ...fk.column_names, ...fk.referenced_column_names]) {
        assertPlainName(name);
        // Replay splits the key statements on this to leave some out.
        if (name.includes(';\n')) {
          throw new InvalidColumnDefinitionException(`Invalid name "${name}": it holds the statement separator`);
        }
      }
    }
    const refs: Record<string, string> = {};
    return { ddl: buildForeignKeyStatements(schema, foreign_keys, (fk) => fk.referenced_table, refs), refs };
  }

  for (const column of columns) {
    assertPlainName(column.name);
    assertColumnDefinition({ name: column.name, type: column.data_type, default: column.default }, schema);
    // A sequence default names its schema, which replay is meant to retarget.
    const value = String(column.default ?? '').replace(new RegExp(`^nextval\\('"${schema}"\\.`), '');
    if (REPLAY_MARKUP.test(value)) {
      throw new InvalidColumnDefinitionException(`Invalid default value for column "${column.name}"`);
    }
  }
  [...primary_key, ...unique_constraints.flatMap((constraint) => constraint.column_names)].forEach(assertPlainName);

  // An id can outlive its column: synthesis writes every one the table's settings hold.
  const isColumnMap =
    !!columnUuids &&
    typeof columnUuids === 'object' &&
    !Array.isArray(columnUuids) &&
    Object.values(columnUuids).every((uuid) => isUUID(uuid));
  if (!isColumnMap) {
    throw new InvalidColumnDefinitionException('column_uuids must map column names to uuids');
  }

  const build = (relationId: string) =>
    buildCreateTableDdl(schema, relationId, columns, primary_key, unique_constraints);
  // Another table's sequence can read like an own one, so the relation that gives back the line's text goes first.
  const sameText = columns
    .map((column) => sequenceRelationId(schema, column.default))
    .filter(Boolean)
    .map(build)
    .find((rebuilt) => rebuilt === ddl);

  return {
    ddl: sameText ?? build(ownSequenceRelationId(schema, ddl as string, columns)),
    refs: {},
    column_uuids: columnUuids as Record<string, string>,
  };
}

function assertPlainName(name: string): void {
  assertColumnName(name);
  if (REPLAY_MARKUP.test(quoteIdentifier(name))) {
    throw new InvalidColumnDefinitionException(`Invalid name "${name}": it holds text that replay would rewrite`);
  }
}

// The relation id in the name of the sequence a default reads, when the name carries one.
function sequenceRelationId(schema: string, columnDefault: string | null): string | undefined {
  return String(columnDefault ?? '').match(new RegExp(`^nextval\\('(?:"${schema}"\\.)?"(${UUID})_`))?.[1];
}

// The relation the table was recorded from is only named by its sequence defaults, and another table's sequence reads
// the same: it is the table's own when the ddl creates it.
function ownSequenceRelationId(schema: string, ddl: string, columns: TableSchemaSnapshotColumn[]): string {
  for (const column of columns) {
    const relationId = sequenceRelationId(schema, column.default);
    const suffix = relationId && ownSequenceSuffix(schema, relationId, column.default);
    if (suffix && ddl.includes(`CREATE SEQUENCE ${quoteIdentifier(schema)}.${quoteIdentifier(`{{self}}${suffix}`)};`)) {
      return relationId;
    }
  }
  // No relation has this id, so every sequence default stays as recorded.
  return '00000000-0000-0000-0000-000000000000';
}
