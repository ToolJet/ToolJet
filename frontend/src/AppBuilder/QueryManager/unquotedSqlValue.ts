// Whether a SQL query has a {{ }} outside quotes, which the server writes into the SQL as it is.
// An approximation for the editor's warning: the rules live in the server's data-queries/sql-param-binding.ts.

// Kinds whose quoted values the server escapes, with the options that hold their SQL. Elsewhere (ToolJet
// Database, Presto, HarperDB, Salesforce) quotes don't protect a value, so the warning would mislead.
const SQL_FIELDS: Record<string, string[]> = {
  postgresql: ['query'],
  fujitsupostgres: ['query'],
  supabase: ['query'],
  mysql: ['query'],
  mariadb: ['query'],
  mssql: ['query'],
  oracledb: ['query'],
  ibmdb: ['query'],
  databricks: ['sql_query', 'query'],
  bigquery: ['query'],
  spanner: ['sql'],
  snowflake: ['query'],
  athena: ['query'],
  saphana: ['query'],
  clickhouse: ['query'],
  awsredshift: ['sql_query'],
  couchbase: ['query'],
  cosmosdb: ['query'],
};

// The docs on SQL parameters of each kind that has them. Supabase and Spanner have no section of their
// own: they link to the kind that names parameters the same way.
const POSTGRES_DOC = 'postgresql#parameterized-queries';
const PARAMETER_DOCS: Record<string, string> = {
  postgresql: POSTGRES_DOC,
  supabase: POSTGRES_DOC,
  fujitsupostgres: 'fujitsupostgres#parameterized-queries',
  mysql: 'mysql#parameterized-queries',
  mariadb: 'mariadb#parameterized-queries',
  mssql: 'mssql#parameterized-queries',
  oracledb: 'oracledb#parameterized-queries',
  ibmdb: 'ibmdb#parameterized-queries',
  databricks: 'databricks#sql-parameters',
  bigquery: 'bigquery#sql-parameter-syntax',
  spanner: 'bigquery#sql-parameter-syntax',
};

export const sqlParametersDoc = (kind: string) =>
  `https://docs.tooljet.com/docs/data-sources/${PARAMETER_DOCS[kind] ?? POSTGRES_DOC}`;

const BACKSLASH_ESCAPES = new Set([
  'mysql',
  'mariadb',
  'databricks',
  'bigquery',
  'spanner',
  'snowflake',
  'clickhouse',
  'awsredshift',
  'couchbase',
  'cosmosdb',
]);
const HASH_COMMENTS = new Set(['mysql', 'mariadb', 'bigquery', 'spanner', 'clickhouse']);

const TEMPLATE = /\{\{[\s\S]*?\}\}/g;
// Set by the workspace's builders. Not current user details: users can edit their own name.
const SERVER_TEMPLATE = /^\{\{(constants|secrets|globals\.server(?!\.currentUser\b))\./;
// {{x ?? null}}: the server writes it as a value.
const NULL_FALLBACK = /(\|\||\?\?|\?|:)\s*null\b/;
const MARK = '\u0000';

// Quoted text, quoted names and comments of a kind.
const quotedOrComment = (kind: string) => {
  const quoted = BACKSLASH_ESCAPES.has(kind)
    ? [String.raw`'(?:[^'\\]|\\[\s\S]|'')*'`, String.raw`"(?:[^"\\]|\\[\s\S]|"")*"`]
    : [String.raw`\b[eE]'(?:[^'\\]|\\[\s\S]|'')*'`, `'(?:[^']|'')*'`, `"(?:[^"]|"")*"`];
  const parts = [...quoted, '`[^`]*`', String.raw`--[^\n]*`, String.raw`\/\*[\s\S]*?\*\/`];
  if (HASH_COMMENTS.has(kind)) parts.push(String.raw`#[^\n]*`);
  if (kind === 'snowflake') parts.push(String.raw`\/\/[^\n]*`);
  if (kind === 'mssql') parts.push(String.raw`\[[^\]]*\]`);
  return new RegExp(parts.join('|'), 'g');
};

export const hasUnquotedSqlValue = (
  kind: string | undefined,
  fieldKey: string,
  options: Record<string, unknown> | undefined
): boolean => {
  if (!kind || !SQL_FIELDS[kind]?.includes(fieldKey)) return false;
  // A ClickHouse insert keeps its rows in the same option.
  if (kind === 'clickhouse' && options?.operation !== 'sql') return false;
  const sql = options?.[fieldKey];
  if (typeof sql !== 'string' || !sql.includes('{{')) return false;

  const marked = sql.replace(TEMPLATE, (template) =>
    SERVER_TEMPLATE.test(template) || NULL_FALLBACK.test(template) ? '' : MARK
  );
  return marked.replace(quotedOrComment(kind), ' ').includes(MARK);
};
