// Binds user-supplied {{ }} values in raw SQL as driver parameters instead of pasting them into
// the SQL text. Pure: no I/O, so every rule here is covered by unit tests.
//
// Queries written before values were bound must keep working, so where a {{ }} sits decides how it
// is handled:
// - inside a string literal, '{{x}}' or '%{{x}}%': bound (a longer literal becomes a concatenation).
//   A prefix keeps its meaning: N'{{x}}' and E'{{x}}' lose the prefix, DATE/TIME/TIMESTAMP '{{x}}'
//   become a cast. Quote doubling done in the expression (replaceAll("'", "''")) is undone first.
// - bare, outside quotes: written into the SQL as it was before binding existed. A number stays a
//   number, an empty value becomes NULL, and text is written as it is (FROM {{table}}, WHERE
//   {{filter}}, IN ({{quotedList}}), a whole query). The server cannot tell a value from a piece of
//   SQL there, and existing apps rely on both, so this position is as open to injection as it was.
//   Text that is a value belongs in quotes, where it is always protected.
// - inside a comment: left as written.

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
  // A value inside quotes is bound as text (numbers and booleans as strings, objects as JSON), as it
  // was when pasted. Only for drivers that convert text to the column's type.
  quotedAsText?: boolean;
  // Writes values inside quotes into the SQL as escaped literal text instead of binding them.
  // 'always': the SQL the database sees stays what it was before binding, so queries that worked
  // then keep working (Snowflake rejects expressions over bind variables in VALUES). Used for the
  // cloud warehouses, which cannot be run locally to prove that binding breaks nothing.
  // 'multiStatement' (PostgreSQL): a query with several statements cannot take bind parameters at
  // all, so there every value is written as it was before binding, with quoted ones escaped.
  inlineQuoted?: 'always' | 'multiStatement';
  // \ is an escape character inside '…' (Snowflake). PostgreSQL only treats it so in E'…' strings.
  backslashEscapes?: boolean;
  // How a quote inside an inlined literal is written: doubled ('') by default, or \' where the
  // database does not accept doubling (BigQuery, Databricks).
  quoteEscape?: 'backslash';
  // [name] quotes a name (SQL Server). Elsewhere [ ] is array syntax.
  bracketNames?: boolean;
  // # starts a comment (MySQL, BigQuery, ClickHouse, Spanner GoogleSQL).
  hashComments?: (options: Options) => boolean;
  // // starts a comment (Snowflake).
  slashComments?: boolean;
  // /* /* */ */ nests (PostgreSQL, SQL Server).
  nestedComments?: boolean;
  // '''…''' and """…""" strings (BigQuery, Spanner GoogleSQL).
  tripleQuotes?: (options: Options) => boolean;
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

const googleSql = (o: Options) => o?.dialect !== 'postgresql';

const knexSqlMode = {
  fields: ['query'],
  isSql: (o: Options) => o?.mode === 'sql',
  placeholder: namedColon,
  quotedAsText: true,
};
const postgresSqlMode: SqlParamConfig = {
  ...knexSqlMode,
  asText: castAs('text'),
  escapeQuestionMarks: 'whenBound',
  inlineQuoted: 'multiStatement',
  nestedComments: true,
};
const mysqlSqlMode: SqlParamConfig = {
  ...knexSqlMode,
  mysqlStrings: always,
  hashComments: always,
  concat: concatFunction,
};

export const SQL_PARAMETERIZED_PLUGINS: Record<string, SqlParamConfig> = {
  postgresql: postgresSqlMode,
  oracledb: { ...knexSqlMode, typed: oracleTyped },
  mysql: mysqlSqlMode,
  mariadb: mysqlSqlMode,
  mssql: {
    ...knexSqlMode,
    concat: concatFunction,
    escapeQuestionMarks: 'always',
    bracketNames: true,
    nestedComments: true,
  },
  ibmdb: { ...knexSqlMode, asText: castAs('VARCHAR(32672)') },
  // Old Databricks queries have no `mode`; anything that isn't GUI runs as SQL.
  databricks: {
    fields: ['sql_query', 'query'],
    isSql: (o) => o?.mode !== 'gui',
    placeholder: namedColon,
    mysqlStrings: always,
    inlineQuoted: 'always',
    backslashEscapes: true,
    quoteEscape: 'backslash',
  },
  // GUI mode's `query` operation also runs raw SQL with query_params.
  bigquery: {
    fields: ['query'],
    isSql: (o) => o?.mode === 'sql' || (o?.mode === 'gui' && o?.operation === 'query'),
    placeholder: namedAt,
    mysqlStrings: always,
    inlineQuoted: 'always',
    backslashEscapes: true,
    quoteEscape: 'backslash',
    hashComments: always,
    tripleQuotes: always,
  },
  // Spanner's PostgreSQL dialect binds by position ($1, $2, …) in query_params order.
  spanner: {
    fields: ['sql'],
    isSql: always,
    placeholder: (index, o) => (o?.dialect === 'postgresql' ? `$${index + 1}` : namedAt(index)),
    mysqlStrings: googleSql,
    hashComments: googleSql,
    tripleQuotes: googleSql,
  },
  supabase: {
    ...postgresSqlMode,
    isSql: (o) => !o?.operation || o.operation === 'sql_query',
  },
  // Snowflake :1, :2 … bind by 1-based position in query_params and can repeat. It rejects functions
  // over a bind variable inside INSERT … VALUES (NULLIF(:1, '')), so quoted values are written as
  // escaped literals: in a Snowflake '…' string only \ and ' are special.
  snowflake: {
    fields: ['query'],
    isSql: (o) => o?.mode !== 'gui',
    placeholder: (index) => `:${index + 1}`,
    inlineQuoted: 'always',
    backslashEscapes: true,
    slashComments: true,
  },
  // Athena strings have no escape character: only the quote is doubled.
  athena: {
    fields: ['query'],
    isSql: always,
    placeholder: positionalMark,
    positional: true,
    inlineQuoted: 'always',
  },
  saphana: { fields: ['query'], isSql: always, placeholder: positionalMark, positional: true },
  clickhouse: {
    fields: ['query'],
    isSql: (o) => o?.operation === 'sql',
    placeholder: (index, _o, value) => `{tj_param_${index}:${clickHouseType(value)}}`,
    backslashEscapes: true,
    hashComments: always,
  },
  awsredshift: {
    fields: ['sql_query'],
    isSql: always,
    placeholder: namedColon,
    asText: castAs('VARCHAR'),
    inlineQuoted: 'always',
    backslashEscapes: true,
  },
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

// Index just past the */ that closes the comment opening at `start`, or -1. Nested comments count.
function blockCommentEnd(sql: string, start: number, nested: boolean): number {
  let depth = 0;
  for (let i = start; i < sql.length - 1; i++) {
    if (nested && sql.startsWith('/*', i)) {
      depth++;
      i++;
    } else if (sql.startsWith('*/', i)) {
      if (!nested || --depth === 0) return i + 2;
      i++;
    }
  }
  return -1;
}

const TEMPLATE = /\{\{.*?\}\}/gs;
const PREFIX = /(^|[^\w$])([NE])$/i;
const TYPED_PREFIX = /(^|[^\w$])(DATE|TIME|TIMESTAMP)\s*$/i;

// The expression doubles single quotes itself: x.replaceAll("'", "''"), x.replace(/'/g, "''") or
// x.split("'").join("''"). Needed when values were pasted; on a bound value it would store O''Brien.
const DOUBLES_QUOTES =
  /\.replace(All)?\(\s*(["'`]'["'`]|\/'\/g)\s*,\s*["'`]''["'`]\s*\)|\.split\(\s*["`]'["`]\s*\)\s*\.join\(\s*["`]''["`]\s*\)/;
// The expression builds SQL quotes in JavaScript: a string holding only quotes and commas, as in
// "'" + x + "'" or ids.join("','"). replace() calls don't count: they change one string.
const QUOTE_ONLY_JS_STRING = /(["`])[\s,]*'[\s,']*\1/;
const buildsQuotes = (template: string) =>
  QUOTE_ONLY_JS_STRING.test(template.replace(DOUBLES_QUOTES, '').replace(/\.replace(All)?\([^)]*\)/g, ''));
// Only quoted strings separated by commas, without backslashes.
const QUOTED = String.raw`\s*'(?:[^'\\]|'')*'\s*`;
const QUOTED_LIST = new RegExp(`^${QUOTED}(?:,${QUOTED})*$`);
// The expression falls back to null: x || null, x ?? null, cond ? null : x, cond ? x : null.
const NULL_FALLBACK = /(\|\||\?\?|\?|:)\s*null\b/;
// Oracle q'[…]': the closing delimiter of each opening one; any other character closes itself.
const CLOSING_DELIMITER: Record<string, string> = { '[': ']', '{': '}', '(': ')', '<': '>' };

// A value as the text it had when it was pasted into the SQL.
const asPastedText = (value: unknown) =>
  typeof value === 'string' ? value : typeof value === 'object' ? JSON.stringify(value) : String(value);

type SqlBinding = { sql: string; params: [string, unknown][] };

/**
 * Rewrites `sql` so every {{ }} whose value is in `values` is bound, written as a number, or (where
 * only SQL text can go) written as text, and returns the SQL with the full query_params. Returns
 * undefined when nothing changed.
 */
export function bindSqlParams(
  sql: string,
  values: Options,
  config: SqlParamConfig,
  options: Options,
  existingParams: [string, unknown][] = []
): SqlBinding | undefined {
  const bound = scanSql(sql, values, config, options, existingParams, config.inlineQuoted === 'always');
  const cannotBind =
    config.inlineQuoted === 'multiStatement' && bound?.multiStatement && bound.params.length > existingParams.length;
  const result = cannotBind ? scanSql(sql, values, config, options, existingParams, true) : bound;
  return result && { sql: result.sql, params: result.params };
}

function scanSql(
  sql: string,
  values: Options,
  config: SqlParamConfig,
  options: Options,
  existingParams: [string, unknown][],
  inline: boolean
): (SqlBinding & { multiStatement: boolean }) | undefined {
  const params: [string, unknown][] = [...existingParams];
  const indexByUse = new Map<string, number>();
  const mysqlStrings = config.mysqlStrings?.(options) ?? false;
  const hashComments = config.hashComments?.(options) ?? false;
  const tripleQuotes = config.tripleQuotes?.(options) ?? false;
  const concat = config.concat ?? ((parts: string[]) => `(${parts.join(' || ')})`);
  const typed = config.typed ?? ((type: TypedLiteral, expression: string) => `CAST(${expression} AS ${type})`);
  let changed = false;
  let afterSemicolon = false;
  let multiStatement = false;

  const lookupKey = (template: string) => template.replace(/\n/g, ' ');
  const known = (template: string) => Object.prototype.hasOwnProperty.call(values, lookupKey(template));
  const valueOf = (template: string) => values[lookupKey(template)];

  const bind = (template: string, value: unknown, use = 'bare') => {
    const key = `${use}:${template}`;
    let index = config.positional ? undefined : indexByUse.get(key);
    if (index === undefined) {
      index = params.length;
      params.push([`tj_param_${index}`, value]);
      indexByUse.set(key, index);
    }
    changed = true;
    return config.placeholder(index, options, value);
  };

  const paste = (text: string) => {
    changed = true;
    return text;
  };

  // A string literal for the value, escaped the way this database reads '…' strings.
  const valueLiteral = (text: string) => {
    const quoted = (body: string) => `'${body.split("'").join(config.quoteEscape === 'backslash' ? "\\'" : "''")}'`;
    const backslashesDoubled = text.replace(/\\/g, '\\\\');
    if (config.backslashEscapes) return quoted(backslashesDoubled);
    if (config.inlineQuoted === 'always' || !text.includes('\\')) return quoted(text);
    // PostgreSQL: a backslash is only safe in an E'…' string, whatever standard_conforming_strings says.
    return `E${quoted(backslashesDoubled)}`;
  };

  const bindBare = (template: string) => {
    if (!known(template)) return template;
    const value = valueOf(template);
    const number = numberLiteral(value);
    if (number !== undefined) return paste(number);
    if (typeof value === 'string') {
      // {{x || null}}, {{x === "" ? null : x}}: the expression falls back to NULL, so it holds a
      // value, never a piece of SQL. Its text is bound, or written as an escaped literal.
      if (!NULL_FALLBACK.test(template)) return paste(value);
      return inline ? paste(valueLiteral(value)) : bind(template, value);
    }
    // Where values are written as text, NULL and booleans are too: a bind variable inside a function
    // is what such a database rejects. JSON text is only a safe literal where "…" is a string.
    if (inline) {
      if (value === null || value === undefined) return paste('NULL');
      if (typeof value === 'boolean') return paste(String(value).toUpperCase());
      if (mysqlStrings) return paste(JSON.stringify(value));
    }
    return bind(template, value);
  };

  // A {{ }} inside a quoted name: the name is written in, with the closing quote doubled so it
  // stays inside.
  const asName = (closer: string) => (template: string) =>
    known(template)
      ? paste(
          asPastedText(valueOf(template))
            .split(closer)
            .join(closer + closer)
        )
      : template;

  // Text the scanner does not look inside ($$…$$, q'[…]'): a {{ }} in it is bound, never written in.
  const opaque = (text: string) =>
    text.replace(TEMPLATE, (template) => (known(template) ? bind(template, valueOf(template)) : template));

  // The value of a {{ }} inside quotes, as the pasted query meant it.
  const quotedValue = (template: string) => {
    let value = valueOf(template);
    if (typeof value === 'string' && DOUBLES_QUOTES.test(template)) value = value.replace(/''/g, "'");
    if (value === null || value === undefined || !config.quotedAsText) return value;
    return asPastedText(value);
  };

  // A string literal holding {{ }}: `out` is the SQL written so far, so a prefix can be taken back.
  const bindLiteral = (out: string, quote: string, body: string): string => {
    const pieces = body.split(/(\{\{.*?\}\})/s);
    const isTemplate = (piece: string, i: number) => i % 2 === 1 && known(piece);
    if (!pieces.some(isTemplate)) return out + quote + body + quote;
    const exact = pieces.length === 3 && pieces[0] === '' && pieces[2] === '';

    // '{{ids.join("','")}}': the expression closes and reopens the quotes to make a list.
    if (exact && buildsQuotes(pieces[1]) && quote === "'") {
      const value = valueOf(pieces[1]);
      if (typeof value === 'string' && QUOTED_LIST.test(`'${value}'`)) return out + paste(`'${value}'`);
    }

    // A fixed part ending in a backslash would escape the value's first character.
    const endsInBackslash = pieces.some((piece, i) => i % 2 === 0 && /(^|[^\\])(\\\\)*\\$/.test(piece));
    // r'…', b'…' and other prefixed strings have their own rules: the value is bound there.
    const hasPrefix = config.inlineQuoted === 'always' && /[\w$]$/.test(out);
    if (inline && !endsInBackslash && !hasPrefix) {
      if (exact && (quotedValue(pieces[1]) ?? null) === null) return out + paste('NULL');
      const texts = pieces.map((piece, i) => (isTemplate(piece, i) ? asPastedText(quotedValue(piece)) : null));
      // quote[0]: inside a '''…''' string every single quote of the value is escaped too.
      const mark = quote[0];
      const doubled = (text: string) =>
        text.split(mark).join(config.quoteEscape === 'backslash' ? `\\${mark}` : mark + mark);
      const escaped = (text: string) => doubled(text.replace(/\\/g, '\\\\'));
      const join = (value: (text: string) => string, fixed: (text: string) => string) =>
        quote + pieces.map((piece, i) => (texts[i] === null ? fixed(piece) : value(texts[i]))).join('') + quote;
      const same = (text: string) => text;
      if (config.backslashEscapes || /(^|[^\w$])E$/i.test(out)) return out + paste(join(escaped, same));
      const backslashIsPlain = config.inlineQuoted === 'always';
      if (backslashIsPlain || !texts.some((text) => text?.includes('\\'))) return out + paste(join(doubled, same));
      // A backslash is only safe in an E'…' string, whatever standard_conforming_strings says. With
      // another prefix in the way (N'…', DATE '…') the value is bound instead.
      if (!/[\w$]\s*$/.test(out)) return out + paste('E' + join(escaped, (text) => text.replace(/\\/g, '\\\\')));
    }

    const prefix = out.match(PREFIX);
    const typedPrefix = prefix ? null : out.match(TYPED_PREFIX);
    const head = prefix
      ? out.slice(0, out.length - prefix[2].length)
      : typedPrefix
        ? out.slice(0, typedPrefix.index + typedPrefix[1].length)
        : out;
    const textPrefix = prefix ? prefix[2] : '';

    let expression: string;
    if (exact) {
      expression = bind(pieces[1], quotedValue(pieces[1]), 'quoted');
    } else {
      const parts = pieces
        .map((piece, i) => {
          if (i % 2 === 0) return piece === '' ? '' : `${textPrefix}${quote}${piece}${quote}`;
          if (!known(piece)) return `${textPrefix}${quote}${piece}${quote}`;
          const placeholder = bind(piece, quotedValue(piece), 'quoted');
          return config.asText ? config.asText(placeholder) : placeholder;
        })
        .filter(Boolean);
      expression = concat(parts);
    }
    return head + (typedPrefix ? typed(typedPrefix[2].toUpperCase() as TypedLiteral, expression) : expression);
  };

  // Anything after a semicolon is a second statement.
  const sawToken = () => {
    if (afterSemicolon) multiStatement = true;
  };

  let out = '';
  let i = 0;
  while (i < sql.length) {
    if (sql.startsWith('{{', i)) {
      const close = sql.indexOf('}}', i + 2);
      if (close >= 0) {
        out += bindBare(sql.slice(i, close + 2));
        sawToken();
        i = close + 2;
        continue;
      }
    }
    const lineComment =
      sql.startsWith('--', i) || (hashComments && sql[i] === '#') || (config.slashComments && sql.startsWith('//', i));
    if (lineComment || sql.startsWith('/*', i)) {
      let end = lineComment ? sql.indexOf('\n', i) : blockCommentEnd(sql, i, !!config.nestedComments);
      if (end < 0) end = sql.length;
      out += sql.slice(i, end);
      i = end;
      continue;
    }
    const triple = tripleQuotes && (sql.startsWith("'''", i) || sql.startsWith('"""', i)) ? sql.slice(i, i + 3) : '';
    if (triple) {
      let close = i + 3;
      while (close < sql.length && !sql.startsWith(triple, close)) {
        const template = sql.startsWith('{{', close) ? sql.indexOf('}}', close + 2) : -1;
        close = template >= 0 ? template + 2 : sql[close] === '\\' ? close + 2 : close + 1;
      }
      const body = sql.slice(i + 3, close);
      out = close < sql.length ? bindLiteral(out, triple, body) : out + triple + opaque(body);
      sawToken();
      i = Math.min(close + 3, sql.length);
      continue;
    }
    const dollarTag = sql[i] === '$' && !/[\w$]$/.test(out) && /^\$([A-Za-z_]\w*)?\$/.exec(sql.slice(i, i + 64))?.[0];
    const oracleQuote = sql[i] === "'" && /(^|[^\w$])N?Q$/i.test(out) && sql[i + 1];
    if (dollarTag || oracleQuote) {
      const closing = dollarTag || `${CLOSING_DELIMITER[oracleQuote] ?? oracleQuote}'`;
      const close = sql.indexOf(closing, i + (dollarTag ? dollarTag.length : 2));
      const end = close < 0 ? sql.length : close + closing.length;
      out += opaque(sql.slice(i, end));
      sawToken();
      i = end;
      continue;
    }
    // `name` and (SQL Server) [name]: a quote inside is part of the name, not the start of a string.
    const nameCloser = sql[i] === '`' ? '`' : config.bracketNames && sql[i] === '[' ? ']' : '';
    if (nameCloser) {
      const end = literalEnd(sql, i, nameCloser, false);
      out += sql.slice(i, end).replace(TEMPLATE, asName(nameCloser));
      sawToken();
      i = end;
      continue;
    }
    const quote = sql[i];
    if (quote === "'" || quote === '"') {
      const backslashEscapes =
        mysqlStrings || !!config.backslashEscapes || (quote === "'" && /(^|[^\w$])E$/i.test(out));
      const end = literalEnd(sql, i, quote, backslashEscapes);
      const closed = sql[end - 1] === quote && end - 1 > i;
      const body = sql.slice(i + 1, closed ? end - 1 : end);
      if (!closed) {
        out += quote + opaque(body);
      } else if (quote === "'" || mysqlStrings) {
        out = bindLiteral(out, quote, body);
      } else {
        // "{{col}}" where double quotes name an identifier.
        out += quote + body.replace(TEMPLATE, asName(quote)) + quote;
      }
      sawToken();
      i = end;
      continue;
    }
    if (sql[i] === ';') afterSemicolon = true;
    else if (!/\s/.test(sql[i])) sawToken();
    out += sql[i];
    i++;
  }

  // A known {{ }} the scan left as written (in or across a comment) still counts: returning
  // undefined would hand the SQL to the caller's fallback, which pastes values into the text.
  if (!changed && !(sql.match(TEMPLATE) || []).some(known)) return undefined;
  const viaKnex =
    config.escapeQuestionMarks === 'always' ||
    (config.escapeQuestionMarks === 'whenBound' && params.some(([key]) => !!key));
  return { sql: viaKnex ? out.replace(/\?/g, '\\?') : out, params, multiStatement };
}
