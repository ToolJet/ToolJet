import { BadRequestException } from '@nestjs/common';
import { EntityManager } from 'typeorm';
import { TooljetDbTableOperationsService } from '@modules/tooljet-db/services/tooljet-db-table-operations.service';
import { TooljetDbUtilService } from '@modules/tooljet-db/services/tooljet-db-util.service';
import { TJDB, TooljetDatabaseColumn } from '@modules/tooljet-db/types';

const organizationId = '00000000-0000-0000-0000-000000000001';
const tableId = '00000000-0000-0000-0000-000000000002';
const relationId = '00000000-0000-0000-0000-000000000004';
const environmentId = '00000000-0000-0000-0000-000000000003';

function makeColumn(
  column_name: string,
  data_type: TooljetDatabaseColumn['data_type'],
  options: { isPrimaryKey?: boolean; columnDefault?: string | null } = {}
): TooljetDatabaseColumn {
  const isPrimaryKey = options.isPrimaryKey ?? false;
  return {
    column_name,
    data_type,
    column_default: options.columnDefault ?? null,
    character_maximum_length: null,
    numeric_precision: null,
    constraints_type: {
      is_not_null: isPrimaryKey,
      is_primary_key: isPrimaryKey,
      is_unique: isPrimaryKey,
    },
    keytype: isPrimaryKey ? 'PRIMARY KEY' : null,
  };
}

function buildUtilService(columns: TooljetDatabaseColumn[], query: jest.Mock): TooljetDbUtilService {
  const transaction = jest.fn(async (cb: (manager: EntityManager) => Promise<unknown>) =>
    cb({ query } as unknown as EntityManager)
  );
  const tooljetDbManager = { transaction } as unknown as EntityManager;
  const tableOperationsService = {
    perform: jest.fn().mockResolvedValue({ columns, foreign_keys: [] }),
    findOrFailInternalTableFromTableId: jest.fn().mockResolvedValue([{ id: tableId, tableName: 'people' }]),
    resolveTableById: jest.fn().mockResolvedValue({ relation: { id: relationId } }),
  } as unknown as TooljetDbTableOperationsService;

  return new TooljetDbUtilService(tooljetDbManager, tableOperationsService);
}

/**
 * @group database
 */
describe('TooljetDbUtilService CSV boolean handling', () => {
  let service: TooljetDbUtilService;
  let query: jest.Mock;

  const columns: TooljetDatabaseColumn[] = [
    makeColumn('id', TJDB.integer, { isPrimaryKey: true, columnDefault: "nextval('seq'::regclass)" }),
    makeColumn('name', TJDB.character_varying),
    makeColumn('vip', TJDB.boolean),
  ];

  beforeEach(() => {
    query = jest.fn().mockResolvedValue([[], 0]);
    service = buildUtilService(columns, query);
  });

  describe('convertToDataType / convertBoolean', () => {
    it.each([
      ['true', 'true'],
      ['false', 'false'],
      ['TRUE', 'true'],
      ['FALSE', 'false'],
      ['t', 'true'],
      ['f', 'false'],
      ['T', 'true'],
      ['F', 'false'],
      [' t ', 'true'],
      [' f ', 'false'],
    ])('should accept %s as boolean %s', (input, expected) => {
      expect(service.convertToDataType(input, TJDB.boolean)).toBe(expected);
    });

    it('should preserve empty CSV cells as null', () => {
      expect(service.convertToDataType('', TJDB.boolean)).toBeNull();
    });

    it.each(['tr', 'tru', 'fa', 'fals', 'yes', 'no', '1', '0', 'invalid'])(
      'should reject %s as an invalid boolean string',
      (invalidValue) => {
        expect(() => service.convertToDataType(invalidValue, TJDB.boolean)).toThrow(
          `${invalidValue} is not a valid boolean string`
        );
      }
    );
  });

  describe('bulkUploadCsv', () => {
    it('should import PostgreSQL-exported CSV rows containing t/f and empty boolean values', async () => {
      const exportedCsv = ['id,name,vip', '1,Jane,t', '2,Bob,f', '3,Alex,'].join('\n');

      const result = await service.bulkUploadCsv(tableId, Buffer.from(exportedCsv), organizationId, 100, environmentId);

      expect(result).toEqual({ processedRows: 3 });
      expect(query).toHaveBeenCalledTimes(1);
      const [sql, params] = query.mock.calls[0];
      expect(sql).toContain(`INSERT INTO "workspace_${organizationId}"."${relationId}"`);
      expect(params).toEqual(['1', 'Jane', 'true', '2', 'Bob', 'false', '3', 'Alex', null]);
    });

    it('should reject invalid boolean values in CSV rows without querying the database', async () => {
      const invalidCsv = ['id,name,vip', '1,Jane,maybe'].join('\n');

      await expect(
        service.bulkUploadCsv(tableId, Buffer.from(invalidCsv), organizationId, 100, environmentId)
      ).rejects.toThrow(BadRequestException);
      expect(query).not.toHaveBeenCalled();
    });
  });

  describe('bulkUpdateCsv', () => {
    it('should update rows when CSV contains PostgreSQL t/f boolean values', async () => {
      query.mockResolvedValue([[], 2]);
      const updateCsv = ['id,vip', '1,t', '2,f'].join('\n');

      const result = await service.bulkUpdateCsv(tableId, Buffer.from(updateCsv), organizationId);

      expect(result).toEqual({ processedRows: 2 });
      expect(query).toHaveBeenCalledTimes(1);
      const [sql, params] = query.mock.calls[0];
      expect(sql).toContain(`UPDATE "workspace_${organizationId}"."${relationId}"`);
      expect(params).toEqual(['1', 'true', '2', 'false']);
    });
  });

  describe('bulkDeleteCsv', () => {
    it('should delete rows when CSV primary key uses PostgreSQL t/f boolean values', async () => {
      const booleanPkColumns: TooljetDatabaseColumn[] = [
        makeColumn('vip', TJDB.boolean, { isPrimaryKey: true }),
        makeColumn('name', TJDB.character_varying),
      ];
      const deleteService = buildUtilService(booleanPkColumns, query);
      query.mockResolvedValue([[], 2]);

      const result = await deleteService.bulkDeleteCsv(tableId, Buffer.from('vip\nt\nf'), organizationId);

      expect(result).toEqual({ processedRows: 2 });
      expect(query).toHaveBeenCalledTimes(1);
      const [sql, params] = query.mock.calls[0];
      expect(sql).toContain(`DELETE FROM "workspace_${organizationId}"."${relationId}"`);
      expect(params).toEqual(['true', 'false']);
    });
  });
});
