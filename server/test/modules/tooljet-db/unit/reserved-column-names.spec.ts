/// <reference types="jest" />
/**
 * ToolJet DB column names: PostgreSQL reserved words are refused by the DTO, so a column such as "order" or
 * "select" cannot be created. The keyword regex was once cut off after "DERIVED", which let every reserved word
 * between D and F, and everything after, through.
 *
 * @group database
 */
import { plainToInstance } from 'class-transformer';
import { validate } from 'class-validator';
import { PostgrestTableColumnDto } from '@modules/tooljet-db/dto';

const reservedKeywordErrors = async (column_name: string) => {
  const dto = plainToInstance(PostgrestTableColumnDto, { column_name, data_type: 'varchar' });
  const errors = await validate(dto);
  return errors.filter((error) => error.property === 'column_name' && error.constraints?.reservedkeyword);
};

describe('ToolJet DB reserved column names (DTO)', () => {
  it.each(['abort', 'DEFAULT', 'from', 'select', 'ORDER', 'table', 'user', 'where', 'group', 'limit', 'with'])(
    'should refuse the reserved word %s',
    async (name) => {
      expect(await reservedKeywordErrors(name)).toHaveLength(1);
    }
  );

  it.each(['name', 'status', 'type', 'value', 'order_id', 'selected'])(
    'should allow %s, which is not a reserved word',
    async (name) => {
      expect(await reservedKeywordErrors(name)).toHaveLength(0);
    }
  );
});
