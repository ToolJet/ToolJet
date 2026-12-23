import { findRefusedSqlDrop, findSqlDropTargets } from '@modules/tooljet-db/helpers/sql-drop-targets';

describe('SQL drop targets', () => {
  it('should scan standalone statements and every target in a qualified, quoted list', () => {
    expect(
      findSqlDropTargets(
        'SELECT 1; DrOp /* comment */ TABLE IF EXISTS "workspace"."Order Items", OTHER, "a;""b" CASCADE;'
      )
    ).toEqual([
      { schema: 'workspace', name: 'Order Items' },
      { schema: undefined, name: 'other' },
      { schema: undefined, name: 'a;"b' },
    ]);
  });

  it('should ignore comments, strings, dollar-quoted bodies and quoted identifiers outside a drop', () => {
    expect(
      findSqlDropTargets(`-- DROP TABLE ignored\nSELECT 'text; DROP TABLE ignored', E'escaped\\'; DROP TABLE ignored',
        $$; DROP TABLE ignored;$$, "column; DROP TABLE ignored";
        /* outer /* inner */ DROP TABLE ignored; */ DO $body$ BEGIN EXECUTE 'DROP TABLE ignored'; END $body$;
        DROP VIEW ignored; DROP TABLE actual;`)
    ).toEqual([{ schema: undefined, name: 'actual' }]);
  });

  it('should not mistake dollar signs in unquoted identifiers for a dollar-quoted string', () => {
    expect(findSqlDropTargets('SELECT column$tag$; DROP TABLE actual; SELECT column$tag$;')).toEqual([
      { schema: undefined, name: 'actual' },
    ]);
  });

  it.each([
    ['an escape string continued on the next line', "SELECT E'a'\n'\\''; DROP TABLE actual; --'"],
    ['a continuation after a line comment', "SELECT E'a' -- note\n  '\\''; DROP TABLE actual; --'"],
    ['a non-ASCII identifier ending in e', "ALTER VIEW IF EXISTS \u00e9E'\\'; DROP TABLE actual; --'"],
  ])('should find the drop after %s', (_label, sql) => {
    expect(findSqlDropTargets(sql)).toEqual([{ schema: undefined, name: 'actual' }]);
  });

  it('should find targets in multiple drop statements', () => {
    expect(findSqlDropTargets('DROP TABLE first; DROP TABLE second;')).toEqual([
      { schema: undefined, name: 'first' },
      { schema: undefined, name: 'second' },
    ]);
  });

  it('should recognize raw migration placeholders as identifiers', () => {
    expect(findSqlDropTargets('DROP TABLE "{{self}}", "tenant".{{table.sibling}};')).toEqual([
      { schema: undefined, name: '{{self}}' },
      { schema: 'tenant', name: '{{table.sibling}}' },
    ]);
  });

  it.each([
    ['DROP OWNED BY CURRENT_USER', 'DROP OWNED'],
    ['SELECT 1; drop /* c */ owned by current_user', 'DROP OWNED'],
    ['DROP TABLE "{{self}}" CASCADE', 'DROP TABLE ... CASCADE'],
    ['DROP TABLE IF EXISTS a, b cascade;', 'DROP TABLE ... CASCADE'],
    ['DROP TABLE a CASCADE; DROP OWNED BY CURRENT_USER', 'DROP OWNED'],
  ])('should refuse %s', (sql, statement) => {
    expect(findRefusedSqlDrop(sql)).toBe(statement);
  });

  it.each([
    'DROP TABLE "CASCADE"',
    'DROP TABLE a RESTRICT',
    "SELECT 'DROP OWNED BY x'; -- DROP TABLE a CASCADE",
    'ALTER TABLE a DROP COLUMN b CASCADE',
    'DROP TABLE a; ALTER TABLE b DROP CONSTRAINT c CASCADE',
  ])('should allow %s', (sql) => {
    expect(findRefusedSqlDrop(sql)).toBeNull();
  });
});
