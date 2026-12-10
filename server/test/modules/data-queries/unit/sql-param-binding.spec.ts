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

    it.each([['1 OR 1=1'], ['1; DROP TABLE t'], ['1,2) OR (1=1'], ['--1'], [[1, 'a']]])(
      'should bind %p instead of writing it into the SQL',
      (value) => {
        expect(bind('postgresql', 'WHERE id IN ({{x}})', { '{{x}}': value })).toEqual({
          sql: 'WHERE id IN (:tj_param_0)',
          params: [['tj_param_0', value]],
        });
      }
    );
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
