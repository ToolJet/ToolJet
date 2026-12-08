/**
 * columnDefaultToSql - the one place a ToolJet Database column default becomes SQL.
 *
 * TypeORM renders TableColumn.default verbatim into `DEFAULT <expr>` in CREATE/ALTER TABLE DDL, so every
 * default leaves here as a single, fully escaped literal (or one of a few known expressions).
 *
 * Inputs arrive in the shapes the callers produce today: raw strings from the dashboard DTO,
 * pre-quoted timestamp/jsonb strings from the DTO transforms, and unquoted values from an export
 * (view_table strips casts and quotes). All of them must keep producing the same DDL.
 *
 * @group database
 */
import { BadRequestException } from '@nestjs/common';
import { columnDefaultToSql } from 'src/modules/tooljet-db/helpers/column-default-sql';
import { TooljetDbTableOperationsService } from 'src/modules/tooljet-db/services/tooljet-db-table-operations.service';

const QUOTED_TEXT = "O'Brien's (default)";
const QUOTED_SQL = "'O''Brien''s (default)'";

describe('columnDefaultToSql', () => {
  describe('absent defaults', () => {
    it.each([undefined, null, ''])('returns undefined for %p', (value) => {
      expect(columnDefaultToSql('character varying', value)).toBeUndefined();
    });

    it('returns undefined for serial columns (Postgres owns the sequence default)', () => {
      expect(columnDefaultToSql('serial', "nextval('t_id_seq'::regclass)")).toBeUndefined();
    });
  });

  describe('character varying', () => {
    it('quotes a plain string', () => {
      expect(columnDefaultToSql('character varying', 'hello')).toBe("'hello'");
    });

    it('escapes embedded single quotes', () => {
      expect(columnDefaultToSql('character varying', QUOTED_TEXT)).toBe(QUOTED_SQL);
    });

    it('treats a number as its string form', () => {
      expect(columnDefaultToSql('character varying', 42)).toBe("'42'");
    });
  });

  describe('integer / bigint / double precision', () => {
    it.each([
      ['integer', 5, '5'],
      ['integer', '-12', '-12'],
      ['bigint', '9007199254740993', '9007199254740993'],
      ['double precision', 1.5, '1.5'],
      ['double precision', '2.5e3', '2.5e3'],
    ])('accepts %s default %p', (type, value, expected) => {
      expect(columnDefaultToSql(type, value)).toBe(expected);
    });

    it('keeps a well-formed sequence default on an integer column', () => {
      expect(columnDefaultToSql('integer', "nextval('workspace_x.t_id_seq'::regclass)")).toBe(
        "nextval('workspace_x.t_id_seq'::regclass)"
      );
    });

    it.each(['1 2', "nextval('a') + 1", 'abc', Infinity, NaN])('rejects %p', (value) => {
      expect(() => columnDefaultToSql('integer', value)).toThrow(BadRequestException);
    });
  });

  describe('boolean', () => {
    it.each([
      [true, 'true'],
      ['false', 'false'],
      ['TRUE', 'true'],
    ])('accepts %p', (value, expected) => {
      expect(columnDefaultToSql('boolean', value)).toBe(expected);
    });

    it('rejects anything else', () => {
      expect(() => columnDefaultToSql('boolean', 'yes please')).toThrow(BadRequestException);
    });
  });

  describe('timestamp with time zone', () => {
    it.each(['now()', 'NOW()', ' current_timestamp '])('keeps the %p expression unquoted', (value) => {
      expect(columnDefaultToSql('timestamp with time zone', value)).toBe(value);
    });

    it('quotes an unquoted literal (export shape)', () => {
      expect(columnDefaultToSql('timestamp with time zone', '2024-01-01 00:00:00+00')).toBe("'2024-01-01 00:00:00+00'");
    });

    it('keeps a pre-quoted literal (DTO shape) as the same literal', () => {
      expect(columnDefaultToSql('timestamp with time zone', "'2024-01-01 00:00:00+00'")).toBe(
        "'2024-01-01 00:00:00+00'"
      );
      expect(columnDefaultToSql('timestamp with time zone', "'now()'")).toBe("'now()'");
    });

    it('escapes a quote inside a pre-quoted literal', () => {
      expect(columnDefaultToSql('timestamp with time zone', `'${QUOTED_TEXT}'`)).toBe(QUOTED_SQL);
    });
  });

  describe('jsonb', () => {
    it('serialises an object (import shape)', () => {
      expect(columnDefaultToSql('jsonb', { a: "it's" })).toBe(`'{"a":"it''s"}'`);
    });

    it('re-serialises a pre-quoted JSON literal (DTO shape, quotes already doubled)', () => {
      expect(columnDefaultToSql('jsonb', `'{"a":"it''s"}'`)).toBe(`'{"a":"it''s"}'`);
    });

    it('escapes a quote in an object key', () => {
      expect(columnDefaultToSql('jsonb', { [QUOTED_TEXT]: 1 })).toBe(`'{"O''Brien''s (default)":1}'`);
    });

    it('rejects a string that is not JSON', () => {
      expect(() => columnDefaultToSql('jsonb', "'{not json'")).toThrow(BadRequestException);
    });
  });

  it('rejects an unknown data type', () => {
    expect(() => columnDefaultToSql('text', 'x')).toThrow(BadRequestException);
  });
});

describe('TooljetDbTableOperationsService.prepareColumnListForCreateTable (import / create_table sink)', () => {
  // The method is pure (no injected dependency), so it runs on a bare prototype instance.
  const prepare = (columns: Record<string, unknown>[]) =>
    (
      Object.create(TooljetDbTableOperationsService.prototype) as unknown as {
        prepareColumnListForCreateTable(
          c: Record<string, unknown>[]
        ): { name: string; type: string; default: unknown }[];
      }
    ).prepareColumnListForCreateTable(columns);

  it('escapes quotes in a varchar default', () => {
    const [column] = prepare([{ column_name: 'name', data_type: 'character varying', column_default: QUOTED_TEXT }]);
    expect(column.default).toBe(QUOTED_SQL);
  });

  it('rejects an integer default that is not a number', () => {
    expect(() => prepare([{ column_name: 'n', data_type: 'integer', column_default: '1)' }])).toThrow(
      BadRequestException
    );
  });

  it('still turns an exported integer sequence default into a serial column', () => {
    const [column] = prepare([{ column_name: 'id', data_type: 'integer', column_default: 'nextval(t_id_seq' }]);
    expect(column).toMatchObject({ type: 'serial', default: undefined });
  });
});
