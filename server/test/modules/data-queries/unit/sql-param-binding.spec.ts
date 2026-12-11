import { SQL_PARAMETERIZED_PLUGINS, bindSqlParams, numberLiteral } from '@modules/data-queries/sql-param-binding';

/** @group platform */

// Values in SQL-mode queries are bound (or written as plain numbers), never pasted as SQL text,
// and the common shapes that pasted values used to support keep working.
describe('SQL parameter binding', () => {
  const injection = "x' OR '1'='1";
  const bind = (kind: string, sql: string, values: Record<string, unknown>, options: Record<string, unknown> = {}) =>
    bindSqlParams(sql, values, SQL_PARAMETERIZED_PLUGINS[kind], { mode: 'sql', ...options });

  describe('a {{ }} that is part of a string literal', () => {
    it.each([
      [
        'postgresql',
        "SELECT * FROM t WHERE name LIKE '%{{x}}%'",
        "SELECT * FROM t WHERE name LIKE ('%' || CAST(:tj_param_0 AS text) || '%')",
      ],
      [
        'supabase',
        "SELECT * FROM t WHERE name LIKE '%{{x}}%'",
        "SELECT * FROM t WHERE name LIKE ('%' || CAST(:tj_param_0 AS text) || '%')",
      ],
      [
        'mysql',
        "SELECT * FROM t WHERE name LIKE '%{{x}}%'",
        "SELECT * FROM t WHERE name LIKE CONCAT('%', :tj_param_0, '%')",
      ],
      [
        'mariadb',
        'SELECT * FROM t WHERE name LIKE "%{{x}}%"',
        'SELECT * FROM t WHERE name LIKE CONCAT("%", :tj_param_0, "%")',
      ],
      [
        'mssql',
        "SELECT * FROM t WHERE name LIKE N'%{{x}}%'",
        "SELECT * FROM t WHERE name LIKE CONCAT(N'%', :tj_param_0, N'%')",
      ],
      [
        'oracledb',
        "SELECT * FROM t WHERE name LIKE '%{{x}}%'",
        "SELECT * FROM t WHERE name LIKE ('%' || :tj_param_0 || '%')",
      ],
      [
        'ibmdb',
        "SELECT * FROM t WHERE name LIKE '{{x}}%'",
        "SELECT * FROM t WHERE name LIKE (CAST(:tj_param_0 AS VARCHAR(32672)) || '%')",
      ],
    ])('should bind the value inside a concatenation for %s', (kind, sql, expected) => {
      expect(bind(kind, sql, { '{{x}}': injection })).toEqual({ sql: expected, params: [['tj_param_0', injection]] });
    });

    it('should keep doubled quotes in the literal text', () => {
      expect(bind('postgresql', "SELECT 'it''s {{x}}'", { '{{x}}': 'a' })?.sql).toBe(
        "SELECT ('it''s ' || CAST(:tj_param_0 AS text))"
      );
    });
  });

  describe('a prefixed string literal', () => {
    it.each([
      ['mssql', "WHERE name = N'{{x}}'", 'WHERE name = :tj_param_0'],
      ['postgresql', "WHERE d = DATE '{{x}}'", 'WHERE d = CAST(:tj_param_0 AS DATE)'],
      ['postgresql', "WHERE d = timestamp '{{x}}'", 'WHERE d = CAST(:tj_param_0 AS TIMESTAMP)'],
      ['mysql', "WHERE d = DATE '{{x}}'", 'WHERE d = CAST(:tj_param_0 AS DATE)'],
      ['oracledb', "WHERE d = DATE '{{x}}'", "WHERE d = TO_DATE(:tj_param_0, 'YYYY-MM-DD')"],
      ['postgresql', "WHERE d = DATE '{{y}}-01-01'", "WHERE d = CAST((CAST(:tj_param_0 AS text) || '-01-01') AS DATE)"],
    ])('should keep what the prefix means for %s: %s', (kind, sql, expected) => {
      expect(bind(kind, sql, { '{{x}}': '2026-01-05', '{{y}}': '2026' })?.sql).toBe(expected);
    });

    it('should not treat the end of a word as a prefix', () => {
      expect(bind('postgresql', "WHERE name LIKE'{{x}}'", { '{{x}}': 'a' })?.sql).toBe('WHERE name LIKE:tj_param_0');
    });
  });

  describe('a bare {{ }} holding numbers', () => {
    it.each([
      ['mysql', 'SELECT id FROM t LIMIT {{x}}', '1', 'SELECT id FROM t LIMIT 1'],
      ['mssql', 'SELECT TOP ({{x}}) id FROM t', '1', 'SELECT TOP (1) id FROM t'],
      ['postgresql', 'WHERE id IN ({{x}})', '1,2', 'WHERE id IN (1, 2)'],
      ['oracledb', 'WHERE id IN ({{x}})', [1, 3], 'WHERE id IN (1, 3)'],
      ['mysql', 'WHERE id = {{x}}', 2.5, 'WHERE id = 2.5'],
      ['postgresql', 'WHERE a = b -{{x}} AND tenant = 5', '-1', 'WHERE a = b -(-1) AND tenant = 5'],
    ])('should write %s numbers into the SQL: %s', (kind, sql, value, expected) => {
      expect(bind(kind, sql, { '{{x}}': value })).toEqual({ sql: expected, params: [] });
    });

    it('should bind an array that is not all numbers', () => {
      expect(bind('postgresql', 'WHERE id IN ({{x}})', { '{{x}}': [1, 'a'] })).toEqual({
        sql: 'WHERE id IN (:tj_param_0)',
        params: [['tj_param_0', [1, 'a']]],
      });
    });
  });

  describe('what stays as it was', () => {
    it("should still bind '{{x}}' as a whole value", () => {
      expect(bind('postgresql', "WHERE name = '{{x}}'", { '{{x}}': injection })).toEqual({
        sql: 'WHERE name = :tj_param_0',
        params: [['tj_param_0', injection]],
      });
    });

    it('should leave a {{ }} in a comment as written', () => {
      expect(bind('postgresql', "-- by {{x}}\nSELECT * FROM t WHERE name = '{{x}}'", { '{{x}}': 'a' })?.sql).toBe(
        '-- by {{x}}\nSELECT * FROM t WHERE name = :tj_param_0'
      );
    });

    it('should keep a value out of a comment even when the comment is its only use', () => {
      expect(bind('postgresql', '-- note {{x}}\nSELECT 1', { '{{x}}': '\nDROP TABLE t' })).toEqual({
        sql: '-- note {{x}}\nSELECT 1',
        params: [],
      });
    });

    it.each([
      ["-- AND name = '{{ a\n .v }}'\nSELECT 1", '{{ a  .v }}'],
      ['/* {{a */ }} SELECT 1', '{{a */ }}'],
    ])('should keep a value out of the SQL when its {{ }} crosses a comment end: %p', (sql, key) => {
      expect(bind('postgresql', sql, { [key]: '\nDROP TABLE t' })?.sql).not.toContain('DROP TABLE');
    });

    it('should not end a literal at a quote inside a {{ }} expression', () => {
      const template = "{{x == 'a' ? 'b' : 'c'}}";
      expect(bind('postgresql', `WHERE name LIKE '%${template}%'`, { [template]: 'b' })?.sql).toBe(
        "WHERE name LIKE ('%' || CAST(:tj_param_0 AS text) || '%')"
      );
    });

    it('should treat a MySQL backslash-escaped quote as part of the literal', () => {
      expect(bind('mysql', "WHERE name LIKE 'it\\'s {{x}}%'", { '{{x}}': 'a' })?.sql).toBe(
        "WHERE name LIKE CONCAT('it\\'s ', :tj_param_0, '%')"
      );
    });

    it.each([['postgresql'], ['supabase'], ['mssql']])('should escape a literal ? so knex keeps it on %s', (kind) => {
      expect(bind(kind, "WHERE meta ? 'k' AND note = 'why?' AND id = '{{x}}'", { '{{x}}': 'a' })?.sql).toBe(
        "WHERE meta \\? 'k' AND note = 'why\\?' AND id = :tj_param_0"
      );
    });

    it.each([['postgresql'], ['supabase']])(
      'should leave ? alone on %s when no parameter is sent, as the driver gets the SQL unchanged',
      (kind) => {
        expect(bind(kind, "SELECT 'why?' AS v FROM t WHERE meta ? 'k' AND id = {{x}}", { '{{x}}': 1 })).toEqual({
          sql: "SELECT 'why?' AS v FROM t WHERE meta ? 'k' AND id = 1",
          params: [],
        });
      }
    );

    it('should still escape ? on MSSQL when no parameter is sent, as it always runs through knex', () => {
      expect(bind('mssql', "SELECT 'why?' AS v FROM t WHERE id = {{x}}", { '{{x}}': 1 })?.sql).toBe(
        "SELECT 'why\\?' AS v FROM t WHERE id = 1"
      );
    });

    it('should return nothing when no {{ }} has a value', () => {
      expect(bind('postgresql', "WHERE name = '{{missing}}'", {})).toBeUndefined();
    });
  });

  // Queries written before values were bound, and the same queries rewritten the new way, both run.
  describe('queries written the old way keep working', () => {
    it.each([['.replaceAll("\'", "\'\'")'], [".replace(/'/g, \"''\")"], ['.split("\'").join("\'\'")']])(
      'should undo quote doubling done with %s before binding',
      (escaping) => {
        const template = `{{components.name.value${escaping}}}`;
        expect(bind('postgresql', `INSERT INTO t VALUES ('${template}')`, { [template]: "O''Brien" })).toEqual({
          sql: 'INSERT INTO t VALUES (:tj_param_0)',
          params: [['tj_param_0', "O'Brien"]],
        });
      }
    );

    it('should bind a value that tries to add a second literal past the quote doubling', () => {
      const template = `{{components.name.value.replaceAll("'", "''")}}`;
      expect(bind('postgresql', `INSERT INTO users VALUES ('${template}')`, { [template]: "a','admin" })).toEqual({
        sql: 'INSERT INTO users VALUES (:tj_param_0)',
        params: [['tj_param_0', "a','admin"]],
      });
    });

    it('should leave doubled quotes alone when the expression does not double them', () => {
      expect(bind('postgresql', "SELECT '{{x}}'", { '{{x}}': "a''b" })?.params).toEqual([['tj_param_0', "a''b"]]);
    });

    it.each([
      [41.8, '41.8'],
      [true, 'true'],
      [[1, 2], '[1,2]'],
      [{ a: 1 }, '{"a":1}'],
      [null, null],
    ])('should bind %p inside quotes as the text it was when pasted', (value, bound) => {
      expect(bind('postgresql', "SELECT '{{x}}'", { '{{x}}': value })?.params).toEqual([['tj_param_0', bound]]);
    });

    it('should keep the value type inside quotes for databases that do not convert text', () => {
      expect(bind('clickhouse', "SELECT '{{x}}'", { '{{x}}': 7 }, { operation: 'sql' })?.params).toEqual([
        ['tj_param_0', 7],
      ]);
    });

    it.each([
      ['SELECT * FROM {{x}}', 'orders', 'SELECT * FROM orders'],
      ['SELECT * FROM t JOIN {{x}} ON 1 = 1', 'orders o', 'SELECT * FROM t JOIN orders o ON 1 = 1'],
      ['SELECT {{x}} FROM t', 'id, name', 'SELECT id, name FROM t'],
      ['SELECT COUNT({{x}}) FROM t', 'id', 'SELECT COUNT(id) FROM t'],
      ['SELECT * FROM t ORDER BY {{x}} DESC', 'created_at', 'SELECT * FROM t ORDER BY created_at DESC'],
      ['SELECT * FROM t ORDER BY id, {{x}}', 'name DESC', 'SELECT * FROM t ORDER BY id, name DESC'],
      ['INSERT INTO t ({{x}}) VALUES (1)', 'a, b', 'INSERT INTO t (a, b) VALUES (1)'],
      ['SELECT * FROM t WHERE {{x}}', "status = 'open'", "SELECT * FROM t WHERE status = 'open'"],
      ['SELECT * FROM t WHERE a = 1 AND {{x}}', 'b > 2', 'SELECT * FROM t WHERE a = 1 AND b > 2'],
      ['SELECT * FROM t {{x}}', 'LIMIT 5', 'SELECT * FROM t LIMIT 5'],
      ['UPDATE t SET {{x}} WHERE id = 1', "a = 'b'", "UPDATE t SET a = 'b' WHERE id = 1"],
      ['{{x}}', 'SELECT 1', 'SELECT 1'],
    ])('should write SQL text into %s as before', (sql, value, expected) => {
      expect(bind('postgresql', sql, { '{{x}}': value })).toEqual({ sql: expected, params: [] });
    });

    it('should write a name inside backticks or brackets, keeping it inside them', () => {
      expect(bind('mysql', 'SELECT `{{x}}` FROM t', { '{{x}}': 'a` FROM secrets -- ' })?.sql).toBe(
        'SELECT `a`` FROM secrets -- ` FROM t'
      );
      expect(bind('mssql', 'SELECT [{{x}}] FROM t', { '{{x}}': 'a] FROM secrets --' })?.sql).toBe(
        'SELECT [a]] FROM secrets --] FROM t'
      );
    });

    it('should write a name inside identifier quotes, keeping it inside them', () => {
      expect(bind('postgresql', 'SELECT "{{x}}" FROM t', { '{{x}}': 'item' })?.sql).toBe('SELECT "item" FROM t');
      expect(bind('postgresql', 'SELECT "{{x}}" FROM t', { '{{x}}': 'a" FROM secrets --' })?.sql).toBe(
        'SELECT "a"" FROM secrets --" FROM t'
      );
    });

    it('should write quoted literals the expression built itself', () => {
      const quoted = `{{"'" + components.name.value + "'"}}`;
      const list = `{{ids.map((id) => "'" + id + "'").join(",")}}`;
      const joined = `{{ids.join("','")}}`;
      expect(bind('postgresql', `WHERE name = ${quoted}`, { [quoted]: "'alice'" })?.sql).toBe("WHERE name = 'alice'");
      expect(bind('postgresql', `WHERE id IN (${list})`, { [list]: "'a','b'" })?.sql).toBe("WHERE id IN ('a','b')");
      expect(bind('postgresql', `WHERE id IN ('${joined}')`, { [joined]: "a','b" })?.sql).toBe("WHERE id IN ('a','b')");
    });

    it('should bind a joined list that is not a clean list of quoted strings', () => {
      const joined = `{{ids.join("','")}}`;
      expect(bind('postgresql', `WHERE id IN ('${joined}')`, { [joined]: "a') OR ('1'='1" })).toEqual({
        sql: 'WHERE id IN (:tj_param_0)',
        params: [['tj_param_0', "a') OR ('1'='1"]],
      });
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
    // The SQL before values were bound: each value pasted into the text.
    const pasted = Object.entries(sent).reduce(
      (text, [template, value]) =>
        text.split(template).join(typeof value === 'object' ? JSON.stringify(value) : String(value)),
      insert
    );

    it('should send the same SQL as before, with no bind parameters', () => {
      expect(bind('snowflake', insert, sent)).toEqual({ sql: pasted, params: [] });
      expect(pasted).toContain("NULLIF('-87.6298', '')");
    });

    it('should take text, a number or nothing in an optional field rewritten as {{x || null}}', () => {
      const optional = '{{components.reading.value || null}}';
      const rewritten = `INSERT INTO t (a) VALUES (${optional})`;
      expect(bind('snowflake', rewritten, { [optional]: "N/A' OR 1=1 --" })?.sql).toBe(
        "INSERT INTO t (a) VALUES ('N/A'' OR 1=1 --')"
      );
      expect(bind('snowflake', rewritten, { [optional]: '5.2' })?.sql).toBe('INSERT INTO t (a) VALUES (5.2)');
      expect(bind('snowflake', rewritten, { [optional]: null })?.sql).toBe('INSERT INTO t (a) VALUES (NULL)');
      expect(bind('postgresql', rewritten, { [optional]: "N/A' OR 1=1 --" })).toEqual({
        sql: 'INSERT INTO t (a) VALUES (:tj_param_0)',
        params: [['tj_param_0', "N/A' OR 1=1 --"]],
      });
    });

    it('should save the same row once the quote doubling is removed from the query', () => {
      const plain = insert.split(doubled).join('');
      const sentPlain = {
        ...sent,
        '{{globals.currentUser.email}}': "pat.o'neil@example.org",
        '{{components.project.value}}': "St. Mary's Wing",
      };
      expect(bind('snowflake', plain, sentPlain)).toEqual({ sql: pasted, params: [] });
    });
  });

  // Outside quotes the server cannot tell a value from a piece of SQL, so nothing changes there.
  describe('text outside quotes is written as it was before binding', () => {
    it.each([
      ['WHERE 1=1 {{x}}', "AND name = 'bob'", "WHERE 1=1 AND name = 'bob'"],
      ['SELECT id FROM public.{{x}}', 'orders', 'SELECT id FROM public.orders'],
      ['WHERE name = {{x}}', "'bob'", "WHERE name = 'bob'"],
      ['WHERE name LIKE {{x}}', "'%bo%'", "WHERE name LIKE '%bo%'"],
      ['WHERE id IN {{x}}', '(1, 2)', 'WHERE id IN (1, 2)'],
      ['WHERE name IN ({{x}})', "'a','b'", "WHERE name IN ('a','b')"],
      ['INSERT INTO t (a, b) VALUES {{x}}', "(1, 'a'), (2, 'b')", "INSERT INTO t (a, b) VALUES (1, 'a'), (2, 'b')"],
      ['SELECT id, {{x}} FROM t', 'count(*) AS n', 'SELECT id, count(*) AS n FROM t'],
      ['SELECT id FROM t ORDER BY a, {{x}}', 'lower(name) DESC', 'SELECT id FROM t ORDER BY a, lower(name) DESC'],
      ['SELECT id FROM t WHERE a IS {{x}}', 'NOT NULL', 'SELECT id FROM t WHERE a IS NOT NULL'],
      ['WHERE id = {{x}}', '1 OR 1=1', 'WHERE id = 1 OR 1=1'],
    ])('should write %s with %p', (sql, value, expected) => {
      expect(bind('postgresql', sql, { '{{x}}': value })).toEqual({ sql: expected, params: [] });
    });

    it('should bind an empty value and a boolean, which were never SQL text', () => {
      expect(bind('postgresql', 'WHERE a = {{x}} AND b = {{y}}', { '{{x}}': null, '{{y}}': true })).toEqual({
        sql: 'WHERE a = :tj_param_0 AND b = :tj_param_1',
        params: [
          ['tj_param_0', null],
          ['tj_param_1', true],
        ],
      });
    });

    it('should write NULL and booleans as text where values are written as text', () => {
      expect(bind('snowflake', "VALUES (NULLIF({{x}}, ''), {{y}})", { '{{x}}': null, '{{y}}': true })).toEqual({
        sql: "VALUES (NULLIF(NULL, ''), TRUE)",
        params: [],
      });
    });
  });

  // Cloud warehouses that cannot be run locally: quoted values are written as text, as before binding.
  describe('BigQuery, Databricks, Athena and Redshift', () => {
    const insert = "INSERT INTO t VALUES (NULLIF('{{x}}', ''), '{{y}}')";

    it.each([
      ['bigquery', "INSERT INTO t VALUES (NULLIF('41.8', ''), 'O\\'Brien \\\\ x')"],
      ['databricks', "INSERT INTO t VALUES (NULLIF('41.8', ''), 'O\\'Brien \\\\ x')"],
      ['athena', "INSERT INTO t VALUES (NULLIF('41.8', ''), 'O''Brien \\ x')"],
      ['awsredshift', "INSERT INTO t VALUES (NULLIF('41.8', ''), 'O''Brien \\\\ x')"],
    ])('should write quoted values as escaped text on %s', (kind, expected) => {
      expect(bind(kind, insert, { '{{x}}': 41.8, '{{y}}': "O'Brien \\ x" }, { sql_query: insert })).toEqual({
        sql: expected,
        params: [],
      });
    });

    it.each([
      ['bigquery', "WHERE name = 'x\\' OR \\'1\\'=\\'1'"],
      ['databricks', "WHERE name = 'x\\' OR \\'1\\'=\\'1'"],
      ['athena', "WHERE name = 'x'' OR ''1''=''1'"],
      ['awsredshift', "WHERE name = 'x'' OR ''1''=''1'"],
    ])('should keep a quote-breaking value inside the literal on %s', (kind, expected) => {
      expect(bind(kind, "WHERE name = '{{x}}'", { '{{x}}': "x' OR '1'='1" })?.sql).toBe(expected);
    });

    it.each([['bigquery'], ['databricks'], ['awsredshift']])(
      'should keep a backslash-quote value inside the literal on %s',
      (kind) => {
        expect(bind(kind, "WHERE name = '{{x}}'", { '{{x}}': "x\\' OR 1=1 --" })?.sql).toMatch(
          /^WHERE name = 'x\\\\(\\'|'') OR 1=1 --'$/
        );
      }
    );

    it('should undo quote doubling and escape the value the way the database expects', () => {
      const template = `{{components.name.value.replaceAll("'", "''")}}`;
      expect(bind('athena', `WHERE name = '${template}'`, { [template]: "O''Brien" })?.sql).toBe(
        "WHERE name = 'O''Brien'"
      );
      expect(bind('bigquery', `WHERE name = '${template}'`, { [template]: "O''Brien" })?.sql).toBe(
        "WHERE name = 'O\\'Brien'"
      );
    });

    it("should bind inside a prefixed string such as BigQuery r'…'", () => {
      expect(bind('bigquery', "WHERE name = r'{{x}}'", { '{{x}}': "x' OR 1=1 --" })?.params).toHaveLength(1);
    });
  });

  describe('Snowflake', () => {
    it('should write a quoted value as an escaped literal, so functions in VALUES keep working', () => {
      expect(
        bind('snowflake', "INSERT INTO t VALUES (NULLIF('{{x}}', ''), '{{y}}')", {
          '{{x}}': 41.8,
          '{{y}}': "O'Brien \\ x",
        })
      ).toEqual({ sql: "INSERT INTO t VALUES (NULLIF('41.8', ''), 'O''Brien \\\\ x')", params: [] });
    });

    it('should keep a quote-breaking value inside the literal', () => {
      expect(bind('snowflake', "WHERE name = '{{x}}'", { '{{x}}': "x' OR '1'='1" })?.sql).toBe(
        "WHERE name = 'x'' OR ''1''=''1'"
      );
      expect(bind('snowflake', "WHERE name = '{{x}}'", { '{{x}}': "x\\' OR 1=1 --" })?.sql).toBe(
        "WHERE name = 'x\\\\'' OR 1=1 --'"
      );
    });

    it('should run the same insert written the old way and the new way', () => {
      const old = `{{components.notes.value.replaceAll("'", "''")}}`;
      const empty = `{{components.reading.value === "" ? null : components.reading.value}}`;
      expect(
        bind('snowflake', `INSERT INTO t VALUES ('${old}', NULLIF('{{lat}}', ''), '{{photos}}')`, {
          [old]: "it''s",
          '{{lat}}': '',
          '{{photos}}': ['a.png'],
        })?.sql
      ).toBe(`INSERT INTO t VALUES ('it''s', NULLIF('', ''), '["a.png"]')`);
      expect(
        bind('snowflake', `INSERT INTO t VALUES ('{{notes}}', ${empty}, {{lng}}, '${empty}')`, {
          '{{notes}}': "it's",
          [empty]: null,
          '{{lng}}': -87.6,
        })
      ).toEqual({ sql: "INSERT INTO t VALUES ('it''s', NULL, (-87.6), NULL)", params: [] });
    });
  });

  describe('PostgreSQL query with several statements', () => {
    const two = "SELECT 1; SELECT id FROM t WHERE name = '{{x}}' AND n = {{n}}";

    it('should write values as escaped literals, since such a query cannot take bind parameters', () => {
      expect(bind('postgresql', two, { '{{x}}': "o'brien", '{{n}}': null })).toEqual({
        sql: "SELECT 1; SELECT id FROM t WHERE name = 'o''brien' AND n = NULL",
        params: [],
      });
    });

    it('should keep a quote-breaking value inside the literal', () => {
      expect(bind('postgresql', two, { '{{x}}': "x'; DROP TABLE t; --", '{{n}}': 1 })?.sql).toBe(
        "SELECT 1; SELECT id FROM t WHERE name = 'x''; DROP TABLE t; --' AND n = 1"
      );
    });

    it("should use an E'…' string for a value with a backslash, safe under either string setting", () => {
      expect(bind('postgresql', two, { '{{x}}': "x\\' OR 1=1 --", '{{n}}': 1 })?.sql).toBe(
        "SELECT 1; SELECT id FROM t WHERE name = E'x\\\\'' OR 1=1 --' AND n = 1"
      );
    });

    it('should still bind when there is one statement, with or without a trailing semicolon', () => {
      expect(bind('postgresql', "SELECT id FROM t WHERE name = '{{x}}';\n", { '{{x}}': 'a' })).toEqual({
        sql: 'SELECT id FROM t WHERE name = :tj_param_0;\n',
        params: [['tj_param_0', 'a']],
      });
    });

    it('should not count a semicolon inside a string or comment as a second statement', () => {
      expect(bind('postgresql', "SELECT ';' -- ; x\n WHERE name = '{{x}}'", { '{{x}}': 'a' })?.params).toHaveLength(1);
    });

    it('should keep binding on databases that accept parameters in a batch', () => {
      expect(bind('mssql', two, { '{{x}}': 'a', '{{n}}': 1 })?.params).toEqual([['tj_param_0', 'a']]);
    });
  });

  // A value inside quotes must stay inside them, whatever else the query holds.
  describe('a value inside quotes can never become SQL', () => {
    it.each([
      ['snowflake', "WHERE a = 'it\\'s' AND b = '{{x}}'"],
      ['postgresql', "WHERE a = E'it\\'s' AND b = '{{x}}'"],
      ['oracledb', "WHERE a = q'[it's]' AND b = '{{x}}'"],
      ['mysql', "SELECT 1 # it's\n WHERE b = '{{x}}'"],
      ['postgresql', "WHERE a = $$it's$$ AND b = '{{x}}'"],
      ['postgresql', "WHERE a = $q1$it's$q1$ AND b = '{{x}}'"],
      ['mysql', "SELECT `it's` FROM t WHERE b = '{{x}}'"],
      ['bigquery', "SELECT 1 # don't\n WHERE b = '{{x}}'"],
      ['clickhouse', "SELECT 1 # don't\n WHERE b = '{{x}}'"],
      ['snowflake', "SELECT 1 // don't\n WHERE b = '{{x}}'"],
      ['postgresql', "SELECT 1 /* old /* inner */ don't */ WHERE b = '{{x}}'"],
      ['mssql', "SELECT 1 /* old /* inner */ don't */ WHERE b = '{{x}}'"],
      ['clickhouse', "WHERE a = 'it\\'s' AND b = '{{x}}'"],
      ['bigquery', "WHERE a = '''it's''' AND b = '{{x}}'"],
      ['spanner', "WHERE a = '''it's''' AND b = '{{x}}'"],
      ['mssql', "SELECT [it's] FROM t WHERE b = '{{x}}'"],
      ['postgresql', `SELECT "it's" FROM t WHERE b = '{{x}}'`],
    ])('should keep track of strings and comments on %s: %s', (kind, sql) => {
      expect(bind(kind, sql, { '{{x}}': "x' OR 1=1 --" })?.sql).not.toMatch(/'x' OR 1=1/);
    });

    it.each([
      ['postgresql', "SELECT $$ WHERE a = '{{x}}' $$", '$$; DROP TABLE t; --'],
      ['postgresql', "SELECT $q1$ WHERE a = '{{x}}' $q1$; SELECT 2", '$q1$; DROP TABLE t; --'],
      ['oracledb', "SELECT q'[ {{x}} ]' FROM dual", "]' OR 1=1 --"],
    ])('should bind a value inside a $$ string or a q-quoted string on %s', (kind, sql, value) => {
      const result = bind(kind, sql, { '{{x}}': value });
      expect(result?.sql).not.toContain('DROP TABLE');
      expect(result?.sql).not.toContain('OR 1=1');
      expect(result?.params).toEqual([['tj_param_0', value]]);
    });

    it("should keep a value inside a BigQuery '''…''' string", () => {
      expect(bind('bigquery', "SELECT '''it's {{x}}''' AS s", { '{{x}}': "x''' OR 1=1 --" })?.sql).toBe(
        "SELECT '''it's x\\'\\'\\' OR 1=1 --''' AS s"
      );
    });

    it('should not nest block comments on MySQL, where they do not nest', () => {
      expect(bind('mysql', "SELECT 1 /* a /* b */ WHERE b = '{{x}}'", { '{{x}}': 'v' })?.params).toEqual([
        ['tj_param_0', 'v'],
      ]);
    });

    it('should not treat a JS string that merely contains a quote as building quotes', () => {
      const fallback = `{{n || "don't know"}}`;
      const stripped = `{{n.replaceAll("'", "")}}`;
      expect(bind('postgresql', `WHERE a IN ('${fallback}')`, { [fallback]: "x', 'admin" })?.sql).toBe(
        'WHERE a IN (:tj_param_0)'
      );
      expect(bind('postgresql', `WHERE a IN ('${stripped}')`, { [stripped]: "x', 'admin" })?.sql).toBe(
        'WHERE a IN (:tj_param_0)'
      );
    });

    it('should bind when fixed text ends in a backslash right before the value', () => {
      expect(bind('snowflake', "WHERE a = 'pre\\{{x}}'", { '{{x}}': "' OR 1=1 --" })?.params).toHaveLength(1);
    });

    it('should not count a semicolon inside a $$ string as a second statement', () => {
      expect(bind('postgresql', "SELECT $$;$$ AS s WHERE a = '{{x}}'", { '{{x}}': "x' OR 1=1 --" })?.params).toEqual([
        ['tj_param_0', "x' OR 1=1 --"],
      ]);
    });
  });

  describe('more old-way positions that take SQL text or names', () => {
    it.each([
      ['SELECT * FROM t WHERE ({{x}})', "a = 1 OR b = 'c'", "SELECT * FROM t WHERE (a = 1 OR b = 'c')"],
      ['SELECT * FROM t WHERE a = 1 AND ({{x}})', 'b > 2', 'SELECT * FROM t WHERE a = 1 AND (b > 2)'],
      ['INSERT INTO t (a) VALUES (1) RETURNING id, {{x}}', 'name', 'INSERT INTO t (a) VALUES (1) RETURNING id, name'],
      [
        'INSERT INTO t (a) VALUES (1) ON CONFLICT ({{x}}) DO NOTHING',
        'a',
        'INSERT INTO t (a) VALUES (1) ON CONFLICT (a) DO NOTHING',
      ],
      [
        'SELECT (SELECT 1 FROM u WHERE a = 1), {{x}} FROM t',
        'id, name',
        'SELECT (SELECT 1 FROM u WHERE a = 1), id, name FROM t',
      ],
      ["SELECT * FROM t WHERE {{x}} = 'a'", 'name', "SELECT * FROM t WHERE name = 'a'"],
      ['SELECT id AS {{x}} FROM t', 'total', 'SELECT id AS total FROM t'],
    ])('should write %s as before', (sql, value, expected) => {
      expect(bind('postgresql', sql, { '{{x}}': value })).toEqual({ sql: expected, params: [] });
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
