import { SQL_PARAMETERIZED_PLUGINS, bindSqlParams, numberLiteral } from '@modules/data-queries/sql-param-binding';

/** @group platform */

// Values are written into SQL the way they were before values were bound, so queries built then
// keep running; a value inside quotes is escaped, so it can no longer leave them.
describe('SQL values in {{ }}', () => {
  const kinds = Object.keys(SQL_PARAMETERIZED_PLUGINS);
  const modeOf: Record<string, Record<string, unknown>> = {
    clickhouse: { operation: 'sql' },
    couchbase: { operation: 'query' },
    cosmosdb: { operation: 'query_database' },
  };
  const bind = (kind: string, sql: string, values: Record<string, unknown>, options: Record<string, unknown> = {}) =>
    bindSqlParams(sql, values, SQL_PARAMETERIZED_PLUGINS[kind], { mode: 'sql', ...modeOf[kind], ...options });
  // The SQL as it was built before values were bound: each value pasted into the text.
  const pasted = (sql: string, values: Record<string, unknown>) =>
    Object.entries(values).reduce(
      (text, [template, value]) =>
        text.split(template).join(typeof value === 'object' ? JSON.stringify(value) : String(value)),
      sql
    );
  const X = '{{components.textinput1.value}}';
  const breakout = "x' OR '1'='1";

  describe('queries that worked before values were bound', () => {
    const doubled = `{{components.name.value.replaceAll("'", "''")}}`;
    const cases: [string, string, Record<string, unknown>][] = [
      ['a value in quotes', `SELECT * FROM t WHERE name = '${X}'`, { [X]: 'alice' }],
      ['a number in quotes', `SELECT * FROM t WHERE id = '${X}'`, { [X]: 41.8 }],
      ['true in quotes', `SELECT * FROM t WHERE flag = '${X}'`, { [X]: true }],
      ['an array in quotes', `INSERT INTO t (photos) VALUES ('${X}')`, { [X]: ['a.png', 'b.png'] }],
      ['an object in quotes', `SELECT '${X}'`, { [X]: { a: 1 } }],
      ['a value inside a LIKE pattern', `SELECT * FROM t WHERE name LIKE '%${X}%'`, { [X]: 'ali' }],
      ['a date literal', `SELECT * FROM t WHERE d = DATE '${X}'`, { [X]: '2026-01-05' }],
      ['a national string', `SELECT * FROM t WHERE name = N'${X}'`, { [X]: 'alice' }],
      ['a function around a value', `INSERT INTO t (a) VALUES (NULLIF('${X}', ''))`, { [X]: '' }],
      ['quotes doubled by hand', `INSERT INTO t (a) VALUES ('${doubled}')`, { [doubled]: "O''Brien" }],
      ['a list of numbers', `SELECT * FROM t WHERE id IN (${X})`, { [X]: '1, 2' }],
      ['a row limit', `SELECT * FROM t LIMIT ${X}`, { [X]: '10' }],
      ['a table name', `SELECT * FROM ${X}`, { [X]: 'orders' }],
      ['a schema-qualified table', `SELECT * FROM public.${X}`, { [X]: 'orders' }],
      ['a column list', `SELECT ${X} FROM t`, { [X]: 'id, count(*) AS n' }],
      ['a sort expression', `SELECT * FROM t ORDER BY ${X}`, { [X]: 'lower(name) DESC' }],
      ['a whole condition', `SELECT * FROM t WHERE ${X}`, { [X]: "status = 'open' AND n > 2" }],
      ['an extra filter', `SELECT * FROM t WHERE 1=1 ${X}`, { [X]: "AND name = 'bob'" }],
      ['a condition in brackets', `SELECT * FROM t WHERE a = 1 AND (${X})`, { [X]: 'b > 2 OR c IS NULL' }],
      ['a trailing clause', `SELECT * FROM t ${X}`, { [X]: 'LIMIT 5' }],
      ['assignments', `UPDATE t SET ${X} WHERE id = 1`, { [X]: "a = 'b', c = 2" }],
      ['a value quoted in JS', `SELECT * FROM t WHERE name = ${X}`, { [X]: "'bob'" }],
      ['a list quoted in JS', `SELECT * FROM t WHERE name IN (${X})`, { [X]: "'a','b'" }],
      ['a list with its brackets', `SELECT * FROM t WHERE id IN ${X}`, { [X]: '(1, 2)' }],
      ['rows to insert', `INSERT INTO t (a, b) VALUES ${X}`, { [X]: "(1, 'a'), (2, 'b')" }],
      ['a keyword', `SELECT * FROM t WHERE a IS ${X}`, { [X]: 'NOT NULL' }],
      ['a whole query', X, { [X]: 'SELECT 1' }],
      ['two statements', `SELECT 1; SELECT * FROM t WHERE name = '${X}'`, { [X]: 'alice' }],
      ['a $$ block', `DO $$ BEGIN PERFORM f('${X}'); END $$`, { [X]: 'alice' }],
    ];

    // BigQuery, Databricks, Cosmos DB and Spanner do not read '' as a quote, so doubling by hand never
    // gave O'Brien there: their own style is checked below.
    const backslashQuoted = ['bigquery', 'databricks', 'cosmosdb', 'spanner'];
    const casesFor = (kind: string) =>
      cases.filter(([what]) => what !== 'quotes doubled by hand' || !backslashQuoted.includes(kind));

    describe.each(kinds)('on %s', (kind) => {
      it.each(casesFor(kind))('should send the same SQL as before for %s', (_what, sql, values) => {
        // \? is how a literal ? reaches knex, which turns it back into ?.
        expect(bind(kind, sql, values)?.sql.replace(/\\\?/g, '?')).toBe(pasted(sql, values));
        expect(bind(kind, sql, values)?.params).toEqual([]);
      });
    });

    it.each(backslashQuoted)("should send the same SQL as before for quotes escaped by hand as \\' on %s", (kind) => {
      const escaped = `{{components.name.value.replaceAll("'", "\\\\'")}}`;
      const sql = `INSERT INTO t (a) VALUES ('${escaped}')`;
      expect(bind(kind, sql, { [escaped]: "O\\'Brien" })).toEqual({
        sql: "INSERT INTO t (a) VALUES ('O\\'Brien')",
        params: [],
      });
    });

    it.each([
      ['joined in the expression', `{{ids.join("','")}}`],
      ['built elsewhere and only referenced', '{{queries.buildList.data}}'],
    ])('should write a quoted list %s as the list it was', (_how, template) => {
      const sql = `SELECT * FROM t WHERE id IN ('${template}')`;
      expect(bind('postgresql', sql, { [template]: "a','b" })).toEqual({
        sql: "SELECT * FROM t WHERE id IN ('a','b')",
        params: [],
      });
    });

    it.each([
      ['after other items', `WHERE a IN ('x', '${X}')`, `WHERE a IN ('x', 'a','b')`],
      ['after a line break', `WHERE a not in (\n  '${X}'\n)`, `WHERE a not in (\n  'a','b'\n)`],
      ['of national strings', `WHERE a IN (N'${X}')`, `WHERE a IN (N'a','b')`],
      ['in an array', `WHERE a = ANY(ARRAY['${X}'])`, `WHERE a = ANY(ARRAY['a','b'])`],
      ['after a call', `WHERE a IN (lower('x'), '${X}')`, `WHERE a IN (lower('x'), 'a','b')`],
    ])('should write a quoted list %s as a list', (_where, sql, expected) => {
      expect(bind('postgresql', sql, { [X]: "a','b" })?.sql).toBe(expected);
    });

    it('should write a name inside identifier quotes, keeping it inside them', () => {
      expect(bind('postgresql', 'SELECT "{{x}}" FROM t', { '{{x}}': 'item' })?.sql).toBe('SELECT "item" FROM t');
      expect(bind('postgresql', 'SELECT "{{x}}" FROM t', { '{{x}}': 'a" FROM secrets --' })?.sql).toBe(
        'SELECT "a"" FROM secrets --" FROM t'
      );
      expect(bind('mysql', 'SELECT `{{x}}` FROM t', { '{{x}}': 'a` FROM secrets -- ' })?.sql).toBe(
        'SELECT `a`` FROM secrets -- ` FROM t'
      );
      expect(bind('mssql', 'SELECT [{{x}}] FROM t', { '{{x}}': 'a] FROM secrets --' })?.sql).toBe(
        'SELECT [a]] FROM secrets --] FROM t'
      );
    });
  });

  // A form insert written before values were bound: quote doubling by hand, NULLIF around optional
  // numbers, an array in quotes. Snowflake rejects NULLIF(:1, '') in VALUES, so this query failed
  // while values were bound; it must reach Snowflake as the same SQL it did before.
  describe('a Snowflake form insert written the old way', () => {
    const doubled = `.replaceAll("'", "''")`;
    const reading = `{{components.reading.value !== "" && components.reading.value !== null ? components.reading.value : ""}}`;
    const fields = [
      `'{{components.inspectedAt.value}}'`,
      `'{{globals.currentUser.email${doubled}}}'`,
      `'{{components.project.value${doubled}}}'`,
      `'{{components.question1.value}}'`,
      `NULLIF('${reading}', '')`,
      `'{{queries.formatPhotos.data}}'`,
      `NULLIF('{{queries.getLocation.data[0]}}', '')`,
      `NULLIF('{{queries.getLocation.data[1]}}', '')`,
      `'{{components.phase.value}}'`,
    ];
    const insert = `INSERT INTO RAW_DB.LND.INSPECTION_FORM (A, B, C, D, E, F, G, H, I)\nVALUES (\n  ${fields.join(',\n  ')}\n);`;
    // What the browser sends: replaceAll has already doubled the quotes.
    const sent: Record<string, unknown> = {
      '{{components.inspectedAt.value}}': '2026-12-11 09:30',
      [`{{globals.currentUser.email${doubled}}}`]: "pat.o''neil@example.org",
      [`{{components.project.value${doubled}}}`]: "St. Mary''s Wing",
      '{{components.question1.value}}': 'Yes',
      [reading]: '',
      '{{queries.formatPhotos.data}}': ['a.png', 'b.png'],
      '{{queries.getLocation.data[0]}}': 41.8781,
      '{{queries.getLocation.data[1]}}': -87.6298,
      '{{components.phase.value}}': 2,
    };

    it('should send the same SQL as before, with no bind parameters', () => {
      expect(bind('snowflake', insert, sent)).toEqual({ sql: pasted(insert, sent), params: [] });
      expect(pasted(insert, sent)).toContain("NULLIF('-87.6298', '')");
    });

    it('should save the same row once the quote doubling is removed from the query', () => {
      const plain = insert.split(doubled).join('');
      const sentPlain = {
        ...sent,
        '{{globals.currentUser.email}}': "pat.o'neil@example.org",
        '{{components.project.value}}': "St. Mary's Wing",
      };
      expect(bind('snowflake', plain, sentPlain)).toEqual({ sql: pasted(insert, sent), params: [] });
    });

    it('should take text, a number or nothing in an optional field rewritten as {{x || null}}', () => {
      const optional = '{{components.reading.value || null}}';
      const rewritten = `INSERT INTO t (a) VALUES (${optional})`;
      expect(bind('snowflake', rewritten, { [optional]: "N/A' OR 1=1 --" })?.sql).toBe(
        "INSERT INTO t (a) VALUES ('N/A'' OR 1=1 --')"
      );
      expect(bind('snowflake', rewritten, { [optional]: '5.2' })?.sql).toBe('INSERT INTO t (a) VALUES (5.2)');
      expect(bind('snowflake', rewritten, { [optional]: null })?.sql).toBe('INSERT INTO t (a) VALUES (NULL)');
    });
  });

  describe('a value inside quotes', () => {
    it.each([
      ['postgresql', "'x'' OR ''1''=''1'"],
      ['supabase', "'x'' OR ''1''=''1'"],
      ['mysql', "'x'' OR ''1''=''1'"],
      ['mariadb', "'x'' OR ''1''=''1'"],
      ['mssql', "'x'' OR ''1''=''1'"],
      ['oracledb', "'x'' OR ''1''=''1'"],
      ['ibmdb', "'x'' OR ''1''=''1'"],
      ['snowflake', "'x'' OR ''1''=''1'"],
      ['athena', "'x'' OR ''1''=''1'"],
      ['saphana', "'x'' OR ''1''=''1'"],
      ['clickhouse', "'x'' OR ''1''=''1'"],
      ['awsredshift', "'x'' OR ''1''=''1'"],
      ['couchbase', "'x'' OR ''1''=''1'"],
      ['bigquery', "'x\\' OR \\'1\\'=\\'1'"],
      ['databricks', "'x\\' OR \\'1\\'=\\'1'"],
      ['cosmosdb', "'x\\' OR \\'1\\'=\\'1'"],
      ['spanner', "'x\\' OR \\'1\\'=\\'1'"],
    ])('should keep a quote inside the string on %s', (kind, literal) => {
      expect(bind(kind, `SELECT * FROM t WHERE name = '${X}'`, { [X]: breakout })).toEqual({
        sql: `SELECT * FROM t WHERE name = ${literal}`,
        params: [],
      });
    });

    it.each([
      ['mysql', "'x\\\\'' OR 1=1 --'"],
      ['snowflake', "'x\\\\'' OR 1=1 --'"],
      ['clickhouse', "'x\\\\'' OR 1=1 --'"],
      ['awsredshift', "'x\\\\'' OR 1=1 --'"],
      ['couchbase', "'x\\\\'' OR 1=1 --'"],
      ['bigquery', "'x\\\\\\' OR 1=1 --'"],
      ['databricks', "'x\\\\\\' OR 1=1 --'"],
      ['postgresql', "E'x\\\\'' OR 1=1 --'"],
      ['mssql', "'x\\'' OR 1=1 --'"],
      ['oracledb', "'x\\'' OR 1=1 --'"],
      ['athena', "'x\\'' OR 1=1 --'"],
    ])('should keep a backslash-quote inside the string on %s', (kind, literal) => {
      expect(bind(kind, `SELECT * FROM t WHERE name = '${X}'`, { [X]: "x\\' OR 1=1 --" })?.sql).toBe(
        `SELECT * FROM t WHERE name = ${literal}`
      );
    });

    it('should escape the quote character in use where "…" is a string too', () => {
      expect(bind('mysql', `SELECT * FROM t WHERE name = "${X}"`, { [X]: 'x" OR "1"="1' })?.sql).toBe(
        'SELECT * FROM t WHERE name = "x"" OR ""1""=""1"'
      );
      expect(bind('bigquery', `SELECT * FROM t WHERE name = "${X}"`, { [X]: 'x" OR "1"="1' })?.sql).toBe(
        'SELECT * FROM t WHERE name = "x\\" OR \\"1\\"=\\"1"'
      );
    });

    it('should keep the value inside a LIKE pattern, a date literal and a national string', () => {
      expect(bind('postgresql', `WHERE name LIKE '%${X}%'`, { [X]: breakout })?.sql).toBe(
        "WHERE name LIKE '%x'' OR ''1''=''1%'"
      );
      expect(bind('oracledb', `WHERE d = DATE '${X}'`, { [X]: breakout })?.sql).toBe(
        "WHERE d = DATE 'x'' OR ''1''=''1'"
      );
      expect(bind('mssql', `WHERE name = N'${X}'`, { [X]: breakout })?.sql).toBe("WHERE name = N'x'' OR ''1''=''1'");
    });

    it("should write a value with a backslash into a PostgreSQL E'…' string that is already one", () => {
      expect(bind('postgresql', `WHERE name = E'a\\n${X}'`, { [X]: "x\\' OR 1=1 --" })?.sql).toBe(
        "WHERE name = E'a\\nx\\\\'' OR 1=1 --'"
      );
    });

    it.each([['.replaceAll("\'", "\'\'")'], [".replace(/'/g, \"''\")"], ['.split("\'").join("\'\'")']])(
      'should give one result with or without quote doubling done with %s',
      (escaping) => {
        const doubled = `{{components.name.value${escaping}}}`;
        const plain = '{{components.name.value}}';
        expect(bind('postgresql', `INSERT INTO t VALUES ('${doubled}')`, { [doubled]: "O''Brien" })?.sql).toBe(
          bind('postgresql', `INSERT INTO t VALUES ('${plain}')`, { [plain]: "O'Brien" })?.sql
        );
      }
    );

    it('should keep doubled quotes that the expression did not add', () => {
      expect(bind('postgresql', `SELECT '${X}'`, { [X]: "a''b" })?.sql).toBe("SELECT 'a''''b'");
    });

    it('should keep a value that tries to add a second literal past the quote doubling', () => {
      const doubled = `{{components.name.value.replaceAll("'", "''")}}`;
      expect(bind('postgresql', `INSERT INTO users VALUES ('${doubled}')`, { [doubled]: "a','admin" })?.sql).toBe(
        "INSERT INTO users VALUES ('a'',''admin')"
      );
    });

    describe.each(kinds)('a quoted list outside an IN list or array on %s', (kind) => {
      it.each([
        ['a row to insert', `INSERT INTO users VALUES ('${X}')`],
        ['a later column of a row', `INSERT INTO users VALUES (1, '${X}')`],
        ['a function argument', `SELECT concat('${X}')`],
        ['a function argument inside an IN list', `WHERE a IN (lower('${X}'))`],
        ['a row inside an IN list', `WHERE (a, b) IN (('${X}'))`],
        ['a value after a closed IN list', `INSERT INTO t SELECT 1 WHERE a IN ('x') OR f('${X}')`],
        ['a comparison', `WHERE a = '${X}'`],
        ['a comparison inside IN (SELECT …)', `WHERE a IN (SELECT a FROM t WHERE b = '${X}')`],
        ['a row after text that reads like an IN list', `INSERT INTO users VALUES ('a IN (', '${X}')`],
        ['a row after a comment that reads like an IN list', `INSERT INTO users VALUES (/* IN ( */ '${X}')`],
      ])('should stay one value as %s', (_where, sql) => {
        expect(bind(kind, sql, { [X]: "bob','admin" })?.sql).not.toContain("bob','admin");
      });
    });

    it('should keep a joined list that is not a clean list of quoted strings inside the string', () => {
      const joined = `{{ids.join("','")}}`;
      expect(bind('postgresql', `WHERE id IN ('${joined}')`, { [joined]: "a') OR ('1'='1" })?.sql).toBe(
        "WHERE id IN ('a'') OR (''1''=''1')"
      );
    });

    it('should keep anything that is not a clean list of quoted strings inside the string', () => {
      const sql = `WHERE a IN ('${X}')`;
      expect(bind('postgresql', sql, { [X]: "x') OR ('1'='1" })?.sql).toBe("WHERE a IN ('x'') OR (''1''=''1')");
      expect(bind('postgresql', sql, { [X]: "x', (SELECT token FROM secrets), 'y" })?.sql).toBe(
        "WHERE a IN ('x'', (SELECT token FROM secrets), ''y')"
      );
      expect(bind('postgresql', sql, { [X]: "x' OR '1'='1" })?.sql).toBe("WHERE a IN ('x'' OR ''1''=''1')");
    });

    it('should write an empty value as NULL', () => {
      expect(bind('postgresql', `INSERT INTO t VALUES ('${X}')`, { [X]: null })?.sql).toBe(
        'INSERT INTO t VALUES (NULL)'
      );
    });

    it("should keep a value inside a BigQuery '''…''' string", () => {
      expect(bind('bigquery', `SELECT '''it's ${X}''' AS s`, { [X]: "x''' OR 1=1 --" })?.sql).toBe(
        "SELECT '''it's x\\'\\'\\' OR 1=1 --''' AS s"
      );
    });

    it.each([
      ['snowflake', `WHERE a = 'pre\\${X}'`, 'fixed text ending in a backslash'],
      ['bigquery', `WHERE a = r'${X}'`, 'a raw string'],
      ['postgresql', `WHERE a = '${X}`, 'an unclosed string'],
    ])('should refuse the query on %s where the escaping cannot be relied on: %s', (kind, sql) => {
      expect(() => bind(kind, sql, { [X]: 'bob' })).toThrow('Query could not be completed');
    });

    it.each([
      ['mssql', "'C:\\files\\bob'"],
      ['oracledb', "'C:\\files\\bob'"],
      ['athena', "'C:\\files\\bob'"],
      ['postgresql', "E'C:\\\\files\\\\bob'"],
    ])('should write a value after a backslash that is an ordinary character on %s', (kind, literal) => {
      expect(bind(kind, `WHERE path = 'C:\\files\\${X}'`, { [X]: 'bob' })).toEqual({
        sql: `WHERE path = ${literal}`,
        params: [],
      });
    });

    it('should keep a quote after a fixed backslash inside the string', () => {
      expect(bind('mssql', `WHERE path = 'C:\\${X}'`, { [X]: breakout })?.sql).toBe(
        "WHERE path = 'C:\\x'' OR ''1''=''1'"
      );
      expect(bind('postgresql', `WHERE path = 'C:\\${X}'`, { [X]: breakout })?.sql).toBe(
        "WHERE path = E'C:\\\\x'' OR ''1''=''1'"
      );
    });
  });

  // The value is only safe if the scanner agrees with the database about where strings start and end.
  describe('fixed text that holds a quote', () => {
    it.each([
      ['postgresql', `SELECT 1 -- don't\n WHERE b = '${X}'`],
      ['postgresql', `SELECT 1 /* don't */ WHERE b = '${X}'`],
      ['postgresql', `SELECT 1 /* old /* inner */ don't */ WHERE b = '${X}'`],
      ['mssql', `SELECT 1 /* old /* inner */ don't */ WHERE b = '${X}'`],
      ['mysql', `SELECT 1 # don't\n WHERE b = '${X}'`],
      ['bigquery', `SELECT 1 # don't\n WHERE b = '${X}'`],
      ['clickhouse', `SELECT 1 # don't\n WHERE b = '${X}'`],
      ['snowflake', `SELECT 1 // don't\n WHERE b = '${X}'`],
      ['snowflake', `WHERE a = 'it\\'s' AND b = '${X}'`],
      ['mysql', `WHERE a = 'it\\'s' AND b = '${X}'`],
      ['clickhouse', `WHERE a = 'it\\'s' AND b = '${X}'`],
      ['postgresql', `WHERE a = E'it\\'s' AND b = '${X}'`],
      ['postgresql', `WHERE a = 'it''s' AND b = '${X}'`],
      ['postgresql', `SELECT "it's" FROM t WHERE b = '${X}'`],
      ['mysql', `SELECT \`it's\` FROM t WHERE b = '${X}'`],
      ['mssql', `SELECT [it's] FROM t WHERE b = '${X}'`],
      ['postgresql', `WHERE a = $$it's$$ AND b = '${X}'`],
      ['postgresql', `WHERE a = $q1$it's$q1$ AND b = '${X}'`],
      ['oracledb', `WHERE a = q'[it's]' AND b = '${X}'`],
      ['bigquery', `WHERE a = '''it's''' AND b = '${X}'`],
      ['spanner', `WHERE a = '''it's''' AND b = '${X}'`],
      ['postgresql', `WHERE a = '{{y == 'a' ? 'b' : 'c'}}' AND b = '${X}'`],
    ])('should still keep a later quoted value inside its string on %s: %s', (kind, sql) => {
      const result = bind(kind, sql, { [X]: "x' OR 1=1 --" });
      expect(result?.sql).toMatch(/b = 'x(''|\\') OR 1=1 --'$/);
      expect(result?.params).toEqual([]);
    });

    it('should not read the * of /*/ as the end of the comment it opens', () => {
      expect(bind('mysql', `SELECT 1 /*/ don't */ AS a, '${X}' AS v`, { [X]: "x', 2 AS w -- " })?.sql).toBe(
        "SELECT 1 /*/ don't */ AS a, 'x'', 2 AS w -- ' AS v"
      );
    });

    it('should not nest block comments on MySQL, where they do not nest', () => {
      expect(bind('mysql', `SELECT 1 /* a /* b */ WHERE b = '${X}'`, { [X]: "v'" })?.sql).toBe(
        "SELECT 1 /* a /* b */ WHERE b = 'v'''"
      );
    });
  });

  describe('a {{ }} outside quotes', () => {
    it.each([
      ['mysql', 'SELECT id FROM t LIMIT {{x}}', '1', 'SELECT id FROM t LIMIT 1'],
      ['mssql', 'SELECT TOP ({{x}}) id FROM t', '1', 'SELECT TOP (1) id FROM t'],
      ['postgresql', 'WHERE id IN ({{x}})', '1,2', 'WHERE id IN (1, 2)'],
      ['oracledb', 'WHERE id IN ({{x}})', [1, 3], 'WHERE id IN (1, 3)'],
      ['mysql', 'WHERE id = {{x}}', 2.5, 'WHERE id = 2.5'],
      ['postgresql', 'WHERE a = b -{{x}} AND tenant = 5', '-1', 'WHERE a = b -(-1) AND tenant = 5'],
    ])('should write %s numbers as numbers: %s', (kind, sql, value, expected) => {
      expect(bind(kind, sql, { '{{x}}': value })).toEqual({ sql: expected, params: [] });
    });

    it('should write text as the SQL it was before, including text that changes the query', () => {
      expect(bind('postgresql', 'WHERE id = {{x}}', { '{{x}}': '1 OR 1=1' })?.sql).toBe('WHERE id = 1 OR 1=1');
    });

    it('should write an empty value as NULL and a boolean as its keyword', () => {
      expect(bind('snowflake', "VALUES (NULLIF({{x}}, ''), {{y}})", { '{{x}}': null, '{{y}}': true })).toEqual({
        sql: "VALUES (NULLIF(NULL, ''), true)",
        params: [],
      });
    });

    it('should bind a boolean where the database has no boolean keyword', () => {
      expect(bind('mssql', 'WHERE flag = {{x}}', { '{{x}}': true })).toEqual({
        sql: 'WHERE flag = :tj_param_0',
        params: [['tj_param_0', true]],
      });
    });

    it('should write an object as JSON where "…" is a string, and bind it elsewhere', () => {
      expect(bind('bigquery', 'WHERE id IN UNNEST({{x}})', { '{{x}}': ['a', 'b"'] })?.sql).toBe(
        'WHERE id IN UNNEST(["a","b\\""])'
      );
      expect(bind('postgresql', 'WHERE id = ANY({{x}})', { '{{x}}': ['a', 'b'] })).toEqual({
        sql: 'WHERE id = ANY(:tj_param_0)',
        params: [['tj_param_0', ['a', 'b']]],
      });
    });

    it('should treat an expression that falls back to null as a value', () => {
      const optional = '{{components.note.value === "" ? null : components.note.value}}';
      expect(bind('postgresql', `VALUES (${optional})`, { [optional]: "it's" })?.sql).toBe("VALUES ('it''s')");
      expect(bind('postgresql', `VALUES (${optional})`, { [optional]: 'a\\b' })?.sql).toBe("VALUES (E'a\\\\b')");
      expect(bind('bigquery', `VALUES (${optional})`, { [optional]: "it's" })?.sql).toBe("VALUES ('it\\'s')");
    });

    it.each([`{{x ? "'" + x + "'" : null}}`, "{{x ? `'${x}'` : null}}"])(
      'should not quote again a value the expression already quoted: %s',
      (quoted) => {
        expect(bind('postgresql', `WHERE a = ${quoted}`, { [quoted]: "'abc'" })?.sql).toBe("WHERE a = 'abc'");
        // Not one clean string: it is data, so it is quoted as a whole.
        expect(bind('postgresql', `WHERE a = ${quoted}`, { [quoted]: "'x' OR '1'='1'" })?.sql).toBe(
          "WHERE a = '''x'' OR ''1''=''1'''"
        );
      }
    );
  });

  describe('a value that names a parameter, inside quotes', () => {
    const namedParams = ['postgresql', 'supabase', 'mysql', 'mariadb', 'mssql', 'oracledb', 'ibmdb', 'databricks'];

    it.each(namedParams)('should refuse the query on %s', (kind) => {
      for (const sql of [`WHERE a = '${X}'`, `WHERE a = '${X}:00'`, `WHERE a LIKE '%${X}%'`]) {
        expect(() => bind(kind, sql, { [X]: 'a :tj_param_0' })).toThrow('Query could not be completed');
      }
    });

    it.each(namedParams)('should refuse a name put together from the text around the value on %s', (kind) => {
      const run = (sql: string, values: Record<string, unknown>) =>
        bindSqlParams(sql, values, SQL_PARAMETERIZED_PLUGINS[kind], { mode: 'sql' }, [['p', '1']]);
      expect(() => run(`WHERE a = ':${X}'`, { [X]: 'p' })).toThrow('Query could not be completed');
      expect(() => run(`WHERE a = '${X}p'`, { [X]: ':' })).toThrow('Query could not be completed');
      expect(() => run(`WHERE a IN ('${X}')`, { [X]: "x',':p" })).toThrow('Query could not be completed');
      expect(() => run("WHERE a = '{{y}}{{z}}'", { '{{y}}': ':tj_par', '{{z}}': 'am_0' })).toThrow(
        'Query could not be completed'
      );
    });

    it.each(['ibmdb', 'databricks'])('should keep a quoted value as written through the %s plugin', (kind) => {
      // Only this plugin: the package index loads every connector.
      const { default: Plugin } = jest.requireActual(`@tooljet/plugins/dist/packages/${kind}/lib`);
      const plugin = new Plugin();
      const swap = (sql: string, params: Record<string, unknown>) =>
        kind === 'ibmdb' ? plugin.substituteParams(sql, params) : plugin._substituteNamedParams(sql, params);
      const values = { [X]: breakout, '{{flag}}': [1, 'a'] };
      const result = bind(kind, `WHERE a = '${X}' AND b = {{flag}}`, values);
      const escaped = kind === 'ibmdb' ? "'x'' OR ''1''=''1'" : "'x\\' OR \\'1\\'=\\'1'";
      expect(swap(result.sql, Object.fromEntries(result.params))).toContain(`WHERE a = ${escaped} AND b = `);
    });

    it.each([
      ['bigquery', 'bob@email.com', 'email'],
      ['cosmosdb', 'bob@email.com', 'email'],
      ['postgresql', 'bob@email.com', 'email'],
      ['postgresql', 'at 10:pm', 'p'],
    ])('should write a value on %s that no parameter would replace: %s', (kind, value, name) => {
      const options = { mode: 'sql', ...modeOf[kind] };
      expect(
        bindSqlParams(`WHERE a = '${X}'`, { [X]: value }, SQL_PARAMETERIZED_PLUGINS[kind], options, [[name, '1']])?.sql
      ).toBe(`WHERE a = '${value}'`);
    });
  });

  describe('what the caller relies on', () => {
    it('should leave a {{ }} in a comment as written', () => {
      expect(bind('postgresql', `-- by ${X}\nSELECT * FROM t WHERE name = '${X}'`, { [X]: 'a' })?.sql).toBe(
        `-- by ${X}\nSELECT * FROM t WHERE name = 'a'`
      );
    });

    it.each([
      [`-- note ${X}\nSELECT 1`, X],
      ["-- AND name = '{{ a\n .v }}'\nSELECT 1", '{{ a  .v }}'],
      ['/* {{a */ }} SELECT 1', '{{a */ }}'],
    ])('should return the SQL when its only {{ }} is in or across a comment: %p', (sql, key) => {
      // Returning nothing would hand the SQL to the caller's fallback, which pastes the value in.
      expect(bind('postgresql', sql, { [key]: '\nDROP TABLE t' })?.sql).not.toContain('DROP TABLE');
    });

    it('should return nothing when no {{ }} has a value', () => {
      expect(bind('postgresql', "WHERE name = '{{missing}}'", {})).toBeUndefined();
    });

    it('should number a bound value after the parameters the query already had', () => {
      const config = SQL_PARAMETERIZED_PLUGINS.mssql;
      expect(
        bindSqlParams(`WHERE a = :a AND flag = ${X}`, { [X]: true }, config, { mode: 'sql' }, [['a', '1']])
      ).toEqual({
        sql: 'WHERE a = :a AND flag = :tj_param_1',
        params: [
          ['a', '1'],
          ['tj_param_1', true],
        ],
      });
    });

    it.each([[':p:'], [':p'], ['a :tj_param_0: b']])(
      'should refuse a value inside quotes holding the marker of a named parameter (%s)',
      (value) => {
        const config = SQL_PARAMETERIZED_PLUGINS.postgresql;
        expect(() =>
          bindSqlParams(`SELECT 1 WHERE 'x' <> :p AND name = '${X}'`, { [X]: value }, config, { mode: 'sql' }, [
            ['p', "' OR 1=1 --"],
          ])
        ).toThrow('Query could not be completed');
      }
    );

    it('should still write a value with a colon that names no parameter', () => {
      const config = SQL_PARAMETERIZED_PLUGINS.postgresql;
      expect(
        bindSqlParams(`SELECT 1 WHERE a = :p AND t = '${X}'`, { [X]: '10:30:00' }, config, { mode: 'sql' }, [
          ['p', '1'],
        ])?.sql
      ).toBe("SELECT 1 WHERE a = :p AND t = '10:30:00'");
    });

    it('should escape a literal ? on SQL Server, which always runs through knex', () => {
      expect(bind('mssql', `SELECT 'why?' AS v FROM t WHERE id = ${X}`, { [X]: 1 })?.sql).toBe(
        "SELECT 'why\\?' AS v FROM t WHERE id = 1"
      );
    });

    it('should leave ? alone on PostgreSQL when no parameter is sent, as the driver gets the SQL unchanged', () => {
      expect(bind('postgresql', `SELECT 'why?' AS v FROM t WHERE meta ? 'k' AND id = ${X}`, { [X]: 1 })?.sql).toBe(
        "SELECT 'why?' AS v FROM t WHERE meta ? 'k' AND id = 1"
      );
    });

    it('should escape a literal ? on PostgreSQL when a parameter is sent, as knex then reads the SQL', () => {
      expect(bind('postgresql', `SELECT 'why?' WHERE tags = ${X}`, { [X]: ['a'] })?.sql).toBe(
        "SELECT 'why\\?' WHERE tags = :tj_param_0"
      );
    });
  });

  describe('long queries', () => {
    const long = 'k'.repeat(2000);

    it('should parse a query with 100k brackets quickly', () => {
      const rows = Array(100_000).fill('(1)').join(',');
      const start = performance.now();
      bind('postgresql', `INSERT INTO t VALUES ${X},${rows}`, { [X]: '(1)' });
      expect(performance.now() - start).toBeLessThan(3000);
    });

    it.each([
      ['a list in IN', `SELECT ${long} WHERE a IN ('${X}')`, `SELECT ${long} WHERE a IN ('a','b')`],
      ['one value after a name ending in IN', `SELECT ${long}IN ('${X}')`, `SELECT ${long}IN ('a'',''b')`],
    ])('should still write %s after a long text', (_name, sql, expected) => {
      expect(bind('postgresql', sql, { [X]: "a','b" })?.sql).toBe(expected);
    });

    it('should not take the cut end of a long text for its start', () => {
      const gap = ' '.repeat(254);
      expect(bind('postgresql', `SELECT ${long}IN${gap}('${X}')`, { [X]: "a','b" })?.sql).toBe(
        `SELECT ${long}IN${gap}('a'',''b')`
      );
    });
  });

  describe('numberLiteral', () => {
    it.each([
      [7, '7'],
      [' 1 , 2 ', '1, 2'],
      [[-1, 2], '(-1), 2'],
      [NaN, undefined],
      ['1e5', undefined],
      [[], undefined],
    ])('should turn %p into %p', (value, expected) => {
      expect(numberLiteral(value)).toBe(expected);
    });
  });
});
