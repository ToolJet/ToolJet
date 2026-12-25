/** @group database */
import { plainToInstance } from 'class-transformer';
import { validateSync } from 'class-validator';
import { TableColumn, TableForeignKey } from 'typeorm';
import { PostgrestForeignKeyDto, PostgrestTableColumnDto, EditColumnTableDto } from '@modules/tooljet-db/dto';
import { assertColumnDefinition, assertForeignKeyDefinition } from '@modules/tooljet-db/helpers/column-definition';

const SCHEMA = 'workspace_0e5a1c52-0000-4000-8000-000000000000';

const check = (name: string, type: string, value?: unknown) => () =>
  assertColumnDefinition(new TableColumn({ name, type, default: value as string }), SCHEMA);

describe('column definition checks', () => {
  it.each([
    ['character varying', `'it''s'`],
    ['character varying', `'a\\b é 漢'`],
    ['character varying', `'back\\'`],
    ['character varying', `''`],
    ['character varying', ''],
    ['character varying', `'line one\nline two; still one value'`],
    ['character varying', `E'it\\'s'`],
    ['character varying', `'x'::character varying`],
    ['jsonb', `'{"a":"it''s \\"quoted\\""}'`],
    ['jsonb', `'[]'::jsonb`],
    ['integer', 5],
    ['integer', '-5'],
    ['integer', `'-5'::integer`],
    ['double precision', '-1.5e-7'],
    ['double precision', '.5'],
    ['boolean', 'false'],
    ['boolean', true],
    ['timestamp with time zone', `'2024-01-01 10:00:00+05:30'`],
    ['timestamp with time zone', 'now()'],
    ['timestamp with time zone', 'CURRENT_TIMESTAMP'],
    ['date', 'CURRENT_DATE'],
    ['character varying', 'gen_random_uuid()'],
    ['integer', `nextval('"${SCHEMA}"."orders_id_seq"'::regclass)`],
    ['integer', `nextval('"${SCHEMA}".orders_id_seq'::regclass)`],
    ['serial', undefined],
    ['integer', null],
    ['character varying(255)', `'x'::character varying(255)`],
    ['numeric(10,2)', '1.00'],
    ['text[]', `'{a,b}'::text[]`],
    ['timestamp(3) without time zone', undefined],
    ['bigint', '(0)'],
    ['timestamp without time zone', `timezone('utc'::text, now())`],
    ['timestamp without time zone', `(now() AT TIME ZONE 'utc'::text)`],
    ['timestamp without time zone', `(CURRENT_TIMESTAMP AT TIME ZONE 'Asia/Kolkata'::text)`],
    ['text[]', 'ARRAY[]::text[]'],
    ['text[]', `ARRAY['a'::text, 'b;"x''y'::text]`],
    ['character varying[]', `ARRAY['a'::character varying, 'b'::character varying]::character varying[]`],
    ['integer[]', `ARRAY[1, '-2'::integer]`],
    ['bigint', '(-5)'],
    ['bigint', '(0)::bigint'],
    ['double precision', '(0)::numeric'],
    ['bigint', `('5'::integer)`],
    ['timestamp with time zone', '(now())'],
  ])('accepts %s with default %j', (type, value) => {
    expect(check('total', type, value)).not.toThrow();
  });

  it.each(['First Name', 'order-id', "o'clock", 'é'.repeat(31)])('accepts the column name %j', (name) => {
    expect(check(name, 'integer')).not.toThrow();
  });

  it.each(['', 'a"b', 'a\0b', 'é'.repeat(32)])('refuses the column name %j', (name) => {
    expect(check(name, 'integer')).toThrow(/Invalid column name/);
  });

  it.each(['', 'USER-DEFINED', 'ARRAY', 'integer)', 'integer default 1'])('refuses the data type %j', (type) => {
    expect(check('total', type)).toThrow('Invalid data type for column "total"');
  });

  it.each([
    `'it's'`,
    `'open`,
    `'a' 'b'`,
    `'a' || 'b'`,
    `'x'::unknown_type`,
    `1 + 1`,
    `upper('a')`,
    '((0))',
    '(0',
    '()',
    `nextval('"workspace_other"."orders_id_seq"'::regclass)`,
    // Only the quoted spelling of the schema is retargeted on replay.
    `nextval('${SCHEMA}."orders_id_seq"'::regclass)`,
    `nextval('${SCHEMA.toUpperCase()}."orders_id_seq"'::regclass)`,
    `nextval('"${SCHEMA.toUpperCase()}"."orders_id_seq"'::regclass)`,
    `(nextval('${SCHEMA}."orders_id_seq"'::regclass))`,
    `nextval (  '"${SCHEMA}"."s"')`,
    `nextval(E'"${SCHEMA}"."s"')`,
    `nextval(U&'"${SCHEMA}"."s"')`,
    `nextval('"${SCHEMA}""x"."s"')`,
    `nextval('"${SCHEMA}"."s"'::text)::regclass`,
    `'${SCHEMA}."s"'::regclass`,
    `currval('"${SCHEMA}"."s"')`,
    `setval('"${SCHEMA}"."s"', 1)`,
    'nextval(',
    { a: 1 },
    NaN,
  ])('refuses the default %j', (value) => {
    expect(check('total', 'character varying', value)).toThrow('Invalid default value for column "total"');
  });

  it.each([
    `timezone('utc'::text, pg_sleep(1))`,
    `timezone(now(), now())`,
    `timezone('utc'::text, now()) + 1`,
    `(now() AT TIME ZONE 'utc'::text), b integer DEFAULT (1)`,
    `(now() AT TIME ZONE (SELECT 'utc'))`,
    `ARRAY[(SELECT 1)]`,
    `ARRAY[pg_sleep(1)]`,
    `ARRAY[1, ]`,
    `ARRAY['a'::text] || 'b'`,
    `ARRAY['a'::regclass]`,
    `ARRAY[nextval('"${SCHEMA}"."orders_id_seq"'::regclass)]`,
  ])('refuses the default %s', (value) => {
    expect(check('a', 'text', value)).toThrow('Invalid default value');
  });

  it('checks a long list default in linear time', () => {
    const start = Date.now();
    expect(check('a', 'text[]', `ARRAY[${`'a'::text, `.repeat(50_000)}`)).toThrow('Invalid default value');
    expect(Date.now() - start).toBeLessThan(1000);
  });

  it('refuses a default over 1,000,000 characters', () => {
    expect(check('total', 'character varying', `'${'a'.repeat(999_998)}'`)).not.toThrow();
    expect(check('total', 'character varying', `'${'a'.repeat(999_999)}'`)).toThrow('Invalid default value');
  });

  const foreignKey = (overrides: Record<string, unknown>) => () =>
    assertForeignKeyDefinition(
      new TableForeignKey({
        columnNames: ['a'],
        referencedTableName: 'parent',
        referencedColumnNames: ['id'],
        ...overrides,
      })
    );

  it.each(['RESTRICT', 'NO ACTION', 'CASCADE', 'SET NULL', 'SET DEFAULT'])('accepts the action %s', (action) => {
    expect(foreignKey({ onDelete: action, onUpdate: action })).not.toThrow();
  });

  it('refuses a foreign key column name with a quote', () => {
    expect(foreignKey({ columnNames: ['a"b'] })).toThrow(/Invalid column name/);
  });

  it('refuses a referenced column name with a quote', () => {
    expect(foreignKey({ referencedColumnNames: ['a"b'] })).toThrow(/Invalid column name/);
  });

  it.each(['onDelete', 'onUpdate'])('refuses an unknown %s action', (key) => {
    expect(foreignKey({ [key]: 'DESTROY' })).toThrow(/Invalid foreign key action/);
  });
});

describe('column definition DTOs', () => {
  const foreignKeyErrors = (key: string, name: unknown) =>
    validateSync(
      plainToInstance(PostgrestForeignKeyDto, {
        column_names: ['a'],
        referenced_table_name: 'parent',
        referenced_column_names: ['id'],
        [key]: [name],
      })
    ).map((error) => error.property);

  describe.each(['column_names', 'referenced_column_names'])('%s', (key) => {
    it.each(['a"b', '', 'a\0b', 'a'.repeat(64), 5])('refuses %j', (name) => {
      expect(foreignKeyErrors(key, name)).toEqual([key]);
    });

    it.each(['First Name', 'order-id', 'a'.repeat(63)])('accepts %j', (name) => {
      expect(foreignKeyErrors(key, name)).toEqual([]);
    });
  });

  it.each([PostgrestTableColumnDto, EditColumnTableDto])(
    '%p uses the cleaned data type',
    (Dto: typeof PostgrestTableColumnDto) => {
      const column = plainToInstance(Dto, {
        column_name: 'doc',
        data_type: 'jso&#110;b',
        column_default: `{"a":"it's"}`,
      });
      expect(column.data_type).toBe('jsonb');
      expect(column.column_default).toBe(` E'"{\\\\"a\\\\":\\\\"it''s\\\\"}"'`);
    }
  );
});
