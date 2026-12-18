/// <reference types="jest" />
/**
 * ToolJet DB column defaults (DTO). `column_default` is typed `string | number | boolean`, but the
 * transform ran every value through sanitizeInput -> sanitize-html, which parses text and throws
 * `this.buffers[0].slice is not a function` on a boolean. A boolean default is valid (a boolean
 * column's DEFAULT true/false), so it must survive the transform and reach the Match constraint as
 * the 'true'/'false' string it compares against.
 *
 * @group database
 */
import { plainToInstance } from 'class-transformer';
import { validate } from 'class-validator';
import { AddColumnDto, CreatePostgrestTableDto, EditColumnRequestDto } from '@modules/tooljet-db/dto';

describe('ToolJet DB column default sanitization (DTO)', () => {
  const booleanColumn = (column_default: unknown) => ({
    column_name: 'is_active',
    data_type: 'boolean',
    column_default,
  });

  describe('AddColumnDto', () => {
    it('should keep a boolean true default as the string the Match constraint expects', async () => {
      const dto = plainToInstance(AddColumnDto, { column: booleanColumn(true) });

      expect(dto.column.column_default).toBe('true');
      expect(await validate(dto)).toEqual([]);
    });

    it('should keep a boolean false default as the string the Match constraint expects', async () => {
      const dto = plainToInstance(AddColumnDto, { column: booleanColumn(false) });

      expect(dto.column.column_default).toBe('false');
      expect(await validate(dto)).toEqual([]);
    });
  });

  describe('CreatePostgrestTableDto', () => {
    it('should keep a boolean default on a column', async () => {
      const dto = plainToInstance(CreatePostgrestTableDto, {
        table_name: 'flags',
        columns: [booleanColumn(true)],
      });

      expect(dto.columns[0].column_default).toBe('true');
      expect(await validate(dto)).toEqual([]);
    });
  });

  describe('EditColumnRequestDto', () => {
    it('should keep a boolean default on a column', async () => {
      const dto = plainToInstance(EditColumnRequestDto, { column: booleanColumn(true) });

      expect(dto.column.column_default).toBe('true');
      expect(await validate(dto)).toEqual([]);
    });
  });

  it('should still escape markup in a string default', () => {
    const dto = plainToInstance(AddColumnDto, {
      column: { column_name: 'label', data_type: 'character varying', column_default: '<b>x</b>' },
    });

    expect(dto.column.column_default).toBe('&lt;b&gt;x&lt;/b&gt;');
  });

  // Regression: the transform quoted now() into 'now()', which Postgres evaluates once at DDL time,
  // so every row got the table's creation instant instead of the insert time.
  it('should keep now() as an expression on a timestamp column', async () => {
    const dto = plainToInstance(AddColumnDto, {
      column: { column_name: 'created_at', data_type: 'timestamp with time zone', column_default: 'now()' },
    });

    expect(dto.column.column_default).toBe('now()');
    expect(await validate(dto)).toEqual([]);
  });
});
