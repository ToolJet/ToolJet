import { Injectable } from '@nestjs/common';
import { ExportTooljetDatabaseDto } from '@dto/export-resources.dto';
import { ImportResourcesDto, ImportTooljetDatabaseDto } from '@dto/import-resources.dto';
import { EntityManager } from 'typeorm';
import { InternalTable } from 'src/entities/internal_table.entity';
import { transformTjdbImportDto } from '@dto/transformers/tjdb-dto-transforms';
import { InjectEntityManager } from '@nestjs/typeorm';
import { TooljetDbTableOperationsService } from './tooljet-db-table-operations.service';
import { v4 as uuidv4 } from 'uuid';
import { resolveTjdbBranch } from '../helpers/branch-scope';

@Injectable()
export class TooljetDbImportExportService {
  constructor(
    protected readonly tableOperationsService: TooljetDbTableOperationsService,
    protected readonly manager: EntityManager,
    @InjectEntityManager('tooljetDb')
    protected readonly tooljetDbManager: EntityManager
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

  /** Takes off the branch what an import added to it, when the caller fails afterwards. */
  async undoAttached(attached: Array<() => Promise<void>>): Promise<void> {
    await this.tableOperationsService.undoAttached(attached);
  }

  /** `attached` collects how to take off the tables this import added to the branch, for a caller that fails later. */
  async bulkImport(
    importResourcesDto: ImportResourcesDto,
    importingVersion: string,
    cloning: boolean,
    attached: Array<() => Promise<void>> = []
  ) {
    const tableNameMapping = {};
    const tjdbDatabase = [];
    const tableNameForeignKeyMapping = {};
    const transformedTableNameMapping = {};
    const transformedTableIdMapping = {};
    const queryRunner = this.manager.connection.createQueryRunner();
    const tjdbQueryRunner = this.tooljetDbManager.connection.createQueryRunner();
    const connectionManagers = { appManager: queryRunner.manager, tjdbManager: tjdbQueryRunner.manager };
    await tjdbQueryRunner.connect();
    await tjdbQueryRunner.startTransaction();
    await queryRunner.connect();
    await queryRunner.startTransaction();

    try {
      // Tables this branch lacks are added first, each committed on its own: replaying their history opens
      // connections that could not see, or would wait on, anything this transaction has written.
      for (const { id } of importResourcesDto.tooljet_database) {
        const existing =
          id &&
          (await this.manager.findOne(InternalTable, {
            where: { co_relation_id: id, organizationId: importResourcesDto.organization_id },
          }));
        if (!existing) continue;
        attached.push(
          ...(await this.tableOperationsService.attachExistingTable(importResourcesDto.organization_id, existing.id))
        );
      }

      for (const tjdbImportDto of importResourcesDto.tooljet_database) {
        const transformedDto = transformTjdbImportDto(tjdbImportDto, importingVersion);
        const { foreign_keys } = transformedDto.schema;
        const createdTable = await this.import(
          importResourcesDto.organization_id,
          transformedDto,
          cloning,
          connectionManagers,
          attached
        );
        transformedTableNameMapping[tjdbImportDto.table_name] = createdTable.table_name;
        transformedTableIdMapping[tjdbImportDto.id] = createdTable.id;

        if (foreign_keys.length) tableNameForeignKeyMapping[createdTable.table_name] = foreign_keys;
        tableNameMapping[tjdbImportDto.id] = createdTable;
        tjdbDatabase.push(createdTable);
      }

      for (const tableName in tableNameForeignKeyMapping) {
        const foreignKeys = tableNameForeignKeyMapping[tableName].map((foreignKeyDetail) => {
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
      await this.tableOperationsService.undoAttached(attached.splice(0));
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
    cloning = false,
    connectionManagers: Record<string, EntityManager> = {
      appManager: this.manager,
      tjdbManager: this.tooljetDbManager,
    },
    attached: Array<() => Promise<void>> = []
  ) {
    const { appManager } = connectionManagers;

    // For git sync: id in the DTO is the co_relation_id (local IDs are replaced on push).
    // Look up by co_relation_id first so we don't create duplicate tables in the same workspace.
    if (tjDbDto.id) {
      const existingByCoRelationId = await appManager.findOne(InternalTable, {
        where: { co_relation_id: tjDbDto.id, organizationId },
      });
      if (existingByCoRelationId) {
        // The same table, so it keeps this workspace's history and columns, not the file's.
        attached.push(
          ...(await this.tableOperationsService.attachExistingTable(organizationId, existingByCoRelationId.id))
        );
        const name = await this.tableOperationsService.findTableNameOnBranch(organizationId, existingByCoRelationId.id);
        return { id: existingByCoRelationId.id, table_name: name ?? existingByCoRelationId.tableName };
      }
    }

    // Only a table this branch has can be reused.
    const tableOnBranch = await this.tableOperationsService.findInternalTableByName(
      organizationId,
      tjDbDto.table_name,
      appManager
    );

    if (cloning && tableOnBranch && (await this.isTableColumnsSubset(tableOnBranch, tjDbDto)))
      return { id: tableOnBranch.id, table_name: tableOnBranch.tableName };

    // Only the default branch names a new table in the registry, where a table it doesn't have may hold the name.
    const isNameTaken =
      !!tableOnBranch ||
      ((await resolveTjdbBranch(appManager, organizationId)).isDefault &&
        !!(await appManager.findOne(InternalTable, { where: { tableName: tjDbDto.table_name, organizationId } })));

    const tableName = isNameTaken ? `${tjDbDto.table_name.slice(0, 86)}_${new Date().getTime()}` : tjDbDto.table_name;

    const { columns } = tjDbDto.schema;

    // Import/export has no environment on the wire - always resolves in development.
    const createdTable = await this.tableOperationsService.perform(
      organizationId,
      'create_table',
      {
        table_name: tableName,
        ...{ columns, foreign_keys: [] },
      },
      undefined,
      connectionManagers
    );

    // Store co_relation_id on the newly created table for future lookups.
    // On git sync pull, tjDbDto.id IS the co_relation_id (local IDs are replaced on push).
    if (tjDbDto.id && createdTable?.id) {
      await appManager.update(InternalTable, { id: createdTable.id }, { co_relation_id: tjDbDto.id });
    }

    return createdTable;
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
