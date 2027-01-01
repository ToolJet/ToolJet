import { BadRequestException, Injectable } from '@nestjs/common';
import { ExportTooljetDatabaseDto } from '@dto/export-resources.dto';
import { ImportResourcesDto, ImportTooljetDatabaseDto } from '@dto/import-resources.dto';
import { EntityManager } from 'typeorm';
import { InternalTable } from 'src/entities/internal_table.entity';
import { transformTjdbImportDto } from '@dto/transformers/tjdb-dto-transforms';
import { InjectEntityManager } from '@nestjs/typeorm';
import { TooljetDbTableOperationsService } from './tooljet-db-table-operations.service';
import { v4 as uuidv4 } from 'uuid';
import { findTablesDroppedOnBranch, resolveTjdbBranch } from '../helpers/branch-scope';
import { WaitingTableException } from '../exceptions/waiting-table.exception';
import { GitSyncConfigsUtilService } from '@modules/git-sync-configs/util.service';

/**
 * Who the file comes from. A table dropped here stays dropped for git, and is made anew for a person. Without git
 * sync a soft deleted table is ignored.
 */
export type TjdbImportSource = 'user' | 'git';

/** The row this workspace has for a file's table, and what the file may do with it. */
interface ArrivingTable {
  table: Pick<InternalTable, 'id' | 'tableName'>;
  state: 'dummy' | 'dropped' | 'present';
}

/** A table the import leaves off the branch. The app's queries still point at its row. */
const leftOut = ({ id, tableName }: ArrivingTable['table']) => ({
  id,
  table_name: tableName.replace(`_${id}`, ''),
  leftOut: true as const,
});

@Injectable()
export class TooljetDbImportExportService {
  constructor(
    protected readonly tableOperationsService: TooljetDbTableOperationsService,
    protected readonly manager: EntityManager,
    @InjectEntityManager('tooljetDb')
    protected readonly tooljetDbManager: EntityManager,
    protected readonly gitSyncConfigsUtilService: GitSyncConfigsUtilService
  ) {}

  async export(
    organizationId: string,
    tjDbDto: ExportTooljetDatabaseDto,
    tjdbTableExportList: Array<ExportTooljetDatabaseDto>
  ) {
    const internalTable = await this.manager.findOne(InternalTable, {
      where: { organizationId, id: tjDbDto.table_id },
    });

    // Backward compatibility:
    // Older apps may contain stale ToolJet DB table references because
    // table deletion was historically allowed even when queries still referenced them.
    // We intentionally skip missing tables here to avoid hard failures during export/clone.
    // New stale references are prevented by delete guards added in this PR.
    // The same goes for a table this branch has no relation for.
    const tableName =
      internalTable && (await this.tableOperationsService.findTableNameOnBranch(organizationId, internalTable.id));
    if (!tableName) {
      return null;
    }

    // Ensure co_relation_id exists — generate and persist one if missing
    if (!internalTable.co_relation_id) {
      const coRelationId = uuidv4();
      await this.manager.update(InternalTable, { id: internalTable.id }, { co_relation_id: coRelationId });
      internalTable.co_relation_id = coRelationId;
    }

    // Import/export has no environment on the wire - always resolves in development.
    const {
      columns,
      foreign_keys,
      configurations = {},
    } = await this.tableOperationsService.perform(
      organizationId,
      'view_table',
      {
        id: tjDbDto.table_id,
      },
      undefined
    );

    columns.forEach((column) => {
      const columnUuid = configurations?.columns?.column_names?.[column.column_name];
      column.configurations = configurations?.columns?.configurations?.[columnUuid];
    });

    if (foreign_keys.length) {
      foreign_keys.forEach((foreign_key) => {
        if (!tjdbTableExportList.some((tableDetail) => tableDetail.table_id === foreign_key.referenced_table_id)) {
          tjdbTableExportList.push({ table_id: foreign_key.referenced_table_id });
        }
      });
    }

    return {
      id: internalTable.co_relation_id,
      table_name: tableName,
      schema: { columns, foreign_keys },
    };
  }

  async bulkImport(
    importResourcesDto: ImportResourcesDto,
    importingVersion: string,
    cloning: boolean,
    source: TjdbImportSource
  ) {
    const organizationId = importResourcesDto.organization_id;
    const tableNameMapping = {};
    const tjdbDatabase = [];
    const tableNameForeignKeyMapping = {};
    const transformedTableNameMapping = {};
    const transformedTableIdMapping = {};
    // Names, as the file writes them, of tables the import leaves off the branch: no key can be made to or from them.
    const leftOutNames = new Set<string>();

    const arriving: { dto: ImportTooljetDatabaseDto; found: ArrivingTable }[] = [];
    for (const dto of importResourcesDto.tooljet_database) {
      const found = dto.id && (await this.findArrivingTable(organizationId, dto.id, source, this.manager));
      if (found) arriving.push({ dto, found });
    }
    if (source === 'user' && (await this.hasGitSync(organizationId, this.manager))) {
      await this.assertParentsNotDropped(organizationId, importResourcesDto, arriving);
    }

    // Tables this branch lacks are added first, each committed on its own: replaying their history opens
    // connections that could not see, or would wait on, anything the transaction below has written. They stay if the
    // import fails: once added, another request may be using them. Missing tables are filled before any is attached,
    // because an attach can need one of them as a parent.
    for (const { dto, found } of arriving) {
      if (found.state !== 'dummy') continue;
      await this.fillDummy(organizationId, transformTjdbImportDto(dto, importingVersion), found.table);
    }
    for (const { found } of arriving) {
      if (found.state === 'present') await this.attachUnlessWaiting(organizationId, found.table.id);
    }

    const queryRunner = this.manager.connection.createQueryRunner();
    const tjdbQueryRunner = this.tooljetDbManager.connection.createQueryRunner();
    const connectionManagers = { appManager: queryRunner.manager, tjdbManager: tjdbQueryRunner.manager };
    await tjdbQueryRunner.connect();
    await tjdbQueryRunner.startTransaction();
    await queryRunner.connect();
    await queryRunner.startTransaction();

    try {
      for (const tjdbImportDto of importResourcesDto.tooljet_database) {
        const transformedDto = transformTjdbImportDto(tjdbImportDto, importingVersion);
        const { foreign_keys } = transformedDto.schema;
        const createdTable = await this.import(
          importResourcesDto.organization_id,
          transformedDto,
          source,
          cloning,
          connectionManagers
        );
        transformedTableNameMapping[tjdbImportDto.table_name] = createdTable.table_name;
        transformedTableIdMapping[tjdbImportDto.id] = createdTable.id;

        if ('leftOut' in createdTable) leftOutNames.add(tjdbImportDto.table_name);
        else if (foreign_keys.length) tableNameForeignKeyMapping[createdTable.table_name] = foreign_keys;
        tableNameMapping[tjdbImportDto.id] = createdTable;
        if (!('leftOut' in createdTable)) tjdbDatabase.push(createdTable);
      }

      for (const tableName in tableNameForeignKeyMapping) {
        const keys = tableNameForeignKeyMapping[tableName].filter(
          (key) => !leftOutNames.has(key.referenced_table_name)
        );
        if (!keys.length) continue;
        const foreignKeys = keys.map((foreignKeyDetail) => {
          return {
            ...foreignKeyDetail,
            referenced_table_id:
              transformedTableIdMapping?.[foreignKeyDetail.referenced_table_id] || foreignKeyDetail.referenced_table_id,
            referenced_table_name:
              transformedTableNameMapping?.[foreignKeyDetail.referenced_table_name] ||
              foreignKeyDetail.referenced_table_name,
          };
        });

        // Import/export has no environment on the wire - always resolves in development.
        await this.tableOperationsService.perform(
          importResourcesDto.organization_id,
          'create_foreign_key',
          {
            table_name: tableName,
            foreign_keys: foreignKeys,
            shouldDestroyDbConnection: false,
          },
          undefined,
          connectionManagers
        );
      }

      await tjdbQueryRunner.commitTransaction();
      await queryRunner.commitTransaction();
      await this.tooljetDbManager.query("NOTIFY pgrst, 'reload schema'");
      return { tableNameMapping, tooljet_database: tjdbDatabase };
    } catch (err) {
      // A table op's own catch may already have rolled the shared transaction back; a rollback failure
      // here must not replace the error that caused it.
      for (const runner of [tjdbQueryRunner, queryRunner]) {
        if (runner.isTransactionActive) await runner.rollbackTransaction().catch(() => undefined);
      }
      throw err;
    } finally {
      await tjdbQueryRunner.release();
      await queryRunner.release();
    }
  }

  // NOTE: Use bulkImport if foreign keys are involved
  async import(
    organizationId: string,
    tjDbDto: ImportTooljetDatabaseDto,
    source: TjdbImportSource,
    cloning = false,
    connectionManagers: Record<string, EntityManager> = {
      appManager: this.manager,
      tjdbManager: this.tooljetDbManager,
    }
  ): Promise<{ id: string; table_name: string; leftOut?: true }> {
    const { appManager } = connectionManagers;

    // For git sync: id in the DTO is the co_relation_id (local IDs are replaced on push).
    // Look up by co_relation_id first so we don't create duplicate tables in the same workspace.
    const found = tjDbDto.id ? await this.findArrivingTable(organizationId, tjDbDto.id, source, appManager) : null;
    if (found?.state === 'dummy') return this.fillDummy(organizationId, tjDbDto, found.table);
    if (found?.state === 'present') {
      // The same table, so it keeps this workspace's history and columns, not the file's.
      if (!(await this.attachUnlessWaiting(organizationId, found.table.id))) return leftOut(found.table);
      const name = await this.tableOperationsService.findTableNameOnBranch(organizationId, found.table.id);
      return { id: found.table.id, table_name: name ?? found.table.tableName };
    }
    if (found && source === 'git') return leftOut(found.table);

    // Only a table this branch has can be reused.
    const tableOnBranch = await this.tableOperationsService.findInternalTableByName(
      organizationId,
      tjDbDto.table_name,
      appManager
    );

    if (cloning && tableOnBranch && (await this.isTableColumnsSubset(tableOnBranch, tjDbDto)))
      return { id: tableOnBranch.id, table_name: tableOnBranch.tableName };

    const tableName = await this.freeTableName(organizationId, tjDbDto.table_name, appManager);

    // Import/export has no environment on the wire - always resolves in development.
    return this.tableOperationsService.createArrivingTable(
      organizationId,
      { table_name: tableName, columns: tjDbDto.schema.columns, foreign_keys: [] },
      // A dropped table made anew is another table: git's id stays with the dropped one.
      found ? undefined : tjDbDto.id,
      connectionManagers
    );
  }

  /** False when the table waits for a person's pull: queries can name it meanwhile, as a table that isn't here. */
  private async attachUnlessWaiting(organizationId: string, tableId: string): Promise<boolean> {
    try {
      await this.tableOperationsService.attachExistingTable(organizationId, tableId);
      return true;
    } catch (error) {
      if (error instanceof WaitingTableException) return false;
      throw error;
    }
  }

  private async fillDummy(organizationId: string, tjDbDto: ImportTooljetDatabaseDto, dummy: { id: string }) {
    const tableName = await this.freeTableName(organizationId, tjDbDto.table_name, this.manager);
    const { id, table_name } = await this.tableOperationsService.fillMissingTable(
      organizationId,
      { table_name: tableName, columns: tjDbDto.schema.columns, foreign_keys: [] },
      dummy.id
    );
    return { id, table_name };
  }

  /** The file's name, or one with the time added where it is taken. */
  private async freeTableName(organizationId: string, name: string, manager: EntityManager): Promise<string> {
    const tableOnBranch = await this.tableOperationsService.findInternalTableByName(organizationId, name, manager);
    // Only the default branch names a new table in the registry, where a table it doesn't have may hold the name.
    const isNameTaken =
      !!tableOnBranch ||
      ((await resolveTjdbBranch(manager, organizationId)).isDefault &&
        !!(await manager.findOne(InternalTable, { where: { tableName: name, organizationId } })));

    return isNameTaken ? `${name.slice(0, 86)}_${new Date().getTime()}` : name;
  }

  private async hasGitSync(organizationId: string, manager: EntityManager): Promise<boolean> {
    return (await this.gitSyncConfigsUtilService.getDetails(organizationId, undefined, { manager })).isEnabled;
  }

  /** A live row wins over one dropped earlier under the same co_relation_id. */
  private async findArrivingTable(
    organizationId: string,
    coRelationId: string,
    source: TjdbImportSource,
    manager: EntityManager
  ): Promise<ArrivingTable | null> {
    const table = await manager.findOne(InternalTable, {
      where: { organizationId, co_relation_id: coRelationId },
      order: { deletedAt: { direction: 'DESC', nulls: 'FIRST' } },
      withDeleted: true,
    });
    if (!table) return null;
    const live: ArrivingTable = { table, state: table.isDummy ? 'dummy' : 'present' };
    if (source === 'user' && !(await this.hasGitSync(organizationId, manager))) return table.deletedAt ? null : live;

    const branch = await resolveTjdbBranch(manager, organizationId);
    const [dropped] = await findTablesDroppedOnBranch(manager, organizationId, branch.id, [coRelationId]);
    if (dropped) return { table: { id: dropped.id, tableName: dropped.name }, state: 'dropped' };
    if (!table.deletedAt) return live;
    // Soft deleted, but not by this branch: git may bring it, under a new row. A person gets a table apart from it.
    return source === 'git' ? null : { table, state: 'dropped' };
  }

  /**
   * A key to a table dropped on this branch can't be made. The file may make that table anew, but not for a table
   * that is added from its own history, which would bring the dropped one back.
   */
  private async assertParentsNotDropped(
    organizationId: string,
    { tooljet_database: entries }: ImportResourcesDto,
    arriving: { dto: ImportTooljetDatabaseDto; found: ArrivingTable }[]
  ): Promise<void> {
    for (const child of entries) {
      for (const key of child.schema?.foreign_keys ?? []) {
        const name = (key as { referenced_table_name?: string }).referenced_table_name;
        const parent = entries.find((entry) => entry.table_name === name);
        let refused: boolean;
        if (parent) {
          const childRow = arriving.find(({ dto }) => dto === child)?.found;
          refused =
            arriving.find(({ dto }) => dto === parent)?.found.state === 'dropped' &&
            childRow?.state === 'present' &&
            !(await this.tableOperationsService.findTableNameOnBranch(organizationId, childRow.table.id));
        } else {
          // A child the branch already has brings nothing with it.
          const childRow = arriving.find(({ dto }) => dto === child)?.found;
          const childHere =
            childRow?.state === 'present' &&
            !!(await this.tableOperationsService.findTableNameOnBranch(organizationId, childRow.table.id));
          refused =
            !childHere &&
            !(await this.tableOperationsService.findInternalTableByName(organizationId, name, this.manager)) &&
            (await this.wasDroppedHere(organizationId, name));
        }
        if (refused) {
          throw new BadRequestException(
            `Can't import: table "${child.table_name}" has a foreign key to "${name}", which was deleted here.`
          );
        }
      }
    }
  }

  private async wasDroppedHere(organizationId: string, name: string): Promise<boolean> {
    const branch = await resolveTjdbBranch(this.manager, organizationId);
    const dropped = await findTablesDroppedOnBranch(this.manager, organizationId, branch.id);
    return dropped.some((table) => table.name === name);
  }

  async isTableColumnsSubset(internalTable: InternalTable, tjDbDto: ImportTooljetDatabaseDto): Promise<boolean> {
    const dtoColumns = new Set<string>(tjDbDto.schema.columns.map((c) => c.column_name));

    // Import/export has no environment on the wire - always resolves in development.
    const internalTableColumnSchema = await this.tableOperationsService.perform(
      internalTable.organizationId,
      'view_table',
      {
        id: internalTable.id,
      },
      undefined
    );

    const internalTableColumns = new Set<string>(internalTableColumnSchema.columns.map((c) => c.column_name));
    const isSubset = (subset: Set<string>, superset: Set<string>) => [...subset].every((item) => superset.has(item));

    return isSubset(dtoColumns, internalTableColumns);
  }
}
