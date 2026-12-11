// Binds user-supplied {{ }} values in raw SQL as driver parameters instead of pasting them into
// the SQL text. Pure: no I/O, so every rule here is covered by unit tests.
//
// Where a {{ }} sits decides how it is bound:
// - bare, outside any string literal: a number (or a list of numbers) is written into the SQL as
//   a number literal, so LIMIT {{n}} and IN ({{ids}}) keep working; anything else is bound.
// - the whole of a string literal, '{{x}}': bound, quotes dropped. A prefix keeps its meaning:
//   N'{{x}}' and E'{{x}}' lose the prefix, DATE/TIME/TIMESTAMP '{{x}}' become a cast.
// - part of a string literal, '%{{x}}%': the literal becomes a concatenation of its text and the
//   bound value, so LIKE patterns keep working.
// - inside a comment: left as written.
// Table and column names cannot be parameters, so those still need a fixed name in the query.

type Options = Record<string, unknown>;
type TypedLiteral = 'DATE' | 'TIME' | 'TIMESTAMP';

type SqlParamConfig = {
  // Option keys holding the SQL text.
  fields: string[];
  // Whether the query is in raw-SQL mode.
  isSql: (options: Options) => boolean;
  // The driver's bind marker for the Nth parameter (0-based).
  placeholder: (index: number, options: Options, value: unknown) => string;
  // The driver binds by order of appearance, so every occurrence gets its own parameter.
  positional?: boolean;
  // MySQL-style strings: "..." is a string (not an identifier) and \ escapes the next character.
  mysqlStrings?: (options: Options) => boolean;
  // Joins string literals and bound values into one string expression.
  concat?: (parts: string[]) => string;
  // Wraps a bound value used inside a concatenation, where the driver cannot infer its type.
  asText?: (placeholder: string) => string;
  // The plugin runs the SQL through knex, which turns every ? into a bind marker; \? keeps a literal
  // ? (jsonb ?, 'why?'). 'whenBound': knex only runs when a named parameter is sent, else the SQL goes
  // to the driver as is and \? would stay in it.
  escapeQuestionMarks?: 'always' | 'whenBound';
  // Turns DATE/TIME/TIMESTAMP '{{x}}' into an expression over the bound value.
  typed?: (type: TypedLiteral, expression: string) => string;
};

const namedColon = (index: number) => `:tj_param_${index}`;
const namedAt = (index: number) => `@tj_param_${index}`;
const positionalMark: SqlParamConfig['placeholder'] = () => '?';
const always = () => true;

// ClickHouse placeholders carry a type; the value's JS type picks it.
const clickHouseType = (value: unknown) => {
  if (typeof value === 'number') return Number.isInteger(value) ? 'Int64' : 'Float64';
  if (typeof value === 'boolean') return 'Bool';
  return value === null || value === undefined ? 'Nullable(String)' : 'String';
};

const concatFunction = (parts: string[]) => `CONCAT(${parts.join(', ')})`;
const castAs = (type: string) => (placeholder: string) => `CAST(${placeholder} AS ${type})`;
const oracleTyped = (type: TypedLiteral, expression: string) =>
  type === 'DATE' ? `TO_DATE(${expression}, 'YYYY-MM-DD')` : `TO_TIMESTAMP(${expression}, 'YYYY-MM-DD HH24:MI:SS.FF')`;

const knexSqlMode = { fields: ['query'], isSql: (o: Options) => o?.mode === 'sql', placeholder: namedColon };
const postgresSqlMode: SqlParamConfig = { ...knexSqlMode, asText: castAs('text'), escapeQuestionMarks: 'whenBound' };
const mysqlSqlMode: SqlParamConfig = { ...knexSqlMode, mysqlStrings: always, concat: concatFunction };

// Snowflake is left out on purpose: it rejects functions around a bound value inside INSERT … VALUES
// (e.g. NULLIF(:1, '')), which existing apps rely on, so its {{ }} values are still pasted as text.
export const SQL_PARAMETERIZED_PLUGINS: Record<string, SqlParamConfig> = {
  postgresql: postgresSqlMode,
  oracledb: { ...knexSqlMode, typed: oracleTyped },
  mysql: mysqlSqlMode,
  mariadb: mysqlSqlMode,
  mssql: { ...knexSqlMode, concat: concatFunction, escapeQuestionMarks: 'always' },
  ibmdb: { ...knexSqlMode, asText: castAs('VARCHAR(32672)') },
  // Old Databricks queries have no `mode`; anything that isn't GUI runs as SQL.
  databricks: {
    fields: ['sql_query', 'query'],
    isSql: (o) => o?.mode !== 'gui',
    placeholder: namedColon,
    mysqlStrings: always,
  },
  // GUI mode's `query` operation also runs raw SQL with query_params.
  bigquery: {
    fields: ['query'],
    isSql: (o) => o?.mode === 'sql' || (o?.mode === 'gui' && o?.operation === 'query'),
    placeholder: namedAt,
    mysqlStrings: always,
  },
  // Spanner's PostgreSQL dialect binds by position ($1, $2, …) in query_params order.
  spanner: {
    fields: ['sql'],
    isSql: always,
    placeholder: (index, o) => (o?.dialect === 'postgresql' ? `$${index + 1}` : namedAt(index)),
    mysqlStrings: (o) => o?.dialect !== 'postgresql',
  },
  supabase: {
    ...postgresSqlMode,
    isSql: (o) => !o?.operation || o.operation === 'sql_query',
  },
  athena: { fields: ['query'], isSql: always, placeholder: positionalMark, positional: true },
  saphana: { fields: ['query'], isSql: always, placeholder: positionalMark, positional: true },
  clickhouse: {
    fields: ['query'],
    isSql: (o) => o?.operation === 'sql',
    placeholder: (index, _o, value) => `{tj_param_${index}:${clickHouseType(value)}}`,
  },
  awsredshift: { fields: ['sql_query'], isSql: always, placeholder: namedColon, asText: castAs('VARCHAR') },
  couchbase: {
    fields: ['query'],
    isSql: (o) => o?.operation === 'query',
    placeholder: (index) => `$tj_param_${index}`,
    mysqlStrings: always,
  },
  cosmosdb: {
    fields: ['query'],
    isSql: (o) => o?.operation === 'query_database',
    placeholder: namedAt,
    mysqlStrings: always,
  },
};

const NUMBER_LIST = /^\s*-?\d+(\.\d+)?(\s*,\s*-?\d+(\.\d+)?)*\s*$/;

// A number, a string of comma-separated numbers or an array of numbers, as SQL number text.
// Number text (digits, dot, comma, e+/e-) cannot change a statement, so writing it inline is safe. A negative
// number goes in parentheses: after a minus sign, -1 would otherwise start a -- comment.
export function numberLiteral(value: unknown): string | undefined {
  let numbers: string[] | undefined;
  if (typeof value === 'number' && Number.isFinite(value)) numbers = [String(value)];
  else if (typeof value === 'string' && NUMBER_LIST.test(value)) numbers = value.trim().split(/\s*,\s*/);
  else if (Array.isArray(value) && value.length && value.every((v) => typeof v === 'number' && Number.isFinite(v)))
    numbers = value.map(String);
  return numbers?.map((n) => (n.startsWith('-') ? `(${n})` : n)).join(', ');
}

// Index just past the closing quote of the literal opening at `start`; skips {{ }} so quotes in
// a template expression don't end it. An unclosed literal runs to the end of the text.
function literalEnd(sql: string, start: number, quote: string, backslashEscapes: boolean): number {
  let i = start + 1;
  while (i < sql.length) {
    if (sql.startsWith('{{', i)) {
      const close = sql.indexOf('}}', i + 2);
      if (close >= 0) {
        i = close + 2;
        continue;
      }
    }
    if (backslashEscapes && sql[i] === '\\') {
      i += 2;
      continue;
    }
    if (sql[i] === quote) {
      if (sql[i + 1] !== quote) return i + 1;
      i += 2;
      continue;
    }
    i++;
  }
  return sql.length;
}

const TEMPLATE = /\{\{.*?\}\}/gs;
const PREFIX = /(^|[^\w$])([NE])$/i;
const TYPED_PREFIX = /(^|[^\w$])(DATE|TIME|TIMESTAMP)\s*$/i;

type SqlBinding = { sql: string; params: [string, unknown][] };

/**
 * Rewrites `sql` so every {{ }} whose value is in `values` is bound (or, for numbers, written as a
 * number), and returns the SQL with the full query_params. Returns undefined when nothing changed.
 */
export function bindSqlParams(
  sql: string,
  values: Options,
  config: SqlParamConfig,
  options: Options,
  existingParams: [string, unknown][] = []
): SqlBinding | undefined {
  const params: [string, unknown][] = [...existingParams];
  const indexByTemplate = new Map<string, number>();
  const mysqlStrings = config.mysqlStrings?.(options) ?? false;
  const concat = config.concat ?? ((parts: string[]) => `(${parts.join(' || ')})`);
  const typed = config.typed ?? ((type: TypedLiteral, expression: string) => `CAST(${expression} AS ${type})`);
  let changed = false;

  const lookupKey = (template: string) => template.replace(/\n/g, ' ');
  const known = (template: string) => Object.prototype.hasOwnProperty.call(values, lookupKey(template));

  const bind = (template: string) => {
    const value = values[lookupKey(template)];
    let index = config.positional ? undefined : indexByTemplate.get(template);
    if (index === undefined) {
      index = params.length;
      params.push([`tj_param_${index}`, value]);
      indexByTemplate.set(template, index);
    }
    changed = true;
    return config.placeholder(index, options, value);
  };

  const bindBare = (template: string) => {
    if (!known(template)) return template;
    const number = numberLiteral(values[lookupKey(template)]);
    if (number === undefined) return bind(template);
    changed = true;
    return number;
  };

  // A string literal holding {{ }}: `out` is the SQL written so far, so a prefix can be taken back.
  const bindLiteral = (out: string, quote: string, body: string): string => {
    const pieces = body.split(/(\{\{.*?\}\})/s);
    if (!pieces.some((piece, i) => i % 2 === 1 && known(piece))) return out + quote + body + quote;

    const prefix = out.match(PREFIX);
    const typedPrefix = prefix ? null : out.match(TYPED_PREFIX);
    const head = prefix
      ? out.slice(0, out.length - prefix[2].length)
      : typedPrefix
        ? out.slice(0, typedPrefix.index + typedPrefix[1].length)
        : out;
    const textPrefix = prefix ? prefix[2] : '';

    let expression: string;
    if (pieces.length === 3 && pieces[0] === '' && pieces[2] === '') {
      expression = bind(pieces[1]);
    } else {
      const parts = pieces
        .map((piece, i) => {
          if (i % 2 === 0) return piece === '' ? '' : `${textPrefix}${quote}${piece}${quote}`;
          if (!known(piece)) return `${textPrefix}${quote}${piece}${quote}`;
          const placeholder = bind(piece);
          return config.asText ? config.asText(placeholder) : placeholder;
        })
        .filter(Boolean);
      expression = concat(parts);
    }
    return head + (typedPrefix ? typed(typedPrefix[2].toUpperCase() as TypedLiteral, expression) : expression);
  };

  let out = '';
  let i = 0;
  while (i < sql.length) {
    if (sql.startsWith('{{', i)) {
      const close = sql.indexOf('}}', i + 2);
      if (close >= 0) {
        out += bindBare(sql.slice(i, close + 2));
        i = close + 2;
        continue;
      }
    }
    if (sql.startsWith('--', i) || sql.startsWith('/*', i)) {
      const close = sql.startsWith('--', i) ? sql.indexOf('\n', i) : sql.indexOf('*/', i + 2);
      const end = close < 0 ? sql.length : sql.startsWith('--', i) ? close : close + 2;
      out += sql.slice(i, end);
      i = end;
      continue;
    }
    const quote = sql[i];
    if (quote === "'" || quote === '"') {
      const end = literalEnd(sql, i, quote, mysqlStrings);
      const closed = sql[end - 1] === quote && end - 1 > i;
      const body = sql.slice(i + 1, closed ? end - 1 : end);
      if (!closed) {
        out += quote + body.replace(TEMPLATE, bindBare);
      } else if (quote === "'" || mysqlStrings) {
        out = bindLiteral(out, quote, body);
      } else if (/^\{\{(?:(?!\{\{).)*\}\}$/s.test(body) && known(body)) {
        // "{{x}}" where double quotes name an identifier: bound as a value, as before.
        out += bind(body);
      } else {
        out += quote + body.replace(TEMPLATE, bindBare) + quote;
      }
      i = end;
      continue;
    }
    out += sql[i];
    i++;
  }

  // A known {{ }} the scan left as written (in or across a comment) still counts: returning
  // undefined would hand the SQL to the caller's fallback, which pastes values into the text.
  if (!changed && !(sql.match(TEMPLATE) || []).some(known)) return undefined;
  const viaKnex =
    config.escapeQuestionMarks === 'always' ||
    (config.escapeQuestionMarks === 'whenBound' && params.some(([key]) => !!key));
  return { sql: viaKnex ? out.replace(/\?/g, '\\?') : out, params };
}
