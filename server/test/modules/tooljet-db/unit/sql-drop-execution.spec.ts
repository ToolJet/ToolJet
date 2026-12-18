import { BadRequestException } from '@nestjs/common';
import { EntityManager, DataSource } from 'typeorm';
import { InternalTable } from '@entities/internal_table.entity';
import { InternalTableRelation } from '@entities/internal_table_relation.entity';
import { InternalTableMigration } from '@entities/internal_table_migration.entity';
import * as helpers from '@helpers/tooljet_db.helper';
import * as dependents from '@modules/tooljet-db/dependents';
import { TooljetDbDataOperationsService } from '@modules/tooljet-db/services/tooljet-db-data-operations.service';
import { TooljetDbRawSqlMigrationService } from '@modules/tooljet-db/services/tooljet-db-raw-sql-migration.service';
import { TooljetDbTableOperationsService } from '@modules/tooljet-db/services/tooljet-db-table-operations.service';
import { TooljetDbRelationResolverService } from '@modules/tooljet-db/services/relation-resolver.service';
import { TooljetDbMigrationRecorderService } from '@modules/tooljet-db/services/tooljet-db-migration-recorder.service';
import { TooljetDbMigrationSqlCompilerService } from '@modules/tooljet-db/services/tooljet-db-migration-sql-compiler.service';

/** @group database */
describe('SQL drop execution', () => {
  const table = { id: 'logical-id', tableName: 'orders' } as InternalTable;
  const relation = {
    id: 'physical-id',
    environmentId: 'env-id',
    branchId: 'branch-id',
    internalTableId: table.id,
  } as InternalTableRelation;
  const refusal = 'Cannot delete this table.\nUsed by:\nConsumer';
  const context = { app: { organization_id: 'org-id', environment_id: relation.environmentId } };
  const query = jest.fn();
  const runner = {
    query: jest.fn().mockResolvedValue([]),
    connect: jest.fn(),
    startTransaction: jest.fn(),
    rollbackTransaction: jest.fn(),
    commitTransaction: jest.fn(),
    release: jest.fn(),
  };
  const managerMock = {
    findOne: jest.fn(),
    find: jest.fn(),
    save: jest.fn(),
    transaction: jest.fn(),
  };
  const manager = managerMock as unknown as EntityManager;
  const tooljetDbManager = { query: jest.fn() } as unknown as EntityManager;
  const tableOperationsService = Object.assign(Object.create(TooljetDbTableOperationsService.prototype), {
    manager,
    tooljetDbManager,
    resolveTable: jest.fn().mockResolvedValue({ internalTable: table, relation }),
  }) as TooljetDbTableOperationsService;
  const relationResolver = {
    getRelation: jest.fn().mockResolvedValue(relation),
  } as unknown as TooljetDbRelationResolverService;
  const recorder = {
    recordRawSql: jest.fn().mockResolvedValue({ id: 'migration-id', kind: 'raw_sql' } as InternalTableMigration),
  } as unknown as TooljetDbMigrationRecorderService;
  const sqlService = new TooljetDbDataOperationsService(
    manager,
    tableOperationsService,
    undefined,
    tooljetDbManager,
    undefined,
    undefined,
    relationResolver
  );
  const compiler = {
    compile: jest.fn().mockReturnValue('DROP TABLE "orders"'),
  } as unknown as TooljetDbMigrationSqlCompilerService;
  const migrationService = new TooljetDbRawSqlMigrationService(
    manager,
    relationResolver,
    recorder,
    tableOperationsService,
    compiler
  );
  const execute = (sqlQuery: string) => sqlService.sqlExecution({ sql_execution: { sqlQuery } }, context);

  beforeEach(() => {
    jest.clearAllMocks();
    jest.spyOn(helpers, 'isSQLModeDisabled').mockReturnValue(false);
    jest.spyOn(helpers, 'findTenantSchema').mockReturnValue('workspace_org-id');
    jest.spyOn(helpers, 'decryptTooljetDatabasePassword').mockResolvedValue('password');
    jest.spyOn(helpers, 'createTooljetDatabaseConnection').mockResolvedValue({
      tooljetDbTenantConnection: {
        query,
        destroy: jest.fn(),
        createQueryRunner: () => runner,
      } as unknown as DataSource,
      tooljetDbTenantManager: tooljetDbManager,
    });
    managerMock.findOne.mockImplementation(async (entity) =>
      entity === InternalTable ? table : { pgPassword: 'encrypted', pgUser: 'tenant' }
    );
    managerMock.find.mockResolvedValue([table]);
    managerMock.transaction.mockImplementation((run: (transactionManager: EntityManager) => Promise<unknown>) =>
      run(manager)
    );
    jest.mocked(tooljetDbManager.query).mockResolvedValue([{ has_schema_privilege: true, has_table_privilege: true }]);
    jest.spyOn(dependents, 'findTableUsageScope').mockResolvedValue({} as never);
    jest.spyOn(dependents, 'findTableDependents').mockResolvedValue({
      items: [{ name: 'Consumer', type: 'app', mayUse: false } as dependents.TableDependentItem],
      summary: { total: 1, exact: 1, mayUse: 0, unhydrated: 0 },
    });
  });

  afterEach(() => jest.restoreAllMocks());

  it('should refuse SQL mode using the logical table returned by relation resolution', async () => {
    managerMock.find.mockResolvedValue([{ ...table, id: 'previous-id' }]);
    const outcome = execute('DROP TABLE "orders"');
    await expect(outcome).rejects.toBeInstanceOf(BadRequestException);
    await expect(outcome).rejects.toThrow(refusal);
    expect(query).toHaveBeenCalledTimes(1);
    expect(query).toHaveBeenCalledWith('SET search_path TO "workspace_org-id"');
    expect(dependents.findTableDependents).toHaveBeenCalledWith(manager, tooljetDbManager, { table, scope: {} });
  });

  it('should execute a drop of an unused table using its physical relation', async () => {
    jest
      .mocked(dependents.findTableDependents)
      .mockResolvedValue({ items: [], summary: { total: 0, exact: 0, mayUse: 0, unhydrated: 0 } });
    await expect(execute('DROP TABLE orders')).resolves.toMatchObject({ status: 'ok' });
    expect(query).toHaveBeenLastCalledWith('DROP TABLE "physical-id"');
  });

  it('should execute other valid SQL without checking dependents', async () => {
    await expect(execute("SELECT 'DROP TABLE orders'")).resolves.toMatchObject({ status: 'ok' });
    expect(dependents.findTableUsageScope).not.toHaveBeenCalled();
  });

  it('should refuse a raw migration before sending SQL or recording the migration', async () => {
    const outcome = migrationService.recordRawSqlMigration('org-id', table.id, {
      sql: 'DROP TABLE "{{self}}"',
      refs: {},
    });
    await expect(outcome).rejects.toBeInstanceOf(BadRequestException);
    await expect(outcome).rejects.toThrow(refusal);
    expect(runner.query).not.toHaveBeenCalled();
    expect(recorder.recordRawSql).not.toHaveBeenCalled();
    expect(runner.rollbackTransaction).toHaveBeenCalled();
  });

  it('should execute and record an unused table drop as a raw migration', async () => {
    jest
      .mocked(dependents.findTableDependents)
      .mockResolvedValue({ items: [], summary: { total: 0, exact: 0, mayUse: 0, unhydrated: 0 } });
    await expect(
      migrationService.recordRawSqlMigration('org-id', table.id, { sql: 'DROP TABLE "{{self}}"', refs: {} })
    ).resolves.toMatchObject({ id: 'migration-id' });
    expect(runner.query).toHaveBeenCalledWith('DROP TABLE "physical-id"');
    expect(recorder.recordRawSql).toHaveBeenCalledTimes(1);
    expect(runner.commitTransaction).toHaveBeenCalled();
  });

  it('should record non-drop SQL containing drop text without checking dependents', async () => {
    const sql = "/* DROP TABLE orders */ SELECT 'DROP TABLE orders'";
    await expect(migrationService.recordRawSqlMigration('org-id', table.id, { sql, refs: {} })).resolves.toMatchObject({
      id: 'migration-id',
    });
    expect(runner.query).toHaveBeenCalledWith(sql);
    expect(dependents.findTableUsageScope).not.toHaveBeenCalled();
  });
});
