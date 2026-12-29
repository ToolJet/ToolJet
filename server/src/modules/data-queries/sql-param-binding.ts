import { QueryError } from '@tooljet/plugins';

// Writes user-supplied {{ }} values into raw SQL the way they were written before values were
// bound, so queries built then keep running, while a value inside quotes can no longer leave them.
// Pure: no I/O, so every rule here is covered by unit tests.
//
// Where a {{ }} sits decides how it is handled:
// - inside a string literal, '{{x}}' or '%{{x}}%': the value's text is written in with its quotes
//   (and backslashes, where they escape) escaped for the database. For a value that worked before
//   this is the same SQL as before; a value with a quote now stays inside the literal. Quote doubling
//   done in the expression (replaceAll("'", "''")) is undone first, so both styles give one result.
// - bare, outside quotes: written as it was before. A number stays a number, an empty value becomes
//   NULL, and text is written as it is (FROM {{table}}, WHERE {{filter}}, IN ({{quotedList}}), a
//   whole query). The server cannot tell a value from a piece of SQL there and existing apps rely on
//   both, so this position is as open to injection as it always was. Text that is a value belongs in
//   quotes; {{x || null}} is the one bare form treated as a value.
// - inside a comment: left as written.
// Nothing is bound unless the text cannot be written safely (a boolean where the database has no
// boolean literal, an object). A bind marker is never written inside quotes: it is not a parameter
// there. A string that cannot be escaped, or that holds a parameter name, refuses the query instead.

type Options = Record<string, unknown>;
type Flag = (options: Options) => boolean;

type SqlParamConfig = {
  // Option keys holding the SQL text.
  fields: string[];
  // Whether the query is in raw-SQL mode.
  isSql: (options: Options) => boolean;
  // The driver's bind marker for the Nth parameter (0-based).
  placeholder: (index: number, options: Options, value: unknown) => string;
  // The driver binds by order of appearance, so every occurrence gets its own parameter.
  positional?: boolean;
  // "…" is a string, not a name.
  doubleQuotedStrings?: Flag;
  // \ is an escape character inside strings.
  backslashEscapes?: Flag;
  // \ only escapes inside E'…' strings (PostgreSQL). A value with a backslash is written as E'…',
  // which reads the same whatever standard_conforming_strings says.
  eStrings?: boolean;
  // A quote inside a string is written \' : the database does not accept '' (BigQuery, Databricks).
  backslashQuote?: Flag;
  // true and false are not literals (SQL Server, Oracle): a boolean is bound.
  noBooleanLiteral?: boolean;
  // The plugin runs the SQL through knex, which turns every ? into a bind marker; \? keeps a literal
  // ? (jsonb ?, 'why?'). 'whenBound': knex only runs when a named parameter is sent, else the SQL goes
  // to the driver as is and \? would stay in it.
  escapeQuestionMarks?: 'always' | 'whenBound';
  // [name] quotes a name (SQL Server). Elsewhere [ ] is array syntax.
  bracketNames?: boolean;
  // # starts a comment.
  hashComments?: Flag;
  // // starts a comment (Snowflake).
  slashComments?: boolean;
  // /* /* */ */ nests (PostgreSQL, SQL Server).
  nestedComments?: boolean;
  // Triple-quoted strings (BigQuery, Spanner GoogleSQL).
  tripleQuotes?: Flag;
};

const namedColon = (index: number) => `:tj_param_${index}`;
const namedAt = (index: number) => `@tj_param_${index}`;
const positionalMark: SqlParamConfig['placeholder'] = () => '?';
const always = () => true;
const googleSql = (o: Options) => o?.dialect !== 'postgresql';

// ClickHouse placeholders carry a type; the value's JS type picks it.
const clickHouseType = (value: unknown) => {
  if (typeof value === 'number') return Number.isInteger(value) ? 'Int64' : 'Float64';
  if (typeof value === 'boolean') return 'Bool';
  return value === null || value === undefined ? 'Nullable(String)' : 'String';
};

const knexSqlMode = { fields: ['query'], isSql: (o: Options) => o?.mode === 'sql', placeholder: namedColon };
const postgresSqlMode: SqlParamConfig = {
  ...knexSqlMode,
  eStrings: true,
  escapeQuestionMarks: 'whenBound',
  nestedComments: true,
};
// Doubling both \ and ' is read correctly with or without NO_BACKSLASH_ESCAPES.
const mysqlSqlMode: SqlParamConfig = {
  ...knexSqlMode,
  doubleQuotedStrings: always,
  backslashEscapes: always,
  hashComments: always,
};
// GoogleSQL and Spark strings: backslash escapes, and a quote is written \'.
const backslashStrings = { doubleQuotedStrings: always, backslashEscapes: always, backslashQuote: always };

export const SQL_PARAMETERIZED_PLUGINS: Record<string, SqlParamConfig> = {
  postgresql: postgresSqlMode,
  fujitsupostgres: postgresSqlMode,
  oracledb: { ...knexSqlMode, noBooleanLiteral: true },
  mysql: mysqlSqlMode,
  mariadb: mysqlSqlMode,
  mssql: {
    ...knexSqlMode,
    escapeQuestionMarks: 'always',
    bracketNames: true,
    nestedComments: true,
    noBooleanLiteral: true,
  },
  ibmdb: knexSqlMode,
  // Old Databricks queries have no `mode`; anything that isn't GUI runs as SQL.
  databricks: {
    fields: ['sql_query', 'query'],
    isSql: (o) => o?.mode !== 'gui',
    placeholder: namedColon,
    ...backslashStrings,
  },
  // GUI mode's `query` operation also runs raw SQL with query_params.
  bigquery: {
    fields: ['query'],
    isSql: (o) => o?.mode === 'sql' || (o?.mode === 'gui' && o?.operation === 'query'),
    placeholder: namedAt,
    ...backslashStrings,
    hashComments: always,
    tripleQuotes: always,
  },
  // Spanner's PostgreSQL dialect binds by position ($1, $2, …) in query_params order.
  spanner: {
    fields: ['sql'],
    isSql: always,
    placeholder: (index, o) => (o?.dialect === 'postgresql' ? `$${index + 1}` : namedAt(index)),
    doubleQuotedStrings: googleSql,
    backslashEscapes: googleSql,
    backslashQuote: googleSql,
    hashComments: googleSql,
    tripleQuotes: googleSql,
  },
  supabase: {
    ...postgresSqlMode,
    isSql: (o) => !o?.operation || o.operation === 'sql_query',
  },
  // Snowflake :1, :2 … bind by 1-based position in query_params and can repeat.
  snowflake: {
    fields: ['query'],
    isSql: (o) => o?.mode !== 'gui',
    placeholder: (index) => `:${index + 1}`,
    backslashEscapes: always,
    slashComments: true,
  },
  // Athena and SAP HANA strings have no escape character: only the quote is doubled.
  athena: { fields: ['query'], isSql: always, placeholder: positionalMark, positional: true },
  saphana: { fields: ['query'], isSql: always, placeholder: positionalMark, positional: true },
  clickhouse: {
    fields: ['query'],
    isSql: (o) => o?.operation === 'sql',
    placeholder: (index, _o, value) => `{tj_param_${index}:${clickHouseType(value)}}`,
    backslashEscapes: always,
    hashComments: always,
  },
  awsredshift: { fields: ['sql_query'], isSql: always, placeholder: namedColon, backslashEscapes: always },
  // Doubling both \ and ' keeps the value inside the string whether or not \ escapes in N1QL.
  couchbase: {
    fields: ['query'],
    isSql: (o) => o?.operation === 'query',
    placeholder: (index) => `$tj_param_${index}`,
    doubleQuotedStrings: always,
    backslashEscapes: always,
  },
  cosmosdb: {
    fields: ['query'],
    isSql: (o) => o?.operation === 'query_database',
    placeholder: namedAt,
    ...backslashStrings,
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
  // From past the opening /*, so the * of /*/ is not read as the start of its own closing */.
  let depth = 1;
  for (let i = start + 2; i < sql.length - 1; i++) {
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

// The expression doubles single quotes itself: x.replaceAll("'", "''"), x.replace(/'/g, "''") or
// x.split("'").join("''"). Needed when values were pasted; left alone it would store O''Brien.
const DOUBLES_QUOTES =
  /\.replace(All)?\(\s*(["'`]'["'`]|\/'\/g)\s*,\s*["'`]''["'`]\s*\)|\.split\(\s*["`]'["`]\s*\)\s*\.join\(\s*["`]''["`]\s*\)/;
// The same done with a backslash, for databases that read \' : x.replaceAll("'", "\\'").
const BACKSLASHES_QUOTES = /\.replace(All)?\(\s*(["'`]'["'`]|\/'\/g)\s*,\s*["'`]\\\\'["'`]\s*\)/;
// Two or more quoted strings separated by commas, without backslashes: 'a','b'.
const QUOTED = String.raw`\s*'(?:[^'\\]|'')*'\s*`;
const QUOTED_LIST = new RegExp(`^${QUOTED}(?:,${QUOTED})+$`);
// The expression falls back to null: x || null, x ?? null, cond ? null : x, cond ? x : null.
const NULL_FALLBACK = /(\|\||\?\?|\?|:)\s*null\b/;
// The expression puts the quotes around the value itself: "'" + x + "'" or `'${x}'`.
const ADDS_QUOTES = /["`]'|'["`]/;
const QUOTED_VALUE = new RegExp(`^${QUOTED}$`);
// Oracle q'[…]': the closing delimiter of each opening one; any other character closes itself.
const CLOSING_DELIMITER: Record<string, string> = { '[': ']', '{': '}', '(': ')', '<': '>' };

// A value as the text it had when it was pasted into the SQL.
const asPastedText = (value: unknown) =>
  typeof value === 'string' ? value : typeof value === 'object' ? JSON.stringify(value) : String(value);

type SqlBinding = { sql: string; params: [string, unknown][] };

/**
 * Rewrites `sql` so every {{ }} whose value is in `values` is written in (escaped when it sits inside
 * quotes) or, where that cannot be done safely, bound. Returns the SQL with the full query_params,
 * or undefined when nothing changed. A {{ }} in `singleValues` is always one string inside quotes, never
 * a list, and is refused where the text cannot be escaped.
 */
export function bindSqlParams(
  sql: string,
  values: Options,
  config: SqlParamConfig,
  options: Options,
  existingParams: [string, unknown][] = [],
  singleValues: ReadonlySet<string> = new Set()
): SqlBinding | undefined {
  const params: [string, unknown][] = [...existingParams];
  const indexByTemplate = new Map<string, number>();
  const doubleQuotedStrings = config.doubleQuotedStrings?.(options) ?? false;
  const backslashEscapes = config.backslashEscapes?.(options) ?? false;
  const backslashQuote = config.backslashQuote?.(options) ?? false;
  const hashComments = config.hashComments?.(options) ?? false;
  const tripleQuotes = config.tripleQuotes?.(options) ?? false;
  let changed = false;

  const lookupKey = (template: string) => template.replace(/\n/g, ' ');
  const known = (template: string) => Object.prototype.hasOwnProperty.call(values, lookupKey(template));
  const valueOf = (template: string) => values[lookupKey(template)];

  const bind = (template: string) => {
    const value = valueOf(template);
    let index = config.positional ? undefined : indexByTemplate.get(template);
    if (index === undefined) {
      index = params.length;
      params.push([`tj_param_${index}`, value]);
      indexByTemplate.set(template, index);
    }
    changed = true;
    return config.placeholder(index, options, value);
  };

  // Only connectors that name parameters :name read them from the SQL text.
  const swapsNames = config.placeholder === namedColon;
  const paramNames = new Set(existingParams.map(([name]) => name).filter(Boolean));
  const holdsParamMarker = (text: string) =>
    swapsNames &&
    [...text.matchAll(/:(?=(\w+))/g)].some(([, name]) => paramNames.has(name) || /^tj_param_\d/.test(name));

  const refuse = (): never => {
    throw new QueryError(
      'Query could not be completed',
      'A value inside quotes in this query cannot be written safely. Use a SQL parameter for it instead.',
      {}
    );
  };

  const paste = (text: string) => {
    changed = true;
    return text;
  };

  const doubleBackslashes = (text: string) => text.replace(/\\/g, '\\\\');
  // `mark` is the quote character; in a triple-quoted string every single quote is escaped too.
  const escapeQuotes = (text: string, mark: string) =>
    text.split(mark).join(backslashQuote ? `\\${mark}` : mark + mark);

  // A '…' literal holding the text, for a value that stands on its own.
  const valueLiteral = (text: string) => {
    if (backslashEscapes) return `'${escapeQuotes(doubleBackslashes(text), "'")}'`;
    if (!config.eStrings || !text.includes('\\')) return `'${escapeQuotes(text, "'")}'`;
    return `E'${escapeQuotes(doubleBackslashes(text), "'")}'`;
  };

  const writeBare = (template: string) => {
    if (!known(template)) return template;
    const value = valueOf(template);
    const number = numberLiteral(value);
    if (number !== undefined) return paste(number);
    if (value === null || value === undefined) return paste('NULL');
    // {{x || null}}, {{x === "" ? null : x}}: the expression falls back to NULL, so it holds a value,
    // never a piece of SQL.
    if (typeof value === 'string') {
      if (!NULL_FALLBACK.test(template)) return paste(value);
      if (ADDS_QUOTES.test(template) && QUOTED_VALUE.test(value) && !holdsParamMarker(value)) return paste(value);
      return holdsParamMarker(value) ? bind(template) : paste(valueLiteral(value));
    }
    if (typeof value === 'boolean' && !config.noBooleanLiteral) return paste(String(value));
    // JSON text is only a safe literal where "…" is a string.
    if (typeof value === 'object' && doubleQuotedStrings) return paste(JSON.stringify(value));
    return bind(template);
  };

  // A {{ }} inside a quoted name: the name is written in, with the closing quote doubled so it
  // stays inside.
  const writeName = (text: string, closer: string) => {
    const name = text.replace(TEMPLATE, (template) =>
      known(template)
        ? paste(
            asPastedText(valueOf(template))
              .split(closer)
              .join(closer + closer)
          )
        : template
    );
    return name !== text && holdsParamMarker(name) ? refuse() : name;
  };

  // Text whose quoting the scanner cannot follow: a {{ }} with a value in it refuses the query.
  const withoutValues = (text: string) => ((text.match(TEMPLATE) || []).some(known) ? refuse() : text);

  // Text written as before binding ($$…$$ bodies, q'[…]'): the scanner does not look inside.
  const pasted = (text: string) =>
    text.replace(TEMPLATE, (template) => {
      if (singleValues.has(template)) return refuse();
      return known(template) ? paste(asPastedText(valueOf(template))) : template;
    });

  // The text of a {{ }} inside quotes, as the pasted query meant it; undefined for an empty value.
  const quotedText = (template: string) => {
    const value = valueOf(template);
    if (value === null || value === undefined) return undefined;
    const text = asPastedText(value);
    if (typeof value !== 'string') return text;
    if (DOUBLES_QUOTES.test(template)) return text.replace(/''/g, "'");
    return BACKSLASHES_QUOTES.test(template) ? text.replace(/\\'/g, "'") : text;
  };

  // The brackets open where the scan is: true for IN ( and [, whose items may be a list.
  const openBrackets: boolean[] = [];
  // Whether a literal written after `tail` is an item of an IN list or array of its own, not part of an expression.
  const isListItem = (tail: string) => !!openBrackets[openBrackets.length - 1] && /[([,]\s*\w?$/.test(tail);

  // A string literal holding {{ }}; `tail` is the end of the SQL written so far, which tells its prefix.
  const writeLiteral = (tail: string, quote: string, body: string): string => {
    const pieces = body.split(/(\{\{.*?\}\})/s);
    const isValue = (piece: string, i: number) => i % 2 === 1 && known(piece);
    if (!pieces.some(isValue)) return quote + body + quote;

    if (pieces.length === 3 && pieces[0] === '' && pieces[2] === '') {
      // '{{list}}' holding a','b: the value closes and reopens the quotes to make a list, as apps
      // built before values were escaped do (ids.join("','")). Only a clean list of quoted strings
      // is written that way, and only in an IN list or array: anywhere else the extra strings would be
      // extra columns or arguments. Not when the expression escapes quotes itself: its value is one string.
      const value = valueOf(pieces[1]);
      const escapesItself = DOUBLES_QUOTES.test(pieces[1]) || BACKSLASHES_QUOTES.test(pieces[1]);
      const canBeList = quote === "'" && isListItem(tail) && !escapesItself && !singleValues.has(pieces[1]);
      const list = canBeList && typeof value === 'string' && `'${value}'`;
      if (list && QUOTED_LIST.test(list)) return holdsParamMarker(list) ? refuse() : paste(list);
      if (quotedText(pieces[1]) === undefined) return paste('NULL');
    }

    const mark = quote[0];
    const eString = quote === "'" && /(^|[^\w$])E$/i.test(tail);
    const escapesBackslash = backslashEscapes || eString;
    const texts = pieces.map((piece, i) => (isValue(piece, i) ? (quotedText(piece) ?? 'null') : undefined));

    // Cases the escaping cannot cover: a fixed part ending in a backslash would escape the value's
    // first character, and r'…' or b'…' strings have rules of their own. The marker is looked for in
    // the whole string: the text around a value can complete a name.
    const endsInBackslash = pieces.some((piece, i) => i % 2 === 0 && /(^|[^\\])(\\\\)*\\$/.test(piece));
    const rawString = backslashQuote && /(^|[^\w$])(r|b|rb|br)$/i.test(tail);
    const holdsMarker = holdsParamMarker(pieces.map((piece, i) => texts[i] ?? piece).join(''));
    if ((endsInBackslash && escapesBackslash) || rawString || holdsMarker) return refuse();

    const write = (value: (text: string) => string, fixed: (text: string) => string = (text) => text) =>
      paste(
        quote + pieces.map((piece, i) => (texts[i] === undefined ? fixed(piece) : value(texts[i]))).join('') + quote
      );
    if (escapesBackslash) return write((text) => escapeQuotes(doubleBackslashes(text), mark));
    if (!config.eStrings || !(endsInBackslash || texts.some((text) => text?.includes('\\'))))
      return write((text) => escapeQuotes(text, mark));
    // PostgreSQL, a value with or after a backslash: only an E'…' string reads it the same under either
    // standard_conforming_strings setting. Another prefix (N'…') leaves no room for it.
    if (/[\w$&]$/.test(tail)) return refuse();
    return 'E' + write((text) => escapeQuotes(doubleBackslashes(text), mark), doubleBackslashes);
  };

  let out = '';
  // The end of `out`, for the checks on what comes before a quote or bracket: reading `out` itself each
  // time makes a long query take seconds. The 'x' stands for the text cut off, so ^ matches only the real start.
  let tail = '';
  const append = (text: string) => {
    out += text;
    tail += text;
    if (tail.length > 512) tail = `x${tail.slice(-256)}`;
  };
  let i = 0;
  while (i < sql.length) {
    if (sql.startsWith('{{', i)) {
      const close = sql.indexOf('}}', i + 2);
      if (close >= 0) {
        append(writeBare(sql.slice(i, close + 2)));
        i = close + 2;
        continue;
      }
    }
    const lineComment =
      sql.startsWith('--', i) || (hashComments && sql[i] === '#') || (config.slashComments && sql.startsWith('//', i));
    if (lineComment || sql.startsWith('/*', i)) {
      let end = lineComment ? sql.indexOf('\n', i) : blockCommentEnd(sql, i, !!config.nestedComments);
      if (end < 0) end = sql.length;
      append(sql.slice(i, end));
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
      append(close < sql.length ? writeLiteral(tail, triple, body) : triple + withoutValues(body));
      i = Math.min(close + 3, sql.length);
      continue;
    }
    const dollarTag = sql[i] === '$' && !/[\w$]$/.test(tail) && /^\$([A-Za-z_]\w*)?\$/.exec(sql.slice(i, i + 64))?.[0];
    const oracleQuote = sql[i] === "'" && /(^|[^\w$])N?Q$/i.test(tail) && sql[i + 1];
    if (dollarTag || oracleQuote) {
      const closing = dollarTag || `${CLOSING_DELIMITER[oracleQuote] ?? oracleQuote}'`;
      const close = sql.indexOf(closing, i + (dollarTag ? dollarTag.length : 2));
      const end = close < 0 ? sql.length : close + closing.length;
      append(pasted(sql.slice(i, end)));
      i = end;
      continue;
    }
    // `name` and (SQL Server) [name]: a quote inside is part of the name, not the start of a string.
    const nameCloser = sql[i] === '`' ? '`' : config.bracketNames && sql[i] === '[' ? ']' : '';
    if (nameCloser) {
      const end = literalEnd(sql, i, nameCloser, false);
      append(writeName(sql.slice(i, end), nameCloser));
      i = end;
      continue;
    }
    const quote = sql[i];
    if (quote === "'" || quote === '"') {
      const escapes = backslashEscapes || (quote === "'" && /(^|[^\w$])E$/i.test(tail));
      const end = literalEnd(sql, i, quote, escapes);
      const closed = sql[end - 1] === quote && end - 1 > i;
      const body = sql.slice(i + 1, closed ? end - 1 : end);
      if (!closed) append(quote + withoutValues(body));
      else if (quote === "'" || doubleQuotedStrings) append(writeLiteral(tail, quote, body));
      // "{{col}}" where double quotes name an identifier.
      else append(quote + writeName(body, quote) + quote);
      i = end;
      continue;
    }
    if (sql[i] === '(' || sql[i] === '[') openBrackets.push(sql[i] === '[' || /(^|[^\w$])IN\s*$/i.test(tail));
    else if (sql[i] === ')' || sql[i] === ']') openBrackets.pop();
    append(sql[i]);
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
