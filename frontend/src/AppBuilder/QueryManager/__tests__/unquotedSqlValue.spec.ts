import { hasUnquotedSqlValue, sqlParametersDoc } from '../unquotedSqlValue';

const X = '{{components.textinput1.value}}';
const FIELD: Record<string, string> = { databricks: 'sql_query', awsredshift: 'sql_query', spanner: 'sql' };
const KINDS = [
  'postgresql',
  'fujitsupostgres',
  'supabase',
  'mysql',
  'mariadb',
  'mssql',
  'oracledb',
  'ibmdb',
  'databricks',
  'bigquery',
  'spanner',
  'snowflake',
  'athena',
  'saphana',
  'clickhouse',
  'awsredshift',
  'couchbase',
  'cosmosdb',
];
const check = (kind: string, sql: unknown, options = {}) => {
  const key = FIELD[kind] ?? 'query';
  return hasUnquotedSqlValue(kind, key, { mode: 'sql', operation: 'sql', [key]: sql, ...options });
};

describe.each(KINDS)('hasUnquotedSqlValue on %s', (kind) => {
  it.each([
    ['a compared value', `SELECT * FROM t WHERE id = ${X}`],
    ['the whole query', X],
    ['the whole query with a semicolon', ` ${X};\n`],
    ['a query built in the expression', "{{`SELECT * FROM t WHERE a = '${components.a.value}'`}}"],
    ['a table name', `SELECT * FROM ${X}`],
    ['a sort column', `SELECT * FROM t ORDER BY ${X}`],
    ['an IN list', `SELECT * FROM t WHERE id IN (${X})`],
    ['a value after a string with a quote in it', `SELECT 'it''s', ${X}`],
    ['a value after a comment with a quote in it', `SELECT 1 -- it's\n, ${X}`],
    ['a value after a double-quoted text', `SELECT "it's", ${X}`],
    ['a value between strings', `SELECT 'a', ${X}, 'b'`],
    ['a value next to a null fallback', `SELECT {{a ?? null}}, ${X}`],
    ['an expression split over lines', 'SELECT * FROM t WHERE a = {{components\n.a.value}}'],
    ['a current user detail', 'SELECT * FROM t WHERE a = {{globals.server.currentUser.firstName}}'],
    ['an expression with quotes in it', `SELECT {{components.a.value.replace("'", "x")}}`],
  ])('is true for %s', (_name, sql) => {
    expect(check(kind, sql)).toBe(true);
  });

  it.each([
    ['no value', 'SELECT 1'],
    ['a value in quotes', `SELECT * FROM t WHERE id = '${X}'`],
    ['a value in a pattern', `SELECT * FROM t WHERE n LIKE '%${X}%'`],
    ['a value in quotes after a doubled quote', `SELECT 'it''s ${X}'`],
    ['two values in one string', `SELECT 'a${X}b${X}c'`],
    ['a value in quotes after a comment with a quote in it', `SELECT 1 /* it's */, '${X}'`],
    ['an expression with quotes in it, in quotes', `SELECT '{{components.a.value.replace("'", "x")}}'`],
    ['a line comment', `SELECT * FROM t -- ${X}\n`],
    ['a block comment', `SELECT * FROM t /* ${X} */`],
    ['a double-quoted name', `SELECT "${X}" FROM t`],
    ['a constant', 'SELECT * FROM {{constants.table}}'],
    ['a secret', 'SELECT {{secrets.key}}'],
    ['a current user detail in quotes', "SELECT '{{globals.server.currentUser.firstName}}'"],
    ['another server global', 'SELECT {{globals.server.region}}'],
    ['a null fallback', 'SELECT * FROM t WHERE a = {{components.a.value ?? null}}'],
  ])('is false for %s', (_name, sql) => {
    expect(check(kind, sql)).toBe(false);
  });
});

it.each([
  ['postgresql', 'data-sources/postgresql#parameterized-queries'],
  ['databricks', 'data-sources/databricks#sql-parameters'],
  ['supabase', 'data-sources/postgresql#parameterized-queries'],
])('sqlParametersDoc on %s is %s', (kind, path) => {
  expect(sqlParametersDoc(kind)).toBe(`https://docs.tooljet.com/docs/${path}`);
});

describe('hasUnquotedSqlValue', () => {
  it.each([
    ['mysql', `SELECT 'it\\'s ${X}'`],
    ['postgresql', `SELECT E'it\\'s ${X}'`],
    ['mysql', `SELECT 1 # ${X}`],
    ['snowflake', `SELECT 1 // ${X}`],
    ['mssql', `SELECT [${X}] FROM t`],
    ['mysql', `SELECT \`${X}\` FROM t`],
  ])('is false for quoting and comments of %s: %s', (kind, sql) => {
    expect(check(kind, sql)).toBe(false);
  });

  it.each([
    ['postgresql', `SELECT 'C:\\', ${X}`],
    ['postgresql', `SELECT ARRAY[${X}]`],
    ['postgresql', `SELECT a LIKE'C:\\', ${X}`],
    ['postgresql', `SELECT a #> ${X}`],
  ])('is true where %s does not read it as quoting or a comment: %s', (kind, sql) => {
    expect(check(kind, sql)).toBe(true);
  });

  it('is false for the rows of a ClickHouse insert', () => {
    expect(check('clickhouse', X, { operation: 'insert' })).toBe(false);
  });

  it.each(['restapi', 'tooljetdb', 'Presto', 'harperdb', 'salesforce'])(
    'is false on %s, where the advice does not apply',
    (kind) => {
      expect(hasUnquotedSqlValue(kind, 'query', { query: X })).toBe(false);
    }
  );

  it('is false for other fields and for text that is not there', () => {
    expect(hasUnquotedSqlValue('postgresql', 'table', { mode: 'gui', table: X })).toBe(false);
    expect(check('postgresql', undefined)).toBe(false);
    expect(check('postgresql', { value: X })).toBe(false);
    expect(hasUnquotedSqlValue('postgresql', 'query', undefined)).toBe(false);
    expect(hasUnquotedSqlValue(undefined, 'query', { query: X })).toBe(false);
  });
});
