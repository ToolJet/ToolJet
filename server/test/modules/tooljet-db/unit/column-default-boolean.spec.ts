/**
 * A JSON boolean column default must reach sanitize-html as 'true' / 'false': since 2.18 (htmlparser2 12),
 * sanitize-html throws on a boolean, and the column_default transform runs it on every default.
 *
 * @group database
 */
import { plainToInstance } from 'class-transformer';
import { validate } from 'class-validator';
import { stringifyBoolean } from 'src/helpers/utils.helper';
import { EditColumnTableDto, PostgrestTableColumnDto } from '@modules/tooljet-db/dto';

describe('ToolJet Database boolean column default', () => {
  describe('stringifyBoolean', () => {
    it.each([
      [true, 'true'],
      [false, 'false'],
      ['false', 'false'],
      ['true', 'true'],
      [42, 42],
      [0, 0],
      [null, null],
      [undefined, undefined],
    ])('should turn %p into %p', (value, expected) => {
      expect(stringifyBoolean(value)).toBe(expected);
    });
  });

  describe.each([
    ['PostgrestTableColumnDto', PostgrestTableColumnDto],
    ['EditColumnTableDto', EditColumnTableDto],
  ])('%s column_default transform', (_label, Dto) => {
    const transform = (data_type: string, column_default: unknown) =>
      plainToInstance(Dto, { column_name: 'col', data_type, column_default, constraints_type: {} });

    const columnDefaultErrors = async (dto: object) =>
      (await validate(dto)).filter((error) => error.property === 'column_default');

    it.each([
      [true, 'true'],
      [false, 'false'],
      ['true', 'true'],
      ['false', 'false'],
    ])('should turn the boolean default %p into %p and accept it', async (columnDefault, expected) => {
      const dto = transform('boolean', columnDefault);

      expect(dto.column_default).toBe(expected);
      expect(await columnDefaultErrors(dto)).toEqual([]);
    });

    it("should still default a boolean column with no default to 'false'", () => {
      expect(transform('boolean', undefined).column_default).toBe('false');
    });

    it('should leave a number default as the string sanitize-html already made of it', async () => {
      const dto = transform('integer', 42);

      expect(dto.column_default).toBe('42');
      expect(await columnDefaultErrors(dto)).toEqual([]);
    });

    it('should leave a text default unchanged', () => {
      expect(transform('character varying', 'open').column_default).toBe('open');
    });

    it('should still write a jsonb true default as the JSON literal true', () => {
      expect(transform('jsonb', true).column_default).toBe("'true'");
    });
  });
});
