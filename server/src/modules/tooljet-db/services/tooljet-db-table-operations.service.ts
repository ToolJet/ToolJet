import { quoteIdentifier } from '../helpers/row-default';
import {
  BadRequestException,
  Injectable,
  InternalServerErrorException,
  NotFoundException,
  ConflictException,
  Logger,
} from '@nestjs/common';
import { WaitingTableException } from '../exceptions/waiting-table.exception';
import { RequestContext } from '@modules/request-context/service';
import {
  Connection,
  EntityManager,
  In,
  IsNull,
  LessThanOrEqual,
  Not,
  ObjectLiteral,
  QueryFailedError,
  SelectQueryBuilder,
  Table,
  TableColumn,
  TableForeignKey,
} from 'typeorm';
import { InjectEntityManager } from '@nestjs/typeorm';
import { InternalTable } from 'src/entities/internal_table.entity';
import { resolveTjdbBranch, offDefaultTableName } from '../helpers/branch-scope';
import { tablePlaceholderNames } from '../helpers/sql-placeholders';
import { InternalTableRelation } from 'src/entities/internal_table_relation.entity';
import { AppEnvironment } from 'src/entities/app_environments.entity';
import { WorkspaceBranch } from 'src/entities/workspace_branch.entity';
import { TooljetDbRelationResolverService, tableNotInEnvironmentMessage } from './relation-resolver.service';
import { formatJoinsJSONBPath, formatJSONB, getTooljetEdition, isTimestampExpression } from 'src/helpers/utils.helper';
import { isString, isEmpty, camelCase } from 'lodash';
import { escapeLiteral } from 'pg';
import { EventEmitter2 } from '@nestjs/event-emitter';
import {
  findTenantSchema,
  encryptTooljetDatabasePassword,
  createNewTjdbRole,
  createAndGrantSchemaPrivilege,
  grantSequencePrivilege,
  createAndGrantTablePrivilege,
  updatePasswordToOrganizationTable,
  concatSchemaAndTableName,
  createTooljetDatabaseConnection,
  decryptTooljetDatabasePassword,
  grantTenantRoleToTjdbAdminRole,
  isSQLModeDisabled,
  generateTJDBPasswordForRole,
  transferTableOwnershipToTenant,
} from 'src/helpers/tooljet_db.helper';
import { OrganizationTjdbConfigurations } from 'src/entities/organization_tjdb_configurations.entity';
import {
  PostgrestError,
  TooljetDatabaseColumn,
  TooljetDatabaseDataTypes,
  TooljetDatabaseError,
  TooljetDatabaseForeignKey,
  TooljetDbActions,
  TJDB,
  TooljetDbRelationConfigurations,
} from '../types';
import { v4 as uuidv4 } from 'uuid';
import { QueryError } from '@tooljet/plugins/packages/common';
import { ConfigService } from '@nestjs/config';
import { LICENSE_FIELD, LICENSE_LIMIT, LICENSE_LIMITS_LABEL } from '@modules/licensing/constants';
import { generatePayloadForLimits } from '@modules/licensing/helper';
import { LicenseTermsService } from '@modules/licensing/interfaces/IService';
import { TOOLJET_EDITIONS } from '@modules/app/constants';
import { fetchForeignKeys, TableSchemaSnapshot } from '../helpers/table-schema-snapshot';
import { assertStructuredTypeChangeAllowed, normalizeRequestedType } from '../helpers/column-type-change';
import {
  TooljetDbMigrationRecorderService,
  StructuredMigrationPayload,
  unsettledLineMessage,
  droppedMeanwhile,
  lockRegistryRow,
} from './tooljet-db-migration-recorder.service';
import { rollbackQuietly } from '../helpers/rollback-quietly';
import { matchRecordedForeignKeys } from '../helpers/foreign-key-parents';
import { findForeignKeyParents, parentCoRelationId } from '../helpers/foreign-key-parent-lookup';
import { foreignKeyHistory, KeyChange, keyHistoryLine } from '../helpers/foreign-key-history';
import {
  assertColumnDefinition,
  assertColumnName,
  assertExistingNames,
  assertForeignKeyDefinition,
  InvalidColumnDefinitionException,
} from '../helpers/column-definition';
import { InternalTableMigration } from 'src/entities/internal_table_migration.entity';
import { InternalTableMigrationApplication } from 'src/entities/internal_table_migration_application.entity';
import { computeMigrationSync, compareMigrationOrder } from '../helpers/migration-sync';
import { InternalTableRepository } from '../repository';
import { boundedAlias } from './tooljet-db-result-alias';

enum AggregateFunctions {
  sum = 'SUM',
  count = 'COUNT',
}

/** Foreign key parents a replay leaves out: the ids recorded schemas name them by, and their co_relation_ids. */
interface LostParents {
  recorded: ReadonlySet<string>;
  coRelationIds: ReadonlySet<string>;
  /** What each line of the history does to the keys, parents by co_relation_id. */
  history: Map<string, KeyChange>;
}

/**
 * Structural identity of a foreign key, independent of the constraint name Postgres/TypeORM gives
 * it on any one relation - that name is minted from the physical table name, so it never survives
 * being looked up again against a different relation for the same logical table.
 * `referenced_table` is a co_relation_id (internal_tables' portable id), not a relation id: the
 * relation it resolves to depends on which relation this spec is being applied against. Used both
 * by the three foreign-key-mutation ops and by create_table/add_column's own embedded foreign_keys.
 */
export interface FkSpec {
  column_names: string[];
  referenced_table: string;
  referenced_column_names: string[];
  on_delete?: string;
  on_update?: string;
}

// Column order is part of a composite key's identity (conkey ordinality), not just its member set.
function sameOrderedColumnList(a: string[], b: string[]): boolean {
  return a.length === b.length && a.every((column, index) => column === b[index]);
}

// Patching TypeORM SelectQueryBuilder to handle for right and full outer joins
declare module 'typeorm' {
  // eslint-disable-next-line @typescript-eslint/no-unused-vars
  interface SelectQueryBuilder<Entity> {
    rightJoin(entityOrProperty: string, alias: string, condition?: string, parameters?: ObjectLiteral): this;

    fullOuterJoin(entityOrProperty: string, alias: string, condition?: string, parameters?: ObjectLiteral): this;
  }
}

SelectQueryBuilder.prototype.rightJoin = function (entityOrProperty, alias, condition, parameters) {
  this.join('RIGHT', entityOrProperty, alias, condition, parameters);
  return this;
};

SelectQueryBuilder.prototype.fullOuterJoin = function (entityOrProperty, alias, condition, parameters) {
  this.join('FULL OUTER', entityOrProperty, alias, condition, parameters);
  return this;
};

type ConnectionManagerKey = 'appManager' | 'tjdbManager';

// Registry names are unique per workspace; relation names per (branch, environment).
const TABLE_NAME_INDEXES = ['organization_id_table_name_unique', 'internal_table_relations_branch_env_name_uniq'];

/** A concurrent create or rename took the name after the duplicate check passed. */
function isTableNameViolation(error: { driverError?: { constraint?: string } }): boolean {
  return TABLE_NAME_INDEXES.includes(error.driverError?.constraint);
}

export function tableNameTaken(tableName: string): ConflictException {
  return new ConflictException(`Table with name "${tableName}" already exists`);
}

// Join operators and combinators allowed into SQL (the query editor's options).
const JOIN_CONDITION_OPERATORS = new Set([
  '=',
  '!=',
  '<>',
  '>',
  '>=',
  '<',
  '<=',
  'LIKE',
  'NOT LIKE',
  'ILIKE',
  'NOT ILIKE',
  '~',
  '~*',
  'IN',
  'NOT IN',
  'IS',
]);
const JOIN_CONDITION_COMBINATORS = new Set(['AND', 'OR']);

// Column names go inside "..." in SQL and the alias, so " and NUL are refused.
function joinColumn(columnName: unknown): string {
  if (typeof columnName !== 'string' || !columnName.length || columnName.includes('"') || columnName.includes('\0')) {
    throw new BadRequestException('Invalid column name in join query');
  }
  return columnName;
}

function joinOperator(operator: unknown, allowed: Set<string>): string {
  const normalized = typeof operator === 'string' ? operator.trim().toUpperCase() : '';
  if (!allowed.has(normalized)) throw new BadRequestException('Invalid operator in join query');
  return normalized;
}

// TypeORM parameter names allow only letters, digits, underscores and periods.
function joinParamName(columnName: unknown, index: number): string {
  return `${String(columnName ?? 'value').replace(/\W/g, '_')}_${index}`;
}

// Sums COUNT(*) over the given tables, skipping any that don't physically exist: a relation row
// can outlive its table (e.g. a failed baseline), and one missing table would fail the whole query.
async function countRelationRows(
  query: (sql: string, params?: unknown[]) => Promise<any>,
  tablesBySchema: Map<string, string[]>
): Promise<number> {
  if (!tablesBySchema.size) return 0;
  const existing: { schemaname: string; tablename: string }[] = await query(
    `SELECT schemaname, tablename FROM pg_tables WHERE schemaname = ANY($1)`,
    [[...tablesBySchema.keys()]]
  );
  const existingTables = new Set(existing.map((t) => `${t.schemaname}.${t.tablename}`));
  const countQueries = [...tablesBySchema].flatMap(([schema, tables]) =>
    tables
      .filter((table) => existingTables.has(`${schema}.${table}`))
      .map((table) => `SELECT COUNT(*)::int AS count FROM "${schema}"."${table}"`)
  );
  if (!countQueries.length) return 0;
  const result = await query(
    `SELECT COALESCE(SUM(count), 0)::int AS total FROM (${countQueries.join(' UNION ALL ')}) counts`
  );
  return result[0]?.total ?? 0;
}

@Injectable()
export class TooljetDbTableOperationsService {
  private readonly tableOperationsLogger = new Logger('TooljetDbTableOperationsService');

  constructor(
    protected readonly manager: EntityManager,
    @InjectEntityManager('tooljetDb')
    protected readonly tooljetDbManager: EntityManager,
    protected eventEmitter: EventEmitter2,
    protected licenseTermsService: LicenseTermsService,
    protected readonly configService: ConfigService,
    protected readonly relationResolverService: TooljetDbRelationResolverService,
    protected readonly migrationRecorderService: TooljetDbMigrationRecorderService,
    protected readonly internalTableRepository: InternalTableRepository
  ) {}

  /**
   * environmentId is required, not optional: a caller with no environment to name must write
   * `undefined` deliberately, so a new call site can't silently read development by omission. Most
   * no-environment callers are DDL actions (schema edits are development-only); view_tables and
   * view_table are the exception - they're editor reads whose environment selector lands in H8, not
   * DDL. join_tables and view_table are the two actions that resolve a table reference internally -
   * environmentId rides in on params for them to read, rather than as an extra positional argument
   * the loosely-typed actionHandler.call() dispatch below would have to account for.
   */
  async perform(
    organizationId: string,
    action: string,
    params,
    environmentId: string | undefined,
    connectionManagers: Record<ConnectionManagerKey, EntityManager> = {
      appManager: this.manager,
      tjdbManager: this.tooljetDbManager,
    }
  ) {
    const actionHandler = this.getActionHandler(action);
    if (!actionHandler) {
      throw new BadRequestException('Action not defined');
    }
    return await actionHandler.call(this, organizationId, { ...params, environmentId }, connectionManagers);
  }

  protected getActionHandler(action: string): ((organizationId: string, params: any) => Promise<any>) | undefined {
    const actionHandlers: Partial<Record<TooljetDbActions, (organizationId: string, params: any) => Promise<any>>> = {
      view_tables: this.viewTables,
      view_table: this.viewTable,
      create_table: this.createTable,
      drop_table: this.dropTable,
      add_column: this.addColumn,
      drop_column: this.dropColumn,
      edit_table: this.editTable,
      join_tables: this.joinTable,
      edit_column: this.editColumn,
      create_foreign_key: this.createForeignKey,
      update_foreign_key: this.updateForeignKey,
      delete_foreign_key: this.deleteForeignKey,
    };
    return actionHandlers[action];
  }

  /**
   * Single door from a display name to the physical table it currently means. Every DDL handler
   * that names an existing table funnels through here instead of building
   * concatSchemaAndTableName(tenantSchema, internalTable.id) itself — that construction names a
   * table that does not exist, because a relation id is independent of its logical table id.
   * Public: the bulk upload service, which is not a subclass, needs to resolve tables too.
   */
  async resolveTable(
    organizationId: string,
    tableName: string,
    environmentId: string | undefined,
    manager?: EntityManager
  ): Promise<{ internalTable: InternalTable; relation: InternalTableRelation; physicalName: string }> {
    const entityManager = manager || this.manager;
    const internalTable = await this.findTableByName(organizationId, tableName, environmentId, entityManager);

    if (!internalTable) throw new NotFoundException('Internal table not found: ' + tableName);

    const relation = await this.relationResolverService.getRelation(
      organizationId,
      internalTable.id,
      environmentId,
      manager
    );
    const physicalName = concatSchemaAndTableName(findTenantSchema(organizationId), relation.id);

    return { internalTable, relation, physicalName };
  }

  /**
   * A drop waits for SQL that is running, on any environment. An unknown outcome doesn't stop it: nothing else gets
   * rid of such a table.
   */
  private async settleBeforeDrop(organizationId: string, tableName: string): Promise<void> {
    const internalTable = await this.findTableByName(organizationId, tableName, undefined, this.manager);
    if (!internalTable) return;
    const relationIds = await this.internalTableRepository.findRelationIds(organizationId, internalTable.id);
    for (const relation of await this.manager.findBy(InternalTableRelation, { id: In(relationIds) })) {
      const left = await this.migrationRecorderService.adjudicatePending(internalTable, relation);
      if (left && left.status !== 'unknown') {
        throw new ConflictException(unsettledLineMessage(internalTable.tableName, left));
      }
    }
  }

  /** `assertSettled` for a handler that names its table: it runs before the handler loads the relation it saves. */
  private async settleBeforeChange(organizationId: string, tableName: string, manager?: EntityManager): Promise<void> {
    const internalTable = await this.findTableByName(organizationId, tableName, undefined, manager ?? this.manager);
    // The handler reports a missing table in its own words.
    if (!internalTable) return;
    const relation = await this.relationResolverService.getRelation(
      organizationId,
      internalTable.id,
      undefined,
      manager
    );
    await this.migrationRecorderService.assertSettled(internalTable, relation, manager);
  }

  /** The development name a table goes by on the scoped branch, or null when the branch doesn't have it. */
  async findTableNameOnBranch(organizationId: string, internalTableId: string): Promise<string | null> {
    const names = await this.relationResolverService.resolveNames(organizationId, [internalTableId], undefined);
    return names.get(internalTableId) ?? null;
  }

  /** The table the scoped branch knows by `tableName`, for callers that are not subclasses. */
  async findInternalTableByName(
    organizationId: string,
    tableName: string,
    manager: EntityManager
  ): Promise<InternalTable | null> {
    return this.findTableByName(organizationId, tableName, undefined, manager);
  }

  protected async findTableByName(
    organizationId: string,
    tableName: string,
    environmentId: string | undefined,
    manager: EntityManager
  ): Promise<InternalTable | null> {
    const ids = await this.relationResolverService.resolveIdsByName(
      organizationId,
      [tableName],
      environmentId,
      manager
    );
    const id = ids.get(tableName);
    const table = id ? await manager.findOne(InternalTable, { where: { organizationId, id } }) : null;
    // Messages word the table as the caller named it, which the registry row need not match off the default branch.
    if (table) table.tableName = tableName;
    return table;
  }

  /** Ids to the names the branch knows them by; a table it has no relation for keeps its registry name. */
  private async branchNames(
    organizationId: string,
    tables: InternalTable[],
    environmentId: string | undefined,
    manager: EntityManager
  ): Promise<Map<string, string>> {
    const names = await this.relationResolverService.resolveNames(
      organizationId,
      tables.map((table) => table.id),
      environmentId,
      manager
    );
    return new Map(tables.map((table) => [table.id, names.get(table.id) ?? table.tableName]));
  }

  /** An older release drops a table without marking its relations, so their pins still hold names in the index. */
  protected async releaseStalePins(organizationId: string, names: string[], manager: EntityManager): Promise<void> {
    await manager.query(
      `UPDATE internal_table_relations r SET dropped_at = it.deleted_at, pull_unfinished = false
         FROM internal_tables it
        WHERE it.id = r.internal_table_id AND it.organization_id = $1 AND it.deleted_at IS NOT NULL
          AND r.dropped_at IS NULL AND r.table_name = ANY($2::text[])`,
      [organizationId, names]
    );
  }

  /** Gives one relation its own name. Raw SQL: the column is never written by entity saves. */
  private async setRelationTableName(
    organizationId: string,
    relationId: string,
    tableName: string,
    manager: EntityManager
  ): Promise<void> {
    await this.releaseStalePins(organizationId, [tableName], manager);
    await manager.query(`UPDATE internal_table_relations SET table_name = $2 WHERE id = $1`, [relationId, tableName]);
  }

  /**
   * Names a table on a branch. The default branch's name lives on the shared registry row; any other branch's
   * lives on its relation.
   */
  async renameOnBranch(
    table: Pick<InternalTable, 'id' | 'organizationId' | 'tableName'>,
    newName: string,
    relationId: string,
    branch: { id: string; isDefault: boolean },
    manager: EntityManager
  ): Promise<void> {
    await this.lockRegistryRow(table.id, manager);
    if (!branch.isDefault) return this.setRelationTableName(table.organizationId, relationId, newName, manager);
    await this.keepOldNameElsewhere(table, newName, branch.id, manager);
    await manager.update(InternalTable, { id: table.id }, { tableName: newName });
  }

  /**
   * Puts a table the scoped branch lacks onto it. Only the enterprise edition has branches; see the override.
   */
  async attachExistingTable(_organizationId: string, _tableId: string): Promise<void> {}

  /**
   * Id-based sibling to resolveTable, for callers that already have the internal table's logical
   * id rather than its display name (e.g., bulk upload, which is not a subclass and can't reach
   * relationResolverService directly - it's protected on this service).
   */
  async resolveTableById(
    organizationId: string,
    internalTableId: string,
    environmentId: string | undefined,
    manager?: EntityManager
  ): Promise<{ relation: InternalTableRelation }> {
    const relation = await this.relationResolverService.getRelation(
      organizationId,
      internalTableId,
      environmentId,
      manager
    );

    return { relation };
  }

  protected async viewTable(
    organizationId: string,
    params,
    connectionManagers: Record<ConnectionManagerKey, EntityManager> = {
      appManager: this.manager,
      tjdbManager: this.tooljetDbManager,
    }
  ): Promise<{
    foreign_keys: TooljetDatabaseForeignKey[];
    columns: TooljetDatabaseColumn[];
    configurations: any;
  }> {
    const { table_name: tableName, id: id, environmentId } = params;
    const { appManager, tjdbManager } = connectionManagers;

    const internalTable = id
      ? await appManager.findOne(InternalTable, { where: { organizationId, id } })
      : await this.findTableByName(organizationId, tableName, environmentId, appManager);

    if (!internalTable) throw new NotFoundException('Internal table not found: ' + tableName);
    const relation = await this.relationResolverService.getRelation(
      organizationId,
      internalTable.id,
      environmentId,
      appManager
    );

    // Crash-recovery sweep: resolves any migration left pending by a process that died between
    // record() and confirm()/discard() on this relation, before the view reflects its shape.
    await this.migrationRecorderService.adjudicatePending(internalTable, relation);

    const tenantSchema = findTenantSchema(organizationId);
    let foreign_keys = await tjdbManager.query(`
      select (SELECT pgcls.relname FROM pg_class as pgcls where pgcls.oid = pgc.confrelid)                         as referenced_table_name,
             pgc.conname                                                                                           as constraint_name,
             ARRAY(SELECT attname
                   FROM pg_attribute
                   WHERE attrelid = pgc.conrelid
                     AND attnum = any (pgc.conkey))                                                                AS column_names,
             ARRAY(select attname
                   from pg_attribute
                   where attrelid = pgc.confrelid
                     and attnum = any (pgc.confkey))                                                               as referenced_column_names,
             case pgc.confupdtype
               WHEN 'a' THEN 'NO ACTION'
               WHEN 'r' THEN 'RESTRICT'
               WHEN 'c' THEN 'CASCADE'
               WHEN 'n' THEN 'SET NULL'
               WHEN 'd' THEN 'SET DEFAULT'
               ELSE NULL
               end                                                                                                 as on_update,
             case pgc.confdeltype
               when 'a' then 'NO ACTION'
               when 'r' then 'RESTRICT'
               when 'c' then 'CASCADE'
               when 'n' then 'SET NULL'
               when 'd' then 'SET DEFAULT'
               end                                                                                                 as on_delete
      from pg_constraint as pgc
             join pg_class as cls on cls.oid = pgc.conrelid
             join pg_namespace as ns on ns.oid = cls.relnamespace
      where cls.relname = '${relation.id}'
        and pgc.contype = 'f'
        and ns.nspname = '${tenantSchema}'
    `);

    // Transforming the Query response
    const referenced_table_list = [];
    foreign_keys = foreign_keys.map((foreign_key_detail) => {
      const { referenced_table_name, column_names, referenced_column_names } = foreign_key_detail;
      referenced_table_list.push(referenced_table_name);
      return {
        ...foreign_key_detail,
        referenced_table_name: referenced_table_name,
        column_names: column_names.slice(1, -1).split(','),
        referenced_column_names: referenced_column_names.slice(1, -1).split(','),
      };
    });

    // pg_class only knows the physical relation name; recover the logical table id it belongs to
    // before handing the list to the workspace-ownership check below, which looks up by logical id.
    const logicalIdsByRelationId = await this.relationResolverService.resolveLogicalIds(
      organizationId,
      referenced_table_list,
      appManager
    );
    const referenced_table_logical_id_list = referenced_table_list.map((relationId) => {
      const logicalId = logicalIdsByRelationId.get(relationId);
      // A relname pg_class just handed back that doesn't map to one of this workspace's internal
      // tables means a foreign key to something outside internal_tables entirely - not reachable
      // via the API today. Raise rather than silently dropping the constraint from the response.
      if (!logicalId) {
        throw new InternalServerErrorException(
          `Foreign key references relation "${relationId}", which does not resolve to a known internal table`
        );
      }
      return logicalId;
    });

    const referenced_tables_info = await this.fetchAndCheckIfValidForeignKeyTables(
      referenced_table_logical_id_list,
      organizationId,
      'TABLEID',
      appManager,
      environmentId
    );

    foreign_keys = foreign_keys.map((foreign_key_detail) => {
      const logicalId = logicalIdsByRelationId.get(foreign_key_detail.referenced_table_name);
      return {
        ...foreign_key_detail,
        referenced_table_id: logicalId,
        referenced_table_name: referenced_tables_info[logicalId],
      };
    });

    const columns = await tjdbManager.query(`
      SELECT c.COLUMN_NAME,
             c.DATA_TYPE,
             CASE
               -- A quoted literal ('it''s'::character varying): strip the outer quotes and unescape '' to '.
               WHEN c.Column_default ~ '^''.*''::'
                 THEN REPLACE(SUBSTRING(c.Column_default FROM '^''(.*)''::'), '''''', '''')
               WHEN c.Column_default LIKE '%::%'
                 THEN REPLACE(SUBSTRING(c.Column_default FROM '^''?(.*?)''?::'), '''', '')
               ELSE c.Column_default
               END                                                               AS Column_default,
             c.character_maximum_length,
             c.numeric_precision,
             JSON_BUILD_OBJECT(
               'is_not_null',
               CASE WHEN c.is_nullable = 'NO' THEN true ELSE false END,
               'is_primary_key',
               CASE WHEN pk.is_primary = true THEN true ELSE false END,
               'is_unique',
               CASE WHEN uk.is_unique = true THEN true ELSE false END
             )                                                                   AS constraints_type,
             CASE WHEN pk.COLUMN_NAME IS NOT NULL THEN 'PRIMARY KEY' ELSE '' END AS KeyType
      FROM INFORMATION_SCHEMA.COLUMNS c
             LEFT JOIN (SELECT ku.TABLE_CATALOG,
                               ku.TABLE_SCHEMA,
                               ku.TABLE_NAME,
                               ku.COLUMN_NAME,
                               tc.CONSTRAINT_TYPE,
                               CASE WHEN tc.constraint_type = 'PRIMARY KEY' THEN true else false END AS is_primary
                        FROM INFORMATION_SCHEMA.TABLE_CONSTRAINTS AS tc
                               INNER JOIN INFORMATION_SCHEMA.KEY_COLUMN_USAGE AS ku
                                          ON tc.CONSTRAINT_NAME = ku.CONSTRAINT_NAME
                        where tc.constraint_type = 'PRIMARY KEY'
                          and ku.TABLE_SCHEMA = '${tenantSchema}'
                          and ku.TABLE_NAME = '${relation.id}') pk ON c.TABLE_CATALOG = pk.TABLE_CATALOG
        AND c.TABLE_SCHEMA = pk.TABLE_SCHEMA
        AND c.TABLE_NAME = pk.TABLE_NAME
        AND c.COLUMN_NAME = pk.COLUMN_NAME
             LEFT JOIN (SELECT ku.TABLE_CATALOG,
                               ku.TABLE_SCHEMA,
                               ku.TABLE_NAME,
                               ku.COLUMN_NAME,
                               tc.CONSTRAINT_TYPE,
                               CASE WHEN tc.constraint_type = 'UNIQUE' THEN true else false END AS is_unique
                        FROM INFORMATION_SCHEMA.TABLE_CONSTRAINTS AS tc
                               INNER JOIN INFORMATION_SCHEMA.KEY_COLUMN_USAGE AS ku
                                          ON tc.CONSTRAINT_NAME = ku.CONSTRAINT_NAME
                        where tc.constraint_type = 'UNIQUE'
                          and ku.TABLE_SCHEMA = '${tenantSchema}'
                          and ku.TABLE_NAME = '${relation.id}') as uk ON c.TABLE_CATALOG = uk.TABLE_CATALOG
        AND c.TABLE_SCHEMA = uk.TABLE_SCHEMA
        AND c.TABLE_NAME = uk.TABLE_NAME
        AND c.COLUMN_NAME = uk.COLUMN_NAME
      WHERE c.TABLE_NAME = '${relation.id}'
        AND c.TABLE_SCHEMA = '${tenantSchema}'
      ORDER BY c.TABLE_SCHEMA,
               c.TABLE_NAME,
               c.ORDINAL_POSITION;
    `);

    const columnUuidsByName = (relation.configurations as TooljetDbRelationConfigurations)?.columns?.column_names || {};
    const transformedColumnDefaultValues = columns.map((column) => {
      return {
        ...column,
        column_default: column.data_type === 'jsonb' ? JSON.parse(column.column_default) : column.column_default,
        column_id: columnUuidsByName[column.column_name] ?? null,
      };
    });

    return {
      foreign_keys,
      columns: transformedColumnDefaultValues,
      configurations: relation.configurations,
    };
  }

  /**
   * Per table, which environments have a relation. Shape is edition-agnostic: CE's org has exactly
   * one app_environments row (its implicit environment) so `environments` comes back with one
   * entry; EE/licensed orgs get one entry per licensed environment, plus any unlicensed one that
   * still holds a relation. Callers (frontend) read the same field names regardless of edition -
   * only the entry count differs.
   */
  protected async viewTables(organizationId: string) {
    const tables = await this.manager.find(InternalTable, {
      where: { organizationId },
      select: ['id', 'tableName'],
      order: { tableName: 'ASC' },
    });
    if (isEmpty(tables)) return tables;

    // Same gate resolveEnvironmentId() uses: every org has all app_environments rows seeded
    // (seedOrgEnvironmentsAndDefaultBranch runs unconditionally), so licensing has to filter the
    // list here rather than at row-creation time - a CE org's other rows exist in the DB, they're
    // just not this org's to see.
    const multiEnvironmentEnabled = await this.licenseTermsService.getLicenseTerms(
      LICENSE_FIELD.MULTI_ENVIRONMENT,
      organizationId
    );
    const allEnvironments = await this.manager.find(AppEnvironment, {
      where: { organizationId },
      order: { priority: 'ASC' },
    });
    const branchId = await this.relationResolverService.resolveBranchIdFor(organizationId, this.manager);
    const relations = await this.manager.find(InternalTableRelation, {
      where: { internalTableId: In(tables.map((table) => table.id)), branchId, droppedAt: IsNull() },
    });
    const environments = multiEnvironmentEnabled
      ? allEnvironments
      : allEnvironments.filter(
          (environment) =>
            environment.priority === 1 || relations.some((relation) => relation.environmentId === environment.id)
        );

    const relationsByTable = new Map<string, InternalTableRelation[]>();
    for (const relation of relations) {
      const list = relationsByTable.get(relation.internalTableId);
      if (list) list.push(relation);
      else relationsByTable.set(relation.internalTableId, [relation]);
    }
    // Served from their own id in every environment by the resolver (see tablesWithoutRelations).
    const withoutRelations = new Set(
      await this.relationResolverService.tablesWithoutRelations(
        organizationId,
        tables.filter((table) => !relationsByTable.has(table.id)).map((table) => table.id),
        this.manager
      )
    );

    // One read for every table: the ids of the migrations confirmed applied (`applied_at` set, as everywhere) per
    // relation. A per-table `computeMissingMigrations` would be a query per table and environment.
    const appliedByRelationId = new Map<string, Set<string>>();
    if (relations.length) {
      const applications: { relationId: string; migrationId: string; internalTableId: string }[] = await this.manager
        .createQueryBuilder(InternalTableMigrationApplication, 'application')
        .innerJoin(InternalTableMigration, 'migration', 'migration.id = application.migration_id')
        .select('application.relation_id', 'relationId')
        .addSelect('application.migration_id', 'migrationId')
        .addSelect('migration.internal_table_id', 'internalTableId')
        .where('application.relation_id IN (:...relationIds)', { relationIds: relations.map((r) => r.id) })
        .andWhere('application.applied_at IS NOT NULL')
        .getRawMany();
      const tableIdByRelationId = new Map(relations.map((relation) => [relation.id, relation.internalTableId]));
      for (const { relationId, migrationId, internalTableId } of applications) {
        // A migration counts only for the table it belongs to.
        if (tableIdByRelationId.get(relationId) !== internalTableId) continue;
        const applied = appliedByRelationId.get(relationId);
        if (applied) applied.add(migrationId);
        else appliedByRelationId.set(relationId, new Set([migrationId]));
      }
    }

    const developmentEnvironmentId = allEnvironments.find((environment) => environment.priority === 1)?.id;
    // Dropped in development yet still listed: git dropped it, and a higher environment keeps its copy.
    const droppedInGit = new Set(
      (
        await this.manager.find(InternalTableRelation, {
          where: {
            internalTableId: In([...relationsByTable.keys()]),
            environmentId: developmentEnvironmentId,
            branchId,
            droppedAt: Not(IsNull()),
            droppedInGit: true,
          },
          select: ['internalTableId'],
        })
      ).map((relation) => relation.internalTableId)
    );

    // null = nothing a push would write: no development relation, a failed baseline, or no applied migration.
    const syncStateFor = (tableId: string): boolean | null => {
      const relation = relationsByTable.get(tableId)?.find((r) => r.environmentId === developmentEnvironmentId);
      if (!relation || relation.baselineError || !appliedByRelationId.get(relation.id)?.size) return null;
      return relation.isSynced;
    };

    // Only tables live on this branch: the ones with a relation here, plus (default branch) those with none at all.
    const listed = tables.filter((table) => relationsByTable.has(table.id) || withoutRelations.has(table.id));
    const displayNameFor = (table: InternalTable): string =>
      relationsByTable.get(table.id)?.find((r) => r.environmentId === developmentEnvironmentId)?.tableName ??
      table.tableName;

    return listed.map((table) => ({
      id: table.id,
      tableName: displayNameFor(table),
      isSynced: syncStateFor(table.id),
      ...(droppedInGit.has(table.id) && { droppedInGit: true }),
      // Environments are in priority order; one without a relation has applied nothing.
      migrationSync: computeMigrationSync(
        environments.map((environment) => {
          const relation = relationsByTable.get(table.id)?.find((r) => r.environmentId === environment.id);
          return (relation && appliedByRelationId.get(relation.id)) || new Set<string>();
        })
      ),
      environments: environments.map((environment) => {
        const relation = relationsByTable.get(table.id)?.find((r) => r.environmentId === environment.id);
        return {
          environment_id: environment.id,
          environment_name: environment.name,
          table_name: relation?.tableName ?? displayNameFor(table),
          has_relation: !!relation || withoutRelations.has(table.id),
          baseline_error: relation?.baselineError ?? null,
        };
      }),
    }));
  }

  protected addQuotesIfString(value) {
    // Escaped: defaults reach DDL on the admin connection.
    if (isString(value)) return escapeLiteral(value);
    return value;
  }

  protected addQuotesIfMissing(value) {
    if (!!value && !value.includes("'")) return `'${value}'`;
    return value;
  }

  /**
   * Resolves names and mints identity for create_table: a uuid per column and a co_relation_id per
   * embedded foreign key's referenced table (the portable identity, not a physical name - apply()
   * resolves that back to a relation right before it builds the DDL). No writes, no DDL.
   */
  protected async normalizeCreateTable(organizationId: string, params, appManager: EntityManager) {
    const columnNames = {};
    const columnConfigurations = {};
    for (const column of params.columns) {
      const columnUuid = uuidv4();
      columnNames[column.column_name] = columnUuid;
      columnConfigurations[columnUuid] = column?.configurations || {};
    }

    const foreignKeys = await this.resolveForeignKeyCoRelationIds(
      params.foreign_keys || [],
      organizationId,
      appManager
    );

    return {
      organizationId,
      columns: params.columns,
      columnNames,
      columnConfigurations,
      foreignKeys,
    };
  }

  /**
   * Physical DDL for create_table plus the new relation's configurations write. Takes an
   * already-existing relation - placing the InternalTable/InternalTableRelation rows is the
   * caller's job, not apply's, so the same apply() shape works once promote/replay create a
   * relation before calling this instead of createTable() minting one itself.
   */
  protected async applyCreateTable(
    payload: {
      organizationId: string;
      columns: TooljetDatabaseColumn[];
      columnNames: Record<string, string>;
      columnConfigurations: Record<string, unknown>;
      foreignKeys: FkSpec[];
    },
    relation: InternalTableRelation,
    connectionManagers: Record<string, EntityManager>
  ) {
    const { appManager, tjdbManager } = connectionManagers;
    const tjdbQueryRunner = tjdbManager.queryRunner;
    const tenantSchema = findTenantSchema(payload.organizationId);

    relation.configurations = {
      columns: {
        column_names: payload.columnNames,
        configurations: payload.columnConfigurations,
      },
    };
    await appManager.save(relation);

    const foreignKeyDetails = await this.resolveForeignKeyDetailsForApply(
      payload.foreignKeys,
      payload.organizationId,
      relation,
      tenantSchema,
      appManager
    );

    const primaryKeyColumnList = payload.columns
      .filter((column) => column.constraints_type.is_primary_key)
      .map((column) => column.column_name);

    const table = new Table({
      schema: tenantSchema,
      name: relation.id,
      columns: this.prepareColumnListForCreateTable(payload.columns),
      ...(foreignKeyDetails.length && { foreignKeys: foreignKeyDetails }),
    });
    table.columns.forEach((column) => assertColumnDefinition(column, tenantSchema));
    table.foreignKeys.forEach(assertForeignKeyDefinition);

    await tjdbQueryRunner.createTable(table);

    const tableNameWithSchema = concatSchemaAndTableName(tenantSchema, relation.id);
    await tjdbQueryRunner.createPrimaryKey(tableNameWithSchema, primaryKeyColumnList);

    if (!isSQLModeDisabled()) {
      await transferTableOwnershipToTenant(
        tjdbQueryRunner,
        tenantSchema,
        relation.id,
        `user_${payload.organizationId}`
      );
    }
  }

  /** A table made from a file: the row takes the file's co_relation_id as it is written. */
  async createArrivingTable(
    organizationId: string,
    params,
    coRelationId: string | undefined,
    connectionManagers?: Record<string, EntityManager>
  ): Promise<{ id: string; table_name: string }> {
    return this.createTable(organizationId, params, connectionManagers, { coRelationId });
  }

  /**
   * Builds the table a dummy row waits for, on that row, and commits it on its own. `filled` is false when the row
   * was no longer a dummy.
   */
  async fillMissingTable(
    organizationId: string,
    params,
    tableId: string
  ): Promise<{ id: string; table_name: string; filled: boolean }> {
    const table = await this.createTable(organizationId, params, undefined, { fillTableId: tableId });
    return { ...table, filled: true };
  }

  // Neither option may come from `params`: those come from requests, and are recorded.
  protected async createTable(
    organizationId: string,
    params,
    connectionManagers: Record<string, EntityManager> = {
      appManager: this.manager,
      tjdbManager: this.tooljetDbManager,
    },
    { coRelationId, fillTableId }: { coRelationId?: string; fillTableId?: string } = {}
  ) {
    const primaryKeyColumnList = params.columns
      .filter((column) => column.constraints_type.is_primary_key)
      .map((column) => column.column_name);

    if (isEmpty(primaryKeyColumnList)) throw new BadRequestException('Primary key is mandatory');

    const { table_name: tableName, foreign_keys = [] } = params;
    const { appManager, tjdbManager } = connectionManagers;
    // Per branch: the scoped branch's development names, plus (default branch) names of its tables not yet placed.
    if (await this.findTableByName(organizationId, tableName, undefined, appManager)) throw tableNameTaken(tableName);

    let referenced_tables_info = {};
    if (foreign_keys.length) {
      const referenced_table_list = foreign_keys.map((foreign_key) => foreign_key.referenced_table_name);
      referenced_tables_info = await this.fetchAndCheckIfValidForeignKeyTables(
        referenced_table_list,
        organizationId,
        'TABLENAME',
        appManager
      );
    }

    const isFKfromCompositePK = await this.checkIfForeignKeyReferencedColumnsAreFromCompositePrimaryKey(
      foreign_keys,
      organizationId,
      connectionManagers
    );

    if (isFKfromCompositePK)
      throw new ConflictException(
        'Foreign key cannot be created as the referenced column is in the composite primary key.'
      );

    const queryRunner = appManager?.queryRunner || appManager.connection.createQueryRunner();
    const tjdbQueryRunner = tjdbManager?.queryRunner || tjdbManager.connection.createQueryRunner();

    await queryRunner.connect();
    await queryRunner.startTransaction();
    await tjdbQueryRunner.connect();
    await tjdbQueryRunner.startTransaction();

    try {
      const payload = await this.normalizeCreateTable(organizationId, params, queryRunner.manager);

      // A table made off the default branch holds its name on its relation; the suffix leaves the registry
      // name free for the default branch.
      const branch = await resolveTjdbBranch(queryRunner.manager, organizationId);
      const tableId = fillTableId ?? uuidv4();
      const registryName = branch.isDefault ? tableName : offDefaultTableName(tableName, tableId);
      const internalTable = fillTableId
        ? await this.takeDummy(organizationId, fillTableId, queryRunner.manager, branch.isDefault)
        : queryRunner.manager.create(InternalTable, {
            id: tableId,
            organizationId,
            co_relation_id: coRelationId ?? uuidv4(),
          });
      Object.assign(internalTable, { tableName: registryName, isDummy: false });

      await queryRunner.manager.save(internalTable);

      // The relation id is the physical Postgres table name. A default-branch table's first relation reuses
      // the logical table id, the shape migration A gives existing tables, so a release without relations - one rolled
      // back to - still finds the table by internal_tables.id. Other relations (a promote, migration B's
      // development twin) mint their own id, so never assume either shape holds generally. create_table
      // only creates the development-environment relation; higher environments get their own relation
      // when the table is first promoted.
      const environmentId = await this.relationResolverService.resolveEnvironmentIdFor(
        organizationId,
        queryRunner.manager
      );

      const relation = await queryRunner.manager.save(
        queryRunner.manager.create(InternalTableRelation, {
          id: branch.isDefault ? internalTable.id : uuidv4(),
          internalTableId: internalTable.id,
          environmentId,
          branchId: branch.id,
        })
      );
      if (!branch.isDefault) {
        await this.setRelationTableName(organizationId, relation.id, tableName, queryRunner.manager);
      }

      // Folded into this same app-DB transaction: if it rolls back, nothing was created and
      // nothing was recorded either. Every other structured op records after its own DDL has
      // already committed - create_table is the one exception, because there is no table id to
      // record against until these two rows exist.
      const migration = await this.migrationRecorderService.record(
        { action: 'create_table', request: params },
        internalTable,
        relation,
        queryRunner.manager
      );

      await this.applyCreateTable(payload, relation, {
        appManager: queryRunner.manager,
        tjdbManager: tjdbQueryRunner.manager,
      });

      // Unlike every other op, confirm() here must run AFTER commit, not before: create_table is
      // the one action whose migration row is folded into this handler's own queryRunner
      // transaction (see record()'s call above), not independently committed at record() time - so
      // it isn't visible yet to confirm()'s own separate connection until this commits. The
      // adjudicatePending race confirm()'s throw guards against needs its target row older than the
      // grace window (1 minute); a row this handler itself just inserted can't be that old the
      // instant its own commit finishes, so the theoretical post-commit throw here has no real
      // window to land in.
      await queryRunner.commitTransaction();
      await tjdbQueryRunner.commitTransaction();
      await this.tooljetDbManager.query("NOTIFY pgrst, 'reload schema'");
      await this.migrationRecorderService.confirm(migration, relation, tjdbQueryRunner, queryRunner.manager);

      //@ts-expect-error queryRunner has property transactionDepth which is not defined in type EntityManager
      if (!queryRunner?.transactionDepth || queryRunner.transactionDepth < 1) await queryRunner.release();
      //@ts-expect-error queryRunner has property transactionDepth which is not defined in type EntityManager
      if (!tjdbQueryRunner?.transactionDepth || tjdbQueryRunner.transactionDepth < 1) await tjdbQueryRunner.release();
      return { id: internalTable.id, table_name: tableName };
    } catch (err) {
      await queryRunner.rollbackTransaction();
      await tjdbQueryRunner.rollbackTransaction();
      // A caller's runner stays open: its own transaction still has to be rolled back.
      //@ts-expect-error queryRunner has property transactionDepth which is not defined in type EntityManager
      if (!queryRunner?.transactionDepth || queryRunner.transactionDepth < 1) await queryRunner.release();
      //@ts-expect-error queryRunner has property transactionDepth which is not defined in type EntityManager
      if (!tjdbQueryRunner?.transactionDepth || tjdbQueryRunner.transactionDepth < 1) await tjdbQueryRunner.release();
      if (err instanceof InvalidColumnDefinitionException) throw err;
      if (isTableNameViolation(err)) throw tableNameTaken(tableName);
      const referencedColumnInfoForError = Object.entries(referenced_tables_info).map(
        ([tableName, tableId]): { id: string; tableName: string } => {
          return {
            id: tableId as string,
            tableName: tableName,
          };
        }
      );

      throw new TooljetDatabaseError(
        err.message,
        {
          origin: 'create_table',
          internalTables: [...referencedColumnInfoForError],
        },
        err
      );
    }
  }

  /** The dummy row to build on, locked and looked at again: another request may have filled it meanwhile. */
  private async takeDummy(
    organizationId: string,
    tableId: string,
    manager: EntityManager,
    takesOwnId: boolean
  ): Promise<InternalTable> {
    await this.lockRegistryRow(tableId, manager);
    const dummy = await manager.findOne(InternalTable, { where: { id: tableId, organizationId, isDummy: true } });
    if (!dummy) throw new ConflictException('This table is no longer missing, retry');
    // On the default branch the first relation takes the table's id, which must be free to build on.
    if (takesOwnId) {
      const [{ oid }] = await this.tooljetDbManager.query(`SELECT to_regclass($1) AS oid`, [
        `"${findTenantSchema(organizationId)}"."${tableId}"`,
      ]);
      if (oid)
        throw new ConflictException(`A physical table is already stored under the id of ${dummy.co_relation_id}`);
    }
    return dummy;
  }

  /** No uuid minting: drop_table just resolves the table name to its relation. */
  protected async normalizeDropTable(organizationId: string, tableName: string) {
    const { internalTable, relation } = await this.resolveTable(organizationId, tableName, undefined);
    return { organizationId, internalTable, relation };
  }

  /** Held to commit by drop and rename, which both rewrite the registry name and the table's relations. */
  protected async lockRegistryRow(tableId: string, manager: EntityManager): Promise<void> {
    await lockRegistryRow(tableId, manager);
  }

  private async assertNoForeignKeyDependents(organizationId: string, relationIds: string[]): Promise<void> {
    const tables = await this.internalTableRepository.findForeignKeyDependents(
      organizationId,
      relationIds,
      this.tooljetDbManager
    );
    if (tables.length) {
      throw new BadRequestException(
        `Table can't be deleted, it has a foreign key referencing it from: ${tables
          .map((table) => table.name)
          .join(', ')}. Remove those foreign keys first.`
      );
    }
  }

  protected async applyDropTable(
    payload: { organizationId: string; internalTable: InternalTable },
    relations: InternalTableRelation[],
    connectionManagers: Record<string, EntityManager>
  ) {
    const { appManager, tjdbManager } = connectionManagers;
    const tenantSchema = findTenantSchema(payload.organizationId);

    // Two branches dropping at once would each still see the other's relations live.
    await this.lockRegistryRow(payload.internalTable.id, appManager);
    // Only the relations handed in: a replayed drop must leave the table's other environments and branches alone.
    await appManager.query(
      `UPDATE internal_table_relations SET dropped_at = now(), pull_unfinished = false WHERE id = ANY($1::uuid[])`,
      [relations.map((relation) => relation.id)]
    );

    for (const relation of relations) {
      // ifExist: a relation row can outlive its physical table (e.g. a failed baseline).
      await tjdbManager.queryRunner.dropTable(new Table({ schema: tenantSchema, name: relation.id }), true);

      // The relation row survives drop_table (it's the migration chain's anchor), but its physical
      // columns don't - clear configurations so it stops describing a table that no longer exists.
      relation.configurations = { columns: { column_names: {}, configurations: {} } };
      await appManager.save(relation);
    }

    await this.retireRegistryRow(payload.organizationId, payload.internalTable.id, appManager);
  }

  /**
   * Run after relations are dropped. The registry row is shared: it goes only when no branch has a live relation
   * left, and it gives up its name when the default branch no longer has one.
   */
  protected async retireRegistryRow(organizationId: string, tableId: string, manager: EntityManager): Promise<void> {
    const [table]: { table_name: string; default_branch_id: string; live: boolean; live_on_default: boolean }[] =
      await manager.query(
        `SELECT it.table_name, wb.id AS default_branch_id,
                COUNT(r.id) > 0 AS live, COUNT(r.id) FILTER (WHERE r.branch_id = wb.id) > 0 AS live_on_default
           FROM internal_tables it
           JOIN organization_git_sync_branches wb ON wb.organization_id = it.organization_id AND wb.is_default
           LEFT JOIN internal_table_relations r ON r.internal_table_id = it.id AND r.dropped_at IS NULL
          WHERE it.id = $1
          GROUP BY it.id, wb.id`,
        [tableId]
      );
    if (!table) throw new NotFoundException('Workspace has no default branch');

    if (!table.live) {
      await manager.softDelete(InternalTable, { id: tableId });
      return;
    }

    const suffix = offDefaultTableName('', tableId);
    if (table.live_on_default || table.table_name.endsWith(suffix)) return;

    const tableName = offDefaultTableName(table.table_name, tableId);
    await this.keepOldNameElsewhere(
      { id: tableId, organizationId, tableName: table.table_name },
      tableName,
      table.default_branch_id,
      manager
    );
    await manager.update(InternalTable, { id: tableId }, { tableName });
  }

  protected async dropTable(organizationId: string, params) {
    const { table_name: tableName } = params;
    await this.settleBeforeDrop(organizationId, tableName);
    const { internalTable, relation } = await this.normalizeDropTable(organizationId, tableName);

    // A promoted table owns one physical table per environment; the drop removes all of this branch's, so a
    // foreign key into any of them blocks it. Same check the /dependents route reports as a soft
    // warning. The migration itself is still recorded against `relation` (development).
    const relationIds = await this.internalTableRepository.findRelationIds(organizationId, internalTable.id);
    const { count: dependentCount } = await this.internalTableRepository.findDependents(
      internalTable.id,
      organizationId
    );

    if (dependentCount) {
      throw new BadRequestException(
        `Table can't be deleted, ${dependentCount} resource${dependentCount === 1 ? '' : 's'} ${
          dependentCount === 1 ? 'depends' : 'depend'
        } on this table. Remove those references first.`
      );
    }
    await this.assertNoForeignKeyDependents(organizationId, relationIds);

    const migration = await this.migrationRecorderService.record(
      { action: 'drop_table', request: params },
      internalTable,
      relation
    );

    const queryRunner = this.manager.connection.createQueryRunner();
    const tjdbQueryRunner = this.tooljetDbManager.connection.createQueryRunner();

    await queryRunner.connect();
    await tjdbQueryRunner.connect();

    await queryRunner.startTransaction();
    await tjdbQueryRunner.startTransaction();

    try {
      // Read again under the lock: a promote may have added a relation since the checks above.
      await this.lockRegistryRow(internalTable.id, queryRunner.manager);
      const currentIds = await this.internalTableRepository.findRelationIds(
        organizationId,
        internalTable.id,
        queryRunner.manager
      );
      // SQL may have been recorded since the check above, and before this lock: the drop has to stay the last line.
      await this.settleBeforeDrop(organizationId, tableName);
      const recordedSince = await queryRunner.manager.query(
        `SELECT 1 FROM internal_table_migrations m
           JOIN internal_table_migration_applications a ON a.migration_id = m.id
          WHERE m.internal_table_id = $1 AND m.kind = 'raw_sql' AND m.sequence >= $2 AND a.relation_id = ANY($3::uuid[])
          LIMIT 1`,
        [internalTable.id, migration.sequence, currentIds]
      );
      if (recordedSince.length) {
        throw new ConflictException('The table was changed while it was being dropped. Drop it again.');
      }
      await this.assertNoForeignKeyDependents(
        organizationId,
        currentIds.filter((id) => !relationIds.includes(id))
      );
      const otherRelations = await queryRunner.manager.findBy(InternalTableRelation, {
        id: In(currentIds.filter((id) => id !== relation.id)),
      });

      // New SQL of unknown outcome goes with the table: it is in no other history.
      await this.migrationRecorderService.discardUnsettledRawSql(
        internalTable.id,
        [relation.id, ...otherRelations.map(({ id }) => id)],
        queryRunner.manager
      );

      await this.applyDropTable({ organizationId, internalTable }, [relation, ...otherRelations], {
        appManager: queryRunner.manager,
        tjdbManager: tjdbQueryRunner.manager,
      });

      // confirm() runs BEFORE commit - see the identical comment in create_table above.
      await this.migrationRecorderService.confirm(migration, relation, tjdbQueryRunner);
      await queryRunner.commitTransaction();
      await tjdbQueryRunner.commitTransaction();
      // The id, not the name: the drop may have renamed the registry row.
      return internalTable.id;
    } catch (err) {
      // Once the app commit is through, the drop is recorded and applied there: only unfinished work is undone.
      if (queryRunner.isTransactionActive) {
        await this.migrationRecorderService.discard(migration, relation);
        await queryRunner.rollbackTransaction();
      }
      if (tjdbQueryRunner.isTransactionActive) await tjdbQueryRunner.rollbackTransaction().catch(() => undefined);
      if (err instanceof BadRequestException || err instanceof ConflictException) throw err;
      throw new TooljetDatabaseError(
        err.message,
        {
          origin: 'drop_table',
          // Raw Postgres error text names the physical relation, not the logical table - key on
          // relation.id so the translation actually matches what the driver reported.
          internalTables: [{ id: relation.id, tableName: internalTable.tableName }],
        },
        err
      );
    } finally {
      await this.tooljetDbManager.query("NOTIFY pgrst, 'reload schema'");
      await queryRunner.release();
      await tjdbQueryRunner.release();
    }
  }

  /**
   * Deletes what a pulled drop left above development on this branch. Git already has the drop, so nothing is
   * recorded or pushed. Every check reads under the registry lock: a pull may be bringing the table back.
   */
  async dropLeftoverTable(organizationId: string, tableId: string): Promise<void> {
    // Nested so the app database commits first, as a drop does: a live relation never outlives its physical table.
    const inBothDatabases = (run: (managers: Record<string, EntityManager>) => Promise<void>) =>
      this.tooljetDbManager.transaction((tjdbManager) =>
        this.manager.transaction((appManager) => run({ appManager, tjdbManager }))
      );

    await inBothDatabases(async ({ appManager, tjdbManager }) => {
      await this.lockRegistryRow(tableId, appManager);
      const internalTable = await appManager.findOne(InternalTable, { where: { id: tableId, organizationId } });
      if (!internalTable) throw new NotFoundException('Table not found');

      const branch = await resolveTjdbBranch(appManager, organizationId);
      const development = await appManager.findOneOrFail(AppEnvironment, { where: { organizationId, priority: 1 } });
      const all = await appManager.findBy(InternalTableRelation, { internalTableId: tableId, branchId: branch.id });
      const live = all.filter((relation) => !relation.droppedAt);
      const isDroppedInGit = all.some(
        (relation) => relation.environmentId === development.id && relation.droppedAt && relation.droppedInGit
      );
      if (!isDroppedInGit || !live.length) {
        throw new BadRequestException('Only a table that was dropped in git can be deleted this way');
      }

      const { count } = await this.internalTableRepository.findDependents(tableId, organizationId);
      if (count) {
        throw new BadRequestException(
          `Table can't be deleted, ${count} resource${count === 1 ? ' depends' : 's depend'} on this table. ` +
            'Remove those references first.'
        );
      }
      await this.assertNoForeignKeyDependents(
        organizationId,
        live.map((relation) => relation.id)
      );

      await this.applyDropTable({ organizationId, internalTable }, live, { appManager, tjdbManager });
    });
    await this.tooljetDbManager.query("NOTIFY pgrst, 'reload schema'");
  }

  /**
   * Builds the column diff (insert/update/delete) and resolves a uuid for every column in it: read
   * from the source relation's own column_names for edits and deletes, minted fresh for inserts.
   * The rename trap: an updated column's uuid is read here, from the relation normalize resolved -
   * apply() must use this uuid as-is and never re-index into whatever relation it is handed by name.
   */
  protected async normalizeEditTable(organizationId: string, params, appManager: EntityManager) {
    const { table_name: tableName } = params;
    const { internalTable, relation } = await this.resolveTable(organizationId, tableName, undefined, appManager);

    // Uuids are resolved against the relation normalize just read - the source of the request -
    // never against whatever relation apply() ends up pointed at.
    const sourceColumnNames = relation.configurations.columns.column_names;
    const diff = this.buildEditTableColumnDiff(params, sourceColumnNames, () => uuidv4());

    return {
      organizationId,
      internalTable,
      relation,
      ...diff,
      newTableName: params.new_table_name,
    };
  }

  /**
   * Pure column-diff builder shared by the live edit_table path and replay: which columns to
   * insert/update/delete, and every one of their uuids. `sourceColumnNames` is where an
   * update/delete's uuid is read from - the live path's relation.configurations at request time,
   * replay's prior-migration resulting_schema. `mintColumnUuid` is the one seam that differs
   * between them: uuidv4() live, a read from this migration's own resulting_schema on replay - the
   * only place in this function identity is created rather than looked up.
   */
  protected buildEditTableColumnDiff(
    params: { columns: any[] },
    sourceColumnNames: Record<string, string>,
    mintColumnUuid: (columnName: string) => string
  ) {
    const { columns } = params;
    const updatedPrimaryKeys = [];
    const columnstoBeUpdated = [];
    const columnsToBeInserted = [];
    const columnsToBeDeleted = [];
    const columnConfigurationMap = {};

    columns.forEach((column) => {
      const { new_column = {} } = column;
      columnConfigurationMap[new_column.column_name] = new_column?.configurations || {};
    });

    columns.forEach((column) => {
      const { old_column = {}, new_column = {} } = column;

      // Filter Primary Key column
      if (!isEmpty(new_column) && new_column?.constraints_type.is_primary_key) {
        updatedPrimaryKeys.push(
          new TableColumn({
            name: new_column.column_name,
            type: new_column.data_type,
          })
        );
      }

      // Columns to be deleted
      if (!isEmpty(old_column) && isEmpty(new_column)) {
        if (old_column.column_name) columnsToBeDeleted.push(old_column.column_name);
      }

      // New columns to be inserted
      if (isEmpty(old_column) && !isEmpty(new_column)) {
        const is_primary_key_column = new_column?.constraints_type.is_primary_key || false;
        columnsToBeInserted.push(
          new TableColumn({
            name: new_column.column_name,
            type: new_column.data_type,
            ...(new_column?.column_default &&
              new_column.data_type !== 'serial' && {
                default:
                  new_column.data_type === 'character varying'
                    ? this.addQuotesIfString(new_column.column_default)
                    : new_column.column_default,
              }),
            isNullable: !new_column?.constraints_type.is_not_null,
            isUnique: new_column?.constraints_type.is_unique && !is_primary_key_column ? true : false,
            isPrimary: new_column?.constraints_type.is_primary_key || false,
          })
        );

        // To Sync with Other States - Adding it to the Update Array as well
        columnstoBeUpdated.push({
          oldColumn: new TableColumn({
            name: new_column.column_name,
            type: new_column.data_type,
            ...(new_column?.column_default &&
              new_column.data_type !== 'serial' && {
                default:
                  new_column.data_type === 'character varying'
                    ? this.addQuotesIfString(new_column.column_default)
                    : new_column.column_default,
              }),
            isNullable: !new_column?.constraints_type.is_not_null,
            isUnique: new_column?.constraints_type.is_unique && !is_primary_key_column ? true : false,
            isPrimary: new_column?.constraints_type.is_primary_key || false,
          }),
          newColumn: new TableColumn({
            name: new_column.column_name,
            type: new_column.data_type,
            ...(new_column?.column_default &&
              new_column.data_type !== 'serial' && {
                default:
                  new_column.data_type === 'character varying'
                    ? this.addQuotesIfString(new_column.column_default)
                    : new_column.column_default,
              }),
            isNullable: !new_column?.constraints_type.is_not_null,
            isUnique: new_column?.constraints_type.is_unique && !is_primary_key_column ? true : false,
            isPrimary: new_column?.constraints_type.is_primary_key || false,
          }),
        });
      }

      // Columns to be updated
      if (!isEmpty(old_column) && !isEmpty(new_column)) {
        const is_primary_key_column = new_column?.constraints_type.is_primary_key || false;
        columnstoBeUpdated.push({
          oldColumn: new TableColumn({
            name: old_column.column_name,
            type: old_column.data_type,
            ...(old_column?.column_default &&
              old_column.data_type !== 'serial' && {
                default:
                  old_column.data_type === 'character varying'
                    ? this.addQuotesIfString(old_column.column_default)
                    : old_column.column_default,
              }),
            isNullable: !old_column?.constraints_type.is_not_null,
            isUnique: old_column?.constraints_type.is_unique,
            isPrimary: old_column?.constraints_type.is_primary_key || false,
          }),
          newColumn: new TableColumn({
            name: new_column.column_name,
            type: new_column.data_type,
            ...(new_column?.column_default &&
              new_column.data_type !== 'serial' && {
                default:
                  new_column.data_type === 'character varying'
                    ? this.addQuotesIfString(new_column.column_default)
                    : new_column.column_default,
              }),
            isNullable: !new_column?.constraints_type.is_not_null,
            isUnique: new_column?.constraints_type.is_unique && !is_primary_key_column ? true : false,
            isPrimary: new_column?.constraints_type.is_primary_key || false,
          }),
        });
      }
    });

    const columnUuidPatches = [];
    columnstoBeUpdated.forEach((column) => {
      const { newColumn, oldColumn } = column;
      const columnUuid = sourceColumnNames[oldColumn.name];
      if (columnUuid) {
        columnUuidPatches.push({
          oldName: oldColumn.name,
          newName: newColumn.name,
          uuid: columnUuid,
          typeChanged: newColumn.type !== oldColumn.type,
          configurations: columnConfigurationMap[newColumn.name],
        });
      }
    });

    const deletedColumns = columnsToBeDeleted.map((name) => ({ name, uuid: sourceColumnNames[name] }));

    const insertedColumns = columnsToBeInserted.map((column) => ({
      name: column.name,
      uuid: mintColumnUuid(column.name),
      configurations: columnConfigurationMap[column.name],
    }));

    return {
      updatedPrimaryKeys,
      columnsToBeDeleted,
      columnsToBeInserted,
      columnstoBeUpdated,
      columnUuidPatches,
      deletedColumns,
      insertedColumns,
    };
  }

  /** Physical DDL for edit_table plus the relation's configurations write, keyed by the payload's uuids. */
  protected async applyEditTable(
    payload,
    relation: InternalTableRelation,
    connectionManagers: Record<string, EntityManager>
  ) {
    const { appManager, tjdbManager } = connectionManagers;
    const tjdbQueryRunner = tjdbManager.queryRunner;
    const tenantSchema = findTenantSchema(payload.organizationId);
    const physicalName = concatSchemaAndTableName(tenantSchema, relation.id);

    await assertExistingNames(tjdbQueryRunner, tenantSchema, relation.id);
    const columnNames = relation.configurations.columns.column_names;
    const columnConfigurations = relation.configurations.columns.configurations;

    payload.columnUuidPatches.forEach(({ oldName, newName, uuid, typeChanged, configurations }) => {
      columnNames[newName] = uuid;
      if (typeChanged) columnConfigurations[uuid] = {};
      columnConfigurations[uuid] = { ...columnConfigurations[uuid], ...configurations };
      if (oldName !== newName) delete columnNames[oldName];
    });

    payload.deletedColumns.forEach(({ name, uuid }) => {
      delete columnNames[name];
      delete columnConfigurations[uuid];
    });

    payload.insertedColumns.forEach(({ name, uuid, configurations }) => {
      columnNames[name] = uuid;
      columnConfigurations[uuid] = configurations;
    });

    relation.configurations = {
      columns: { column_names: columnNames, configurations: columnConfigurations },
    };
    await appManager.save(relation);

    payload.columnsToBeInserted.forEach((column) => assertColumnDefinition(column, tenantSchema));
    payload.columnstoBeUpdated.forEach(({ oldColumn, newColumn }) => {
      assertColumnDefinition({ name: oldColumn.name, type: oldColumn.type, default: undefined }, tenantSchema);
      // TypeORM writes no DEFAULT clause for a column whose type and default stay as they were.
      const keepsDefault = oldColumn.type === newColumn.type && oldColumn.default === newColumn.default;
      assertColumnDefinition(
        { name: newColumn.name, type: newColumn.type, default: keepsDefault ? undefined : newColumn.default },
        tenantSchema
      );
    });

    if (!isEmpty(payload.columnsToBeDeleted))
      await tjdbQueryRunner.dropColumns(physicalName, payload.columnsToBeDeleted);
    if (!isEmpty(payload.columnsToBeInserted))
      await tjdbQueryRunner.addColumns(physicalName, payload.columnsToBeInserted);
    if (!isEmpty(payload.columnstoBeUpdated))
      await tjdbQueryRunner.changeColumns(physicalName, payload.columnstoBeUpdated);
  }

  /**
   * Run before the registry name changes. The default branch's higher environments keep the old name until a rename
   * is promoted to them, and other branches that went by the registry name keep it as their own.
   */
  private async keepOldNameElsewhere(
    table: Pick<InternalTable, 'id' | 'organizationId' | 'tableName'>,
    newName: string,
    defaultBranchId: string,
    manager: EntityManager
  ): Promise<void> {
    await this.releaseStalePins(table.organizationId, [table.tableName], manager);
    await manager.query(
      `UPDATE internal_table_relations r
          SET table_name = CASE WHEN r.branch_id = $4 THEN NULLIF(COALESCE(r.table_name, $2), $3)
                                ELSE COALESCE(r.table_name, $2) END
         FROM app_environments e
        WHERE e.id = r.environment_id AND r.internal_table_id = $1 AND r.dropped_at IS NULL
          AND (r.branch_id <> $4 OR e.priority > 1)`,
      [table.id, table.tableName, newName, defaultBranchId]
    );
  }

  protected async editTable(organizationId: string, params) {
    await this.settleBeforeChange(organizationId, params.table_name);

    const queryRunner = this.manager.connection.createQueryRunner();
    await queryRunner.connect();
    await queryRunner.startTransaction();

    const tjdbQueryRunner = this.tooljetDbManager.connection.createQueryRunner();
    await tjdbQueryRunner.connect();
    await tjdbQueryRunner.startTransaction();

    // Resolved inside the transaction (queryRunner.manager), same manager the original code used
    // for its own getRelation call - reading the relation outside the transaction here would be a
    // read-your-own-writes hazard for any future write this handler makes before this point.
    let internalTable: InternalTable;
    let relation: InternalTableRelation;
    let migration: InternalTableMigration;
    try {
      const payload = await this.normalizeEditTable(organizationId, params, queryRunner.manager);
      internalTable = payload.internalTable;
      relation = payload.relation;
      if (isEmpty(payload.updatedPrimaryKeys)) throw new BadRequestException('Primary key is mandatory');

      // ToolJet Database commits before the app database here: a copy of the table must not read in between.
      await this.lockRegistryRow(internalTable.id, queryRunner.manager);
      // A rename writes the registry name and relations a drop writes too: it may have gone while we waited.
      if (payload.newTableName) {
        const live = await queryRunner.manager.findOneBy(InternalTableRelation, {
          id: relation.id,
          droppedAt: IsNull(),
        });
        if (!live) throw new NotFoundException('Table not found: ' + internalTable.tableName);
      }

      migration = await this.migrationRecorderService.record(
        { action: 'edit_table', request: params },
        internalTable,
        relation
      );

      await this.applyEditTable(payload, relation, {
        appManager: queryRunner.manager,
        tjdbManager: tjdbQueryRunner.manager,
      });

      if (payload.newTableName) {
        const { newTableName } = payload;
        if (await this.findTableByName(organizationId, newTableName, undefined, queryRunner.manager)) {
          throw new BadRequestException('Table name already exists: ' + newTableName);
        }
        // Off the default branch a rename is that branch's alone: the registry row is shared.
        const branch = await resolveTjdbBranch(queryRunner.manager, organizationId);
        await this.renameOnBranch(internalTable, newTableName, relation.id, branch, queryRunner.manager);
      }

      // confirm() runs BEFORE commit - see the identical comment in create_table above.
      await this.migrationRecorderService.confirm(migration, relation, tjdbQueryRunner);
      await tjdbQueryRunner.commitTransaction();
      await queryRunner.commitTransaction();
      await this.tooljetDbManager.query("NOTIFY pgrst, 'reload schema'");
      await tjdbQueryRunner.release();
      await queryRunner.release();
    } catch (error) {
      if (migration) await this.migrationRecorderService.discard(migration, relation);
      await tjdbQueryRunner.rollbackTransaction();
      await queryRunner.rollbackTransaction();
      await tjdbQueryRunner.release();
      await queryRunner.release();

      // resolveTable's "not found" is not a QueryFailedError - TooljetDatabaseError's constructor
      // assumes one (it indexes error.driverError) and would crash on the wrap instead of
      // surfacing the real "not found" message.
      if (error instanceof NotFoundException || error instanceof InvalidColumnDefinitionException) throw error;
      if (isTableNameViolation(error)) throw tableNameTaken(params.new_table_name);

      // Raw Postgres error text names the physical relation, not the logical table - key on
      // relation.id so the translation actually matches what the driver reported.
      throw new TooljetDatabaseError(
        error.message,
        { origin: 'edit_table', internalTables: [{ id: relation.id, tableName: internalTable.tableName }] },
        error
      );
    }
  }

  /**
   * Mints a uuid for the new column and converts add_column's embedded foreign_keys (referenced by
   * display name) into co_relation_id-keyed FkSpecs - the same conversion create_table does.
   */
  protected async normalizeAddColumn(organizationId: string, params, appManager: EntityManager) {
    const { table_name: tableName, column, foreign_keys = [] } = params;
    const { internalTable, relation } = await this.resolveTable(organizationId, tableName, undefined, appManager);

    const columnUuid = uuidv4();
    const foreignKeys = await this.resolveForeignKeyCoRelationIds(foreign_keys, organizationId, appManager);

    return { organizationId, internalTable, relation, column, columnUuid, foreignKeys };
  }

  protected async applyAddColumn(
    payload: {
      organizationId: string;
      column: TooljetDatabaseColumn & { configurations?: Record<string, unknown> };
      columnUuid: string;
      foreignKeys: FkSpec[];
    },
    relation: InternalTableRelation,
    connectionManagers: Record<string, EntityManager>
  ) {
    const { appManager, tjdbManager } = connectionManagers;
    const tjdbQueryRunner = tjdbManager.queryRunner;
    const tenantSchema = findTenantSchema(payload.organizationId);
    const physicalName = concatSchemaAndTableName(tenantSchema, relation.id);
    const { column, columnUuid, foreignKeys } = payload;

    await assertExistingNames(tjdbQueryRunner, tenantSchema, relation.id);
    const columnNames = relation.configurations.columns.column_names;
    const columnConfigurations = relation.configurations.columns.configurations;
    columnNames[column['column_name']] = columnUuid;
    columnConfigurations[columnUuid] = column?.configurations || {};
    relation.configurations = {
      columns: {
        column_names: columnNames,
        configurations: columnConfigurations,
      },
    };

    await appManager.save(relation);

    const newColumn = new TableColumn({
      name: column['column_name'],
      type: column['data_type'],
      ...(column['column_default'] && {
        default:
          column['data_type'] === 'character varying'
            ? this.addQuotesIfString(column['column_default'])
            : column['column_default'],
      }),
      isNullable: !column?.constraints_type.is_not_null || false,
      isUnique: column?.constraints_type.is_unique || false,
      ...(column?.constraints_type.is_primary_key && { isPrimary: true }),
    });
    assertColumnDefinition(newColumn, tenantSchema);
    await tjdbQueryRunner.addColumn(physicalName, newColumn);

    if (foreignKeys.length) {
      const foreignKeyDetails = await this.resolveForeignKeyDetailsForApply(
        foreignKeys,
        payload.organizationId,
        relation,
        tenantSchema,
        appManager
      );
      const tableForeignKeys = foreignKeyDetails.map((detail) => new TableForeignKey({ ...detail }));
      tableForeignKeys.forEach(assertForeignKeyDefinition);
      await tjdbQueryRunner.createForeignKeys(physicalName, tableForeignKeys);
    }
  }

  protected async addColumn(organizationId: string, params) {
    const { foreign_keys } = params;
    await this.settleBeforeChange(organizationId, params.table_name);

    let referenced_tables_info = {};
    if (foreign_keys.length) {
      const referenced_table_list = foreign_keys.map((foreign_key) => foreign_key.referenced_table_name);
      referenced_tables_info = await this.fetchAndCheckIfValidForeignKeyTables(
        referenced_table_list,
        organizationId,
        'TABLENAME'
      );
    }

    const isFKfromCompositePK = await this.checkIfForeignKeyReferencedColumnsAreFromCompositePrimaryKey(
      foreign_keys,
      organizationId
    );

    if (isFKfromCompositePK)
      throw new ConflictException(
        'Foreign key cannot be created as the referenced column is in the composite primary key.'
      );

    const tjdbQueryRunnner = this.tooljetDbManager.connection.createQueryRunner();
    await tjdbQueryRunnner.connect();
    await tjdbQueryRunnner.startTransaction();

    const queryRunner = this.manager.connection.createQueryRunner();
    await queryRunner.connect();
    await queryRunner.startTransaction();

    // Resolved inside the transaction (queryRunner.manager), same manager the original code used
    // for its own getRelation call - reading the relation outside the transaction here would be a
    // read-your-own-writes hazard for any future write this handler makes before this point.
    let internalTable: InternalTable;
    let relation: InternalTableRelation;
    let migration: InternalTableMigration;
    try {
      const payload = await this.normalizeAddColumn(organizationId, params, queryRunner.manager);
      internalTable = payload.internalTable;
      relation = payload.relation;

      migration = await this.migrationRecorderService.record(
        { action: 'add_column', request: params },
        internalTable,
        relation
      );

      await this.applyAddColumn(payload, relation, {
        appManager: queryRunner.manager,
        tjdbManager: tjdbQueryRunnner.manager,
      });

      // confirm() runs BEFORE commit - see the identical comment in create_table above.
      await this.migrationRecorderService.confirm(migration, relation, tjdbQueryRunnner);
      await queryRunner.commitTransaction();
      await tjdbQueryRunnner.commitTransaction();
      await this.tooljetDbManager.query("NOTIFY pgrst, 'reload schema'");
      await queryRunner.release();
      await tjdbQueryRunnner.release();
    } catch (err) {
      if (migration) await this.migrationRecorderService.discard(migration, relation);
      await tjdbQueryRunnner.rollbackTransaction();
      await tjdbQueryRunnner.release();
      await queryRunner.rollbackTransaction();
      await queryRunner.release();

      // resolveTable's "not found" is not a QueryFailedError - TooljetDatabaseError's constructor
      // assumes one (it indexes error.driverError) and would crash on the wrap instead of
      // surfacing the real "not found" message.
      if (err instanceof NotFoundException || err instanceof InvalidColumnDefinitionException) throw err;

      const referencedColumnInfoForError = Object.entries(referenced_tables_info).map(
        ([tableName, tableId]): { id: string; tableName: string } => {
          return {
            id: tableId as string,
            tableName: tableName,
          };
        }
      );

      throw new TooljetDatabaseError(
        err.message,
        {
          origin: 'add_column',
          // Raw Postgres error text names the physical relation, not the logical table - key on
          // relation.id so the translation actually matches what the driver reported.
          internalTables: [{ id: relation.id, tableName: internalTable.tableName }, ...referencedColumnInfoForError],
        },
        err
      );
    }
  }

  /** Reads the uuid of the column being dropped from the source relation; mints nothing. */
  protected async normalizeDropColumn(organizationId: string, params, appManager: EntityManager) {
    const { table_name: tableName, column } = params;
    const { internalTable, relation } = await this.resolveTable(organizationId, tableName, undefined, appManager);
    const columnName = column['column_name'];
    const columnUuid = relation.configurations.columns.column_names[columnName];

    return { organizationId, internalTable, relation, columnName, columnUuid };
  }

  protected async applyDropColumn(
    payload: { organizationId: string; columnName: string; columnUuid: string },
    relation: InternalTableRelation,
    connectionManagers: Record<string, EntityManager>
  ) {
    const { appManager, tjdbManager } = connectionManagers;
    const physicalName = concatSchemaAndTableName(findTenantSchema(payload.organizationId), relation.id);

    await assertExistingNames(tjdbManager.queryRunner, findTenantSchema(payload.organizationId), relation.id);
    const columnNames = relation.configurations.columns.column_names;
    const columnConfigurations = relation.configurations.columns.configurations;
    delete columnNames[payload.columnName];
    delete columnConfigurations[payload.columnUuid];
    relation.configurations = {
      columns: {
        column_names: columnNames,
        configurations: columnConfigurations,
      },
    };
    await appManager.save(relation);

    return await tjdbManager.queryRunner.dropColumn(physicalName, payload.columnName);
  }

  protected async dropColumn(organizationId: string, params) {
    await this.settleBeforeChange(organizationId, params.table_name);

    const tjdbQueryRunnner = this.tooljetDbManager.connection.createQueryRunner();
    const queryRunner = this.manager.connection.createQueryRunner();

    await tjdbQueryRunnner.connect();
    await queryRunner.connect();

    await queryRunner.startTransaction();
    await tjdbQueryRunnner.startTransaction();

    // Resolved inside the transaction (queryRunner.manager), same manager the original code used
    // for its own getRelation call - reading the relation outside the transaction here would be a
    // read-your-own-writes hazard for any future write this handler makes before this point.
    let internalTable: InternalTable;
    let relation: InternalTableRelation;
    let migration: InternalTableMigration;
    try {
      const payload = await this.normalizeDropColumn(organizationId, params, queryRunner.manager);
      internalTable = payload.internalTable;
      relation = payload.relation;
      // ToolJet Database commits before the app database here: a copy of the table must not read in between.
      await this.lockRegistryRow(internalTable.id, queryRunner.manager);

      migration = await this.migrationRecorderService.record(
        { action: 'drop_column', request: params },
        internalTable,
        relation
      );

      const result = await this.applyDropColumn(payload, relation, {
        appManager: queryRunner.manager,
        tjdbManager: tjdbQueryRunnner.manager,
      });

      // confirm() runs BEFORE commit - see the identical comment in create_table above.
      await this.migrationRecorderService.confirm(migration, relation, tjdbQueryRunnner);
      await tjdbQueryRunnner.commitTransaction();
      await queryRunner.commitTransaction();
      await this.tooljetDbManager.query("NOTIFY pgrst, 'reload schema'");

      return result;
    } catch (error) {
      if (migration) await this.migrationRecorderService.discard(migration, relation);
      await tjdbQueryRunnner.rollbackTransaction();
      await queryRunner.rollbackTransaction();

      // resolveTable's "not found" is not a QueryFailedError - TooljetDatabaseError's constructor
      // assumes one (it indexes error.driverError) and would crash on the wrap instead of
      // surfacing the real "not found" message.
      if (error instanceof NotFoundException || error instanceof InvalidColumnDefinitionException) throw error;

      // Raw Postgres error text names the physical relation, not the logical table - key on
      // relation.id so the translation actually matches what the driver reported.
      throw new TooljetDatabaseError(
        error.message,
        { origin: 'drop_column', internalTables: [{ id: relation.id, tableName: internalTable.tableName }] },
        error
      );
    } finally {
      await queryRunner.release();
      await tjdbQueryRunnner.release();
    }
  }

  async getTablesLimit(organizationId: string) {
    const licenseTerms = await this.licenseTermsService.getLicenseTerms(
      [LICENSE_FIELD.TABLE_COUNT, LICENSE_FIELD.STATUS],
      organizationId
    );
    if (licenseTerms[LICENSE_FIELD.TABLE_COUNT] === LICENSE_LIMIT.UNLIMITED) {
      return {
        tablesCount: generatePayloadForLimits(
          0,
          licenseTerms[LICENSE_FIELD.TABLE_COUNT],
          licenseTerms[LICENSE_FIELD.STATUS],
          LICENSE_LIMITS_LABEL.TABLES
        ),
      };
    }
    const edition: TOOLJET_EDITIONS = getTooljetEdition() as TOOLJET_EDITIONS;
    const tableCount =
      edition === TOOLJET_EDITIONS.Cloud
        ? await this.manager
            .createQueryBuilder(InternalTable, 'internal_table')
            .where('internal_table.organizationId = :organizationId', { organizationId })
            .andWhere('internal_table.isDummy = false')
            .getCount()
        : await this.manager
            .createQueryBuilder(InternalTable, 'internal_table')
            .where('internal_table.isDummy = false')
            .getCount();
    return {
      tablesCount: generatePayloadForLimits(
        tableCount,
        licenseTerms[LICENSE_FIELD.TABLE_COUNT],
        licenseTerms[LICENSE_FIELD.STATUS],
        LICENSE_LIMITS_LABEL.TABLES
      ),
    };
  }

  // Rows across every environment's relation of every live table: each relation is its own
  // physical table, named by relation id (never the logical table id), in its workspace's tenant
  // schema. `ownSchemaQuery` counts the caller's own schema - pass a transaction's runner so its
  // uncommitted inserts are included. Other workspaces (self-hosted counts instance-wide) always go
  // through the admin connection: a tenant role can't read another workspace's schema.
  async getRowsCount(
    organizationId: string,
    ownSchemaQuery: (sql: string, params?: unknown[]) => Promise<any> = (sql, params) =>
      this.tooljetDbManager.query(sql, params)
  ): Promise<number> {
    const edition: TOOLJET_EDITIONS = getTooljetEdition() as TOOLJET_EDITIONS;
    const relationsQuery = this.manager
      .createQueryBuilder(InternalTableRelation, 'relation')
      // Soft-deleted tables aren't counted; an entity-class join doesn't add that filter by itself.
      .innerJoin(
        InternalTable,
        'internal_table',
        'internal_table.id = relation.internalTableId AND internal_table.deletedAt IS NULL'
      )
      .select(['relation.id AS "relationId"', 'internal_table.organizationId AS "organizationId"'])
      // Every branch counts towards the limit; a dropped relation has no physical table left.
      .where('relation.droppedAt IS NULL');
    if (edition === TOOLJET_EDITIONS.Cloud) {
      relationsQuery.andWhere('internal_table.organizationId = :organizationId', { organizationId });
    }
    const relations: { relationId: string; organizationId: string }[] = await relationsQuery.getRawMany();

    const ownSchema = findTenantSchema(organizationId);
    const tablesBySchema = new Map<string, string[]>();
    for (const { relationId, organizationId: relationOrgId } of relations) {
      const schema = findTenantSchema(relationOrgId);
      tablesBySchema.set(schema, [...(tablesBySchema.get(schema) ?? []), relationId]);
    }
    const ownTables = tablesBySchema.get(ownSchema) ?? [];
    tablesBySchema.delete(ownSchema);
    const adminQuery = (sql: string, params?: unknown[]) => this.tooljetDbManager.query(sql, params);

    const [ownCount, otherCount] = await Promise.all([
      countRelationRows(ownSchemaQuery, new Map(ownTables.length ? [[ownSchema, ownTables]] : [])),
      countRelationRows(adminQuery, tablesBySchema),
    ]);
    return ownCount + otherCount;
  }

  // Infinity when unlimited; otherwise how many more rows this org can add across all TJDB tables.
  async getRemainingRowCapacity(organizationId: string): Promise<number> {
    const rowLimit = await this.licenseTermsService.getLicenseTerms(LICENSE_FIELD.TJDB_ROW_COUNT, organizationId);
    if (rowLimit === LICENSE_LIMIT.UNLIMITED) return Infinity;
    return rowLimit - (await this.getRowsCount(organizationId));
  }

  async isRowLimitReached(organizationId: string): Promise<boolean> {
    return (await this.getRemainingRowCapacity(organizationId)) <= 0;
  }

  // For callers that already know the row count to check (e.g. a post-insert total computed
  // inside a transaction, which this org's cached/committed count wouldn't reflect yet).
  async isRowCountOverLimit(organizationId: string, rowCount: number): Promise<boolean> {
    const rowLimit = await this.licenseTermsService.getLicenseTerms(LICENSE_FIELD.TJDB_ROW_COUNT, organizationId);
    if (rowLimit === LICENSE_LIMIT.UNLIMITED) return false;
    return rowCount > rowLimit;
  }

  async getRowsLimit(organizationId: string) {
    const licenseTerms = await this.licenseTermsService.getLicenseTerms(
      [LICENSE_FIELD.TJDB_ROW_COUNT, LICENSE_FIELD.STATUS],
      organizationId
    );
    if (licenseTerms[LICENSE_FIELD.TJDB_ROW_COUNT] === LICENSE_LIMIT.UNLIMITED) {
      return {
        rowsCount: generatePayloadForLimits(
          0,
          licenseTerms[LICENSE_FIELD.TJDB_ROW_COUNT],
          licenseTerms[LICENSE_FIELD.STATUS],
          LICENSE_LIMITS_LABEL.ROWS
        ),
      };
    }
    const rowCount = await this.getRowsCount(organizationId);
    return {
      rowsCount: generatePayloadForLimits(
        rowCount,
        licenseTerms[LICENSE_FIELD.TJDB_ROW_COUNT],
        licenseTerms[LICENSE_FIELD.STATUS],
        LICENSE_LIMITS_LABEL.ROWS
      ),
    };
  }

  protected async joinTable(organizationId: string, params: Record<string, any>) {
    const { joinQueryJson: rawJoinQueryJson, environmentId } = params;
    if (!Object.keys(rawJoinQueryJson).length) throw new BadRequestException("Input can't be empty");
    const joinQueryJson = this.normalizeJoinQueryJsonToNewFormat(rawJoinQueryJson);

    // Known over-privileged fallback: TOOLJET_DB_USER can reach every workspace's schema. The
    // from/join table references reaching this query ARE validated against the caller's
    // workspace above; this is about the DB *role* used, not an unvalidated identifier. Left
    // as-is pending a workspace-scoped connection for the SQL-mode-disabled case — do not
    // remove without one.
    const tjdbTenantConfigs = isSQLModeDisabled()
      ? {
          pgUser: this.configService.get<string>('TOOLJET_DB_USER'),
          pgPassword: this.configService.get<string>('TOOLJET_DB_PASS'),
        }
      : await this.manager.findOne(OrganizationTjdbConfigurations, {
          where: { organizationId },
        });

    if (!tjdbTenantConfigs) throw new NotFoundException(`Tooljet database schema configuration doesn't exists`);

    // Gathering tables used, from Join coditions
    const tableSet = new Set();
    // The from-table reaches buildJoinQuery's .from() unvalidated otherwise, so it must join the rest here.
    if (joinQueryJson?.from?.name) tableSet.add(joinQueryJson.from.name);
    const joinOptions = joinQueryJson?.['joins'];
    (joinOptions || []).forEach((join) => {
      const { table, conditions } = join;
      tableSet.add(table);
      conditions?.conditionsList?.forEach((condition) => {
        const { leftField, rightField } = condition;
        if (leftField?.table) {
          tableSet.add(leftField?.table);
        }
        if (rightField?.table) {
          tableSet.add(rightField?.table);
        }
      });
    });

    const tables = [...tableSet].map((tableId: string) => ({
      name: tableId,
      type: 'Table',
    }));

    if (!tables?.length) throw new BadRequestException('Tables are not chosen');

    const tableIdList: Array<string> = tables
      .filter((table) => table.type === 'Table' && !isEmpty(table.name))
      .map((filteredTable) => filteredTable.name);

    const joinedTables = await this.findOrFailInternalTableFromTableId(tableIdList, organizationId);
    // Alias map: logical id -> display name. Select fields, aggregates, group-bys, order-bys and
    // filter conditions all address columns through this alias, never the physical table name, so
    // these must stay display names. Only .from() and the join targets name a physical table.
    const names = await this.branchNames(organizationId, joinedTables, environmentId, this.manager);
    const internalTableIdToNameMap: Record<string, string> = Object.fromEntries(names);

    // Physical-name map: logical id -> relation id, resolved once for the whole table set.
    const relationIdByLogicalId = await this.relationResolverService.resolve(
      organizationId,
      tableIdList,
      environmentId
    );
    const logicalIdsWithoutRelation = tableIdList.filter((tableId) => !relationIdByLogicalId.has(tableId));
    if (logicalIdsWithoutRelation.length) {
      // An (env, branch) with no relation is a 404, not a 400 - the table exists, it just isn't here.
      throw new NotFoundException(
        await this.relationResolverService.describeMissingTables(
          organizationId,
          logicalIdsWithoutRelation,
          this.manager
        )
      );
    }

    const { pgPassword, pgUser } = tjdbTenantConfigs;
    const tjdbPassKey = await decryptTooljetDatabasePassword(pgPassword);
    const tenantSchema = findTenantSchema(organizationId);
    const { tooljetDbTenantConnection } = await createTooljetDatabaseConnection(tjdbPassKey, pgUser, tenantSchema);

    try {
      const queryBuilder = this.buildJoinQuery(
        joinQueryJson,
        internalTableIdToNameMap,
        relationIdByLogicalId,
        tooljetDbTenantConnection
      );
      return await queryBuilder.getRawMany();
    } catch (error) {
      const errorObj = new QueryFailedError(error, [], new PostgrestError(error));
      const tjdbErrorObj = new TooljetDatabaseError(
        error.message,
        {
          origin: 'join_tables',
          internalTables: tableIdList.map((id) => ({
            id: relationIdByLogicalId.get(id),
            tableName: internalTableIdToNameMap[id],
          })),
        },
        errorObj
      );
      const alteredErrorMessage = tjdbErrorObj.toString();
      throw new QueryError(alteredErrorMessage, alteredErrorMessage, {});
    } finally {
      await tooljetDbTenantConnection.destroy();
    }
  }

  private normalizeFieldToNewFormat(field: Record<string, any>): Record<string, any> {
    if (!field) return field;
    const result: Record<string, any> = { type: field.type };
    if (field.table !== undefined) result.table = field.table;
    result.columnName = field.columnName ?? field.column_name;
    if (field.value !== undefined) result.value = field.value;
    if (field.jsonpath !== undefined) result.jsonpath = field.jsonpath;
    return result;
  }

  private normalizeConditionsToNewFormat(conditions: Record<string, any>): Record<string, any> {
    if (!conditions) return conditions;
    const rawConditionsList: Array<Record<string, any>> = conditions.conditions_list ?? [];
    return {
      operator: conditions.operator,
      conditionsList: rawConditionsList.map((condition) => ({
        operator: condition.operator,
        leftField: this.normalizeFieldToNewFormat(condition.leftField ?? condition.left_field),
        rightField: this.normalizeFieldToNewFormat(condition.rightField ?? condition.right_field),
      })),
    };
  }

  private normalizeJoinQueryJsonToNewFormat(queryJson: Record<string, any>): Record<string, any> {
    if (!queryJson?.joins?.length) return queryJson;

    const firstJoin = queryJson.joins[0];
    const isOldFormat =
      'join_type' in firstJoin ||
      'conditions_list' in (firstJoin?.conditions ?? {}) ||
      'conditions_list' in (queryJson?.conditions ?? {});

    if (!isOldFormat) return queryJson;

    return {
      ...queryJson,
      joins: queryJson.joins.map((join) => ({
        id: join.id,
        table: join.table,
        joinType: join.joinType ?? join.join_type,
        conditions: this.normalizeConditionsToNewFormat(join.conditions),
      })),
      ...(queryJson.conditions && {
        conditions: this.normalizeConditionsToNewFormat(queryJson.conditions),
      }),
      order_by: (queryJson.order_by ?? []).map((orderByEntry) => ({
        table: orderByEntry.table,
        columnName: orderByEntry.columnName ?? orderByEntry.column_name,
        direction: orderByEntry.direction,
        ...(orderByEntry.jsonpath !== undefined && { jsonpath: orderByEntry.jsonpath }),
      })),
    };
  }

  protected buildJoinQuery(
    queryJson,
    internalTableIdToNameMap,
    relationIdByLogicalId: Map<string, string>,
    tooljetDbTenantConnection: Connection
  ): SelectQueryBuilder<any> {
    const queryBuilder: SelectQueryBuilder<any> = tooljetDbTenantConnection.createQueryBuilder();

    // Mandatory attributes
    if (isEmpty(queryJson.fields) && isEmpty(queryJson.aggregates))
      throw new BadRequestException('The Select and Aggregate statement is not present.');
    if (isEmpty(queryJson.from)) throw new BadRequestException('From table is not selected.');

    // Building `SELECT` statement with aliased column names
    if (!isEmpty(queryJson.fields) && isEmpty(queryJson.aggregates)) {
      queryJson.fields.forEach((field) => {
        const fieldColumn = joinColumn(field.name);
        const fieldName = field.jsonpath
          ? `"${internalTableIdToNameMap[field.table]}"."${fieldColumn}"${formatJoinsJSONBPath(field.jsonpath)}`
          : `"${internalTableIdToNameMap[field.table]}"."${fieldColumn}"`;

        const fieldAlias = boundedAlias(internalTableIdToNameMap[field.table], fieldColumn);
        queryBuilder.addSelect(fieldName, fieldAlias);
      });
    }

    // Building `AGGREGATE` statement :
    if (!isEmpty(queryJson.aggregates)) {
      Object.entries(queryJson.aggregates).forEach(([_key, aggregateParams]) => {
        const { aggFx, column, table_id: tableId } = aggregateParams as any;
        if (isEmpty(column) || isEmpty(aggFx))
          throw new Error('There are empty values in certain aggregate conditions.');

        const allowedAggFunctions = ['sum', 'count'];
        if (!allowedAggFunctions.includes(aggFx)) {
          throw new BadRequestException('Invalid aggregate function');
        }

        const aggregateColumn = joinColumn(column);
        queryBuilder.addSelect(
          `${AggregateFunctions[aggFx]}("${internalTableIdToNameMap[tableId]}"."${aggregateColumn}")`,
          boundedAlias(internalTableIdToNameMap[tableId], `${aggregateColumn}_${aggFx}`)
        );
      });
    }

    // Building `GROUP_BY` statement :
    if (!isEmpty(queryJson.group_by)) {
      Object.entries(queryJson.group_by).forEach(([groupByTableId, groupByColumList]: [string, Array<string>]) => {
        if (!isEmpty(groupByColumList)) {
          groupByColumList.forEach((rawGroupByColum) => {
            const groupByColum = joinColumn(rawGroupByColum);
            // The 'SELECT' statement needs to have 'GROUP_BY' columns added.
            queryBuilder.addSelect(
              `"${internalTableIdToNameMap[groupByTableId]}"."${groupByColum}"`,
              boundedAlias(internalTableIdToNameMap[groupByTableId], groupByColum)
            );

            // Building `GROUP_BY` statement
            queryBuilder.addGroupBy(`"${internalTableIdToNameMap[groupByTableId]}"."${groupByColum}"`);
          });
        }
      });
    }

    // from table
    // Physical name is the relation id; the alias stays the display name every other clause reads.
    // ponytail: the table alias is the display name; two joined tables whose names share the first 63 bytes collide, and so do
    // their result keys (`boundedAlias` truncates the table part) when they select the same column. Alias tables internally (t0, t1, …) if that ever matters.
    queryBuilder.from(relationIdByLogicalId.get(queryJson.from.name), internalTableIdToNameMap[queryJson.from.name]);

    // join tables with conditions
    queryJson.joins.forEach((join) => {
      const joinAlias = internalTableIdToNameMap[join.table];
      const conditions = this.constructFilterConditions(join.conditions, internalTableIdToNameMap);

      const joinFunction = queryBuilder[camelCase(join.joinType) + 'Join'];
      joinFunction.call(
        queryBuilder,
        relationIdByLogicalId.get(join.table),
        joinAlias,
        conditions.query,
        conditions.params
      );
    });

    // conditions
    if (queryJson.conditions) {
      const conditions = this.constructFilterConditions(queryJson.conditions, internalTableIdToNameMap);
      queryBuilder.where(conditions.query, conditions.params);
    }

    // order by
    if (queryJson.order_by) {
      queryJson.order_by.forEach((order) => {
        const orderColumn = joinColumn(order.columnName);
        const orderByColumn = order.jsonpath
          ? `"${internalTableIdToNameMap[order.table]}"."${orderColumn}"${formatJoinsJSONBPath(order.jsonpath)}`
          : `"${internalTableIdToNameMap[order.table]}"."${orderColumn}"`;
        // TypeORM refuses any direction other than ASC/DESC when it renders the query.
        queryBuilder.addOrderBy(orderByColumn, order.direction as 'ASC' | 'DESC');
      });
    }
    // limit and offset
    if (queryJson.limit) queryBuilder.limit(parseInt(queryJson.limit, 10));
    if (queryJson.offset) queryBuilder.offset(parseInt(queryJson.offset, 10));

    return queryBuilder;
  }

  // Param: internalTableIdToNameMap - is the aliases of tablename
  protected constructFilterConditions(conditions, internalTableIdToNameMap) {
    let conditionString = '';
    const conditionParams = {};

    const maybeParameterizeValue = (operator, paramName, value) => {
      switch (operator) {
        case 'IS':
          if (value !== 'NULL' && value !== 'NOT NULL') {
            throw new BadRequestException('Invalid value for IS operator. Allowed values are NULL or NOT NULL.');
          }
          return value;
        case 'IN':
          if (!Array.isArray(value)) {
            throw new BadRequestException('Invalid value for IN operator. Expected an array.');
          }
          return `(:...${paramName})`;
        default:
          return `:${paramName}`;
      }
    };

    // Only consulted between conditions, so a single condition may omit it.
    const combinator =
      conditions.conditionsList.length > 1 ? joinOperator(conditions.operator, JOIN_CONDITION_COMBINATORS) : '';

    conditions.conditionsList.forEach((condition, index) => {
      const paramName = joinParamName(condition.leftField.columnName, index);
      const operator = joinOperator(condition.operator, JOIN_CONDITION_OPERATORS);

      const columnRef = (field) =>
        field.jsonpath
          ? `"${internalTableIdToNameMap[field.table]}"."${joinColumn(field.columnName)}"${formatJoinsJSONBPath(
              field.jsonpath
            )}`
          : `"${internalTableIdToNameMap[field.table]}"."${joinColumn(field.columnName)}"`;

      // A left-hand value is bound like a right-hand one, never pasted.
      let leftField;
      if (condition.leftField.type == 'Column') {
        leftField = columnRef(condition.leftField);
      } else {
        leftField = `:left_${paramName}`;
        conditionParams[`left_${paramName}`] = condition.leftField.value;
      }

      let rightField;
      if (condition.rightField.type == 'Column') {
        rightField = columnRef(condition.rightField);
      } else {
        rightField = maybeParameterizeValue(operator, paramName, condition.rightField.value);
      }

      conditionString += `${leftField} ${operator} ${rightField}`;

      conditionParams[paramName] = condition.rightField.value;

      if (index < conditions.conditionsList.length - 1) {
        conditionString += ` ${combinator} `;
      }
    });

    return { query: `(${conditionString})`, params: conditionParams };
  }

  async findOrFailInternalTableFromTableId(requestedTableIdList: Array<string>, organizationId: string) {
    const internalTables = await this.manager.find(InternalTable, {
      where: {
        organizationId,
        id: In(requestedTableIdList),
      },
    });

    const obtainedTableNames = internalTables.map((t) => t.id);
    const tableNamesNotInOrg = requestedTableIdList.filter((tableId) => !obtainedTableNames.includes(tableId));

    if (isEmpty(tableNamesNotInOrg)) return internalTables;

    const description = await this.relationResolverService.describeMissingTables(
      organizationId,
      tableNamesNotInOrg,
      this.manager
    );
    throw new NotFoundException(description ?? 'Some tables are not found');
  }

  /**
   * Resolves the column's uuid from the source relation before any transaction opens - callers
   * must throw NotFoundException from here, not from inside apply's try block. The rename trap:
   * this is the only place that reads column_names by name; apply() gets the uuid via the payload
   * and never re-indexes into whatever relation it is handed.
   */
  protected async normalizeEditColumn(organizationId: string, params) {
    const { table_name: tableName, column, foreign_key_id_to_delete } = params;
    const { internalTable, relation } = await this.resolveTable(organizationId, tableName, undefined);
    const columnUuid = relation.configurations.columns.column_names[column.column_name];
    if (!columnUuid) throw new NotFoundException('Column not found: ' + column.column_name);

    return {
      organizationId,
      internalTable,
      relation,
      column,
      columnName: column.column_name,
      newColumnName: column?.new_column_name,
      columnUuid,
      foreignKeyIdToDelete: foreign_key_id_to_delete,
    };
  }

  /**
   * Display-settings-only change - not schema, has nothing to promote, and its pre-feature
   * behaviour was that one setting applies everywhere. Writes through to every *environment's*
   * relation of this internal table that currently holds this column uuid, keyed by uuid rather
   * than by whatever name that relation happens to use - crossing environments here is
   * deliberate. Never called from apply(): apply only ever touches the one relation it was
   * handed, and this touches every relation the column has one.
   *
   * Branch-scoped to the editing request's own `branchId`, unlike the environment fan-out: a
   * column setting changed on one branch must not silently land on a relation belonging to a
   * different branch.
   */
  protected async writeThroughColumnConfigurations(
    internalTableId: string,
    branchId: string,
    columnUuid: string,
    configurationsPatch: Record<string, unknown> | undefined,
    appManager: EntityManager
  ): Promise<void> {
    if (isEmpty(configurationsPatch)) return;

    const relations = await appManager.find(InternalTableRelation, {
      where: { internalTableId, branchId, droppedAt: IsNull() },
    });
    for (const rel of relations) {
      const columnNames = rel.configurations?.columns?.column_names || {};
      if (!Object.values(columnNames).includes(columnUuid)) continue;

      const columnConfigurations = rel.configurations.columns.configurations || {};
      columnConfigurations[columnUuid] = { ...columnConfigurations[columnUuid], ...configurationsPatch };
      rel.configurations = { columns: { column_names: columnNames, configurations: columnConfigurations } };
      await appManager.save(rel);
    }
  }

  /** Physical DDL for edit_column plus the rename bookkeeping on the relation apply was handed. */
  protected async applyEditColumn(
    payload: {
      organizationId: string;
      column: TooljetDatabaseColumn & { new_column_name?: string };
      columnName: string;
      newColumnName?: string;
      columnUuid: string;
      foreignKeyIdToDelete?: string;
    },
    relation: InternalTableRelation,
    connectionManagers: Record<string, EntityManager>
  ) {
    const { appManager, tjdbManager } = connectionManagers;
    const tjdbQueryRunner = tjdbManager.queryRunner;
    const tenantSchema = findTenantSchema(payload.organizationId);
    const physicalName = concatSchemaAndTableName(tenantSchema, relation.id);
    const { column, columnName, newColumnName, columnUuid, foreignKeyIdToDelete } = payload;

    await assertExistingNames(tjdbQueryRunner, tenantSchema, relation.id);
    // Introspected, never taken from the request: `record()` stores the handler's raw params and
    // `replayStructuredMigration` calls this same method with them, so there is no client on the
    // replay path to tell us what the old type was. Comparing against the live column also makes
    // replay idempotent - a target already at this type is simply not a change.
    const [currentColumn] = await tjdbQueryRunner.query(
      `SELECT data_type, column_default FROM information_schema.columns
       WHERE table_schema = $1 AND table_name = $2 AND column_name = $3`,
      [tenantSchema, relation.id, columnName]
    );
    if (!currentColumn) throw new NotFoundException(`Column not found on relation: ${columnName}`);

    const targetType = normalizeRequestedType(column['data_type']);
    const typeChanged = currentColumn.data_type !== targetType;
    if (typeChanged) {
      assertStructuredTypeChangeAllowed(columnName, currentColumn.data_type, targetType, currentColumn.column_default);

      // Changing the type of a column under a foreign key means changing both sides of the
      // constraint in the right order. Name the constraint and let the user drive it from a SQL
      // migration rather than half-doing it here. Only the referencing side is checked - Postgres
      // raises its own error if this column is the target of someone else's key and the types stop
      // matching.
      const foreignKeys = await fetchForeignKeys(tjdbQueryRunner, tenantSchema, relation.id);
      const involvedIn = foreignKeys.find((fk) => fk.column_names.includes(columnName));
      if (involvedIn) {
        throw new BadRequestException(
          `Cannot change the type of "${columnName}": it is part of foreign key "${involvedIn.name}". ` +
            `Drop the foreign key, change both columns, then re-add it - from a SQL migration.`
        );
      }

      // ALTER COLUMN TYPE takes ACCESS EXCLUSIVE and rewrites the table. Fail fast on contention
      // rather than spending the pool's 60s statement_timeout queued behind an app query.
      await tjdbQueryRunner.query(`SET LOCAL lock_timeout = '3s'`);
    }

    if (newColumnName || typeChanged) {
      // Re-read: writeThroughColumnConfigurations may have just updated this same relation row's
      // configurations - the rename and the settings reset must build on that, never on a copy
      // taken before that write.
      const currentRelation = await appManager.findOne(InternalTableRelation, { where: { id: relation.id } });
      const columnNames = currentRelation.configurations.columns.column_names;
      const columnConfigurations = currentRelation.configurations.columns.configurations;

      if (newColumnName) {
        columnNames[newColumnName] = columnUuid;
        delete columnNames[columnName];
      }

      // Same rule applyEditTable:1013 already applies: a column's display settings describe its
      // old type (a timestamp's `timezone`), so a type change invalidates them. Only this relation
      // needs it - a sibling still holding the old type still has correct settings, and gets reset
      // here in turn when this migration is promoted onto it.
      if (typeChanged) columnConfigurations[columnUuid] = {};

      currentRelation.configurations = {
        columns: { column_names: columnNames, configurations: columnConfigurations },
      };
      await appManager.save(currentRelation);
      // The recorded schema takes its column ids from the object the caller holds.
      relation.configurations = currentRelation.configurations;
    }

    const changedColumn = new TableColumn({
      name: columnName,
      type: column['data_type'],
      ...(column['column_default'] && {
        default:
          column['data_type'] === 'character varying'
            ? this.addQuotesIfString(column['column_default'])
            : column['column_default'],
      }),
      isNullable: !column?.constraints_type.is_not_null || false,
      isUnique: column?.constraints_type.is_unique || false,
      isPrimary: column?.constraints_type.is_primary_key || false,
    });
    assertColumnDefinition(changedColumn, tenantSchema);
    if (newColumnName) assertColumnName(newColumnName);

    if (foreignKeyIdToDelete) await tjdbQueryRunner.dropForeignKey(physicalName, foreignKeyIdToDelete);
    await tjdbQueryRunner.changeColumn(physicalName, columnName, changedColumn);

    if (columnName && newColumnName) {
      await tjdbQueryRunner.renameColumn(physicalName, columnName, newColumnName);
    }
  }

  protected async editColumn(organizationId: string, params) {
    const { column } = params;

    // Resolved here, before the transactions open: the catch block below wraps whatever it
    // catches into a TooljetDatabaseError assuming a QueryFailedError shape (it indexes
    // errorObj.driverError), so throwing NotFoundException from inside the try would itself
    // crash on the wrap instead of surfacing "Column not found".
    await this.settleBeforeChange(organizationId, params.table_name);
    const payload = await this.normalizeEditColumn(organizationId, params);
    const { internalTable, relation } = payload;

    const removes = payload.foreignKeyIdToDelete
      ? [
          await this.foreignKeyToFkSpec(
            organizationId,
            findTenantSchema(organizationId),
            relation.id,
            payload.foreignKeyIdToDelete
          ),
        ]
      : undefined;
    const migration = await this.migrationRecorderService.record(
      { action: 'edit_column', request: params, ...(removes && { removes }) },
      internalTable,
      relation
    );

    const tjdbQueryRunner = this.tooljetDbManager.connection.createQueryRunner();
    const queryRunner = this.manager.connection.createQueryRunner();
    await tjdbQueryRunner.connect();
    await queryRunner.connect();

    await tjdbQueryRunner.startTransaction();
    await queryRunner.startTransaction();

    try {
      // ToolJet Database commits before the app database here: a copy of the table must not read in between.
      await this.lockRegistryRow(internalTable.id, queryRunner.manager);
      await this.writeThroughColumnConfigurations(
        internalTable.id,
        relation.branchId,
        payload.columnUuid,
        column?.configurations,
        queryRunner.manager
      );

      await this.applyEditColumn(payload, relation, {
        appManager: queryRunner.manager,
        tjdbManager: tjdbQueryRunner.manager,
      });

      // confirm() runs BEFORE commit - see the identical comment in create_table above.
      await this.migrationRecorderService.confirm(migration, relation, tjdbQueryRunner);
      await tjdbQueryRunner.commitTransaction();
      await queryRunner.commitTransaction();
      await this.tooljetDbManager.query("NOTIFY pgrst, 'reload schema'");
      await tjdbQueryRunner.release();
      await queryRunner.release();
    } catch (error) {
      await this.migrationRecorderService.discard(migration, relation);
      await tjdbQueryRunner.rollbackTransaction();
      await tjdbQueryRunner.release();
      await queryRunner.rollbackTransaction();
      await queryRunner.release();

      // Neither is a QueryFailedError - TooljetDatabaseError's constructor assumes one (it indexes
      // error.driverError) and would crash on the wrap instead of surfacing the real 400/404.
      if (error instanceof NotFoundException || error instanceof BadRequestException) throw error;

      // Raw Postgres error text names the physical relation, not the logical table - key on
      // relation.id so the translation actually matches what the driver reported.
      throw new TooljetDatabaseError(
        error.message,
        { origin: 'edit_column', internalTables: [{ id: relation.id, tableName: internalTable.tableName }] },
        error
      );
    }
  }

  protected prepareColumnListForCreateTable(columns: TooljetDatabaseColumn[]) {
    const columnList = columns.map((column) => {
      const { column_name, constraints_type = {} as any } = column;
      const is_primary_key_column = constraints_type?.is_primary_key || false;

      const prepareDataTypeAndDefault = (column): { data_type: TooljetDatabaseDataTypes; column_default: unknown } => {
        const { data_type, column_default = undefined } = column;
        const isSerial = () => data_type === TJDB.integer && /^nextval\(/.test(column_default);
        const isCharacterVarying = () => data_type === TJDB.character_varying;
        const isTimestampWithTimeZone = () => data_type === TJDB.timestampz;
        const isJSONB = () => data_type === TJDB.jsonb;

        if (isSerial()) return { data_type: TJDB.serial, column_default: undefined };
        if (isCharacterVarying())
          return {
            data_type,
            column_default: this.addQuotesIfString(column_default),
          };
        if (isTimestampWithTimeZone())
          return {
            data_type,
            // now() must stay an expression: quoted, Postgres would fix it to the table's creation time
            column_default: isTimestampExpression(column_default)
              ? column_default
              : this.addQuotesIfMissing(column_default),
          };
        if (isJSONB()) {
          if (typeof column_default === 'object') {
            return {
              data_type,
              column_default: formatJSONB(column_default, { data_type }),
            };
          }
        }

        return { data_type, column_default };
      };

      const { data_type, column_default } = prepareDataTypeAndDefault(column);

      return {
        name: column_name,
        type: data_type,
        default: column_default,
        isNullable: constraints_type?.is_not_null ? false : true,
        isUnique: constraints_type?.is_unique && !is_primary_key_column ? true : false,
      };
    });
    return columnList;
  }

  // Method to check : Tables mentioned in Foreignkey is valid or not ( based on 'type' of input logic differs)
  protected async fetchAndCheckIfValidForeignKeyTables(
    referenced_table_list,
    organisation_id,
    type: 'TABLEID' | 'TABLENAME',
    manager: EntityManager = this.manager,
    environmentId?: string
  ) {
    let ids: string[] = referenced_table_list;
    let idsByName = new Map<string, string>();
    if (type === 'TABLENAME') {
      idsByName = await this.relationResolverService.resolveIdsByName(
        organisation_id,
        referenced_table_list,
        undefined,
        manager
      );
      ids = [...idsByName.values()];
    }
    const found = await manager.find(InternalTable, {
      where: { organizationId: organisation_id, id: In(ids) },
      select: ['tableName', 'id'],
    });
    const names =
      type === 'TABLEID'
        ? await this.branchNames(organisation_id, found, environmentId, manager)
        : new Map([...idsByName].map(([name, id]) => [id, name]));
    const valid_referenced_table_details = found.map(({ id }) => ({ id, tableName: names.get(id) }));

    const referenced_tables_info: Record<string, string> = {};
    const validReferencedTableSet = new Set(
      valid_referenced_table_details.map((referenced_table_detail) => {
        if (type === 'TABLEID') {
          referenced_tables_info[referenced_table_detail.id] = referenced_table_detail.tableName;
          return referenced_table_detail.id;
        }
        referenced_tables_info[referenced_table_detail.tableName] = referenced_table_detail.id;
        return referenced_table_detail.tableName;
      })
    );

    const invalid_tables = [];
    const is_all_tables_exist = referenced_table_list.every((referenced_table) => {
      if (validReferencedTableSet.has(referenced_table)) return true;
      invalid_tables.push(referenced_table);
      return false;
    });

    if (!is_all_tables_exist) {
      const errorMessage =
        type === 'TABLEID'
          ? 'Some tables used in Foreign key was not found'
          : `Tables: ${invalid_tables.join(',')} - used for Foreign key reference was not found`;
      throw new BadRequestException(errorMessage);
    }

    // TABLENAME: referenced_tables_info maps display name -> logical id at this point, but every
    // consumer (the referencedColumnInfoForError translation) treats the value as a physical table
    // name. Resolve logical ids to this (environment, branch)'s relation ids before returning, in
    // one batch call rather than per foreign key.
    if (type === 'TABLENAME') {
      const logicalIds = Object.values(referenced_tables_info);
      const relationIdsByLogicalId = await this.relationResolverService.resolve(
        organisation_id,
        logicalIds,
        undefined,
        manager
      );
      for (const tableName of Object.keys(referenced_tables_info)) {
        const logicalId = referenced_tables_info[tableName];
        const relationId = relationIdsByLogicalId.get(logicalId);
        // Tenancy validation above already proved this table belongs to the caller; a missing
        // relation here means it has no relation in this (environment, branch) - fail closed rather
        // than let a logical id leak through as a physical name.
        // An (env, branch) with no relation is a 404, not a 400 - same rule as the join path.
        if (!relationId) throw new NotFoundException(tableNotInEnvironmentMessage([tableName]));
        referenced_tables_info[tableName] = relationId;
      }
    }

    return referenced_tables_info;
  }

  /**
   * Converts the foreign keys embedded in a create_table/add_column payload from
   * referenced_table_name (a display name) to referenced_table (that table's co_relation_id).
   * Same lookup+shape as normalizeCreateForeignKey/normalizeUpdateForeignKey use for the same
   * purpose - delegates to resolveForeignKeyReferenceIds so a name that doesn't resolve throws
   * instead of silently producing an FkSpec with referenced_table: undefined.
   */
  protected async resolveForeignKeyCoRelationIds(
    foreignKeys: TooljetDatabaseForeignKey[],
    organizationId: string,
    manager: EntityManager
  ): Promise<FkSpec[]> {
    if (!foreignKeys?.length) return [];

    const referencedTableNames = foreignKeys.map((foreignKey) => foreignKey.referenced_table_name);
    const coRelationIdByTableName = await this.resolveForeignKeyReferenceIds(
      referencedTableNames,
      organizationId,
      manager
    );

    return foreignKeys.map((foreignKey) => this.toFkSpec(foreignKey, coRelationIdByTableName));
  }

  /**
   * apply()'s counterpart to resolveForeignKeyCoRelationIds: resolves each FkSpec's co_relation_id
   * back to a relation in the same (environment, branch) as the relation apply was handed - a
   * sibling lookup, never the licence-aware "current environment" resolution - and shapes the result
   * for TypeORM's Table/TableForeignKey DDL. create_foreign_key/update_foreign_key/delete_foreign_key
   * need the same sibling-lookup shape; reuse relationResolverService.resolveSiblingByCoRelationId
   * directly rather than re-deriving it.
   */
  protected async resolveForeignKeyDetailsForApply(
    foreignKeys: FkSpec[],
    organizationId: string,
    relation: InternalTableRelation,
    tenantSchema: string,
    manager: EntityManager
  ) {
    if (!foreignKeys.length) return [];

    const relationIdByCoRelationId = new Map<string, string>();
    for (const foreignKey of foreignKeys) {
      if (relationIdByCoRelationId.has(foreignKey.referenced_table)) continue;
      const referencedRelation = await this.relationResolverService.resolveSiblingByCoRelationId(
        organizationId,
        foreignKey.referenced_table,
        relation.environmentId,
        relation.branchId,
        manager
      );
      relationIdByCoRelationId.set(foreignKey.referenced_table, referencedRelation.id);
    }

    return foreignKeys.map((foreignKey) => ({
      columnNames: foreignKey.column_names,
      referencedTableName: relationIdByCoRelationId.get(foreignKey.referenced_table),
      referencedColumnNames: foreignKey.referenced_column_names,
      referencedSchema: tenantSchema,
      ...(foreignKey.on_delete && { onDelete: foreignKey.on_delete }),
      ...(foreignKey.on_update && { onUpdate: foreignKey.on_update }),
    }));
  }

  protected async createForeignKey(
    organizationId: string,
    params,
    connectionManagers: Record<string, EntityManager> = {
      appManager: this.manager,
      tjdbManager: this.tooljetDbManager,
    }
  ) {
    // A caller-owned transaction (bulk import) holds the tables uncommitted: the recorder must write on
    // that connection, or its inserts can't see them.
    const sharedAppManager = connectionManagers.appManager?.queryRunner ? connectionManagers.appManager : undefined;
    await this.settleBeforeChange(organizationId, params.table_name, sharedAppManager);
    const normalized = await this.normalizeCreateForeignKey(organizationId, params, connectionManagers);
    const migration = await this.migrationRecorderService.record(
      { action: 'create_foreign_key', request: params },
      normalized.internalTable,
      normalized.relation,
      sharedAppManager
    );
    return this.applyCreateForeignKey(organizationId, normalized, connectionManagers, migration);
  }

  /**
   * Pure-ish: validates the request and turns every `referenced_table_name` into an FkSpec keyed
   * by co_relation_id. Does no DDL and opens no connection of its own beyond the reads it needs.
   */
  protected async normalizeCreateForeignKey(
    organizationId: string,
    params,
    connectionManagers: Record<string, EntityManager>
  ): Promise<{
    internalTable: InternalTable;
    relation: InternalTableRelation;
    physicalName: string;
    shouldDestroyDbConnection: boolean;
    foreign_keys: FkSpec[];
  }> {
    const { table_name, foreign_keys, shouldDestroyDbConnection = true } = params;
    const { appManager } = connectionManagers;
    if (!foreign_keys?.length) throw new BadRequestException('Foreign key details are missing');

    const { internalTable, relation, physicalName } = await this.resolveTable(
      organizationId,
      table_name,
      undefined,
      appManager
    );

    const referencedTableNames = foreign_keys.map((foreign_key) => foreign_key.referenced_table_name);
    const coRelationIdByTableName = await this.resolveForeignKeyReferenceIds(
      referencedTableNames,
      organizationId,
      appManager
    );

    const isFKfromCompositePK = await this.checkIfForeignKeyReferencedColumnsAreFromCompositePrimaryKey(
      foreign_keys,
      organizationId,
      connectionManagers
    );

    if (isFKfromCompositePK)
      throw new ConflictException(
        'Foreign key cannot be created as the referenced column is in the composite primary key.'
      );

    return {
      internalTable,
      relation,
      physicalName,
      shouldDestroyDbConnection,
      foreign_keys: foreign_keys.map((foreignKey) => this.toFkSpec(foreignKey, coRelationIdByTableName)),
    };
  }

  /**
   * Resolves every FkSpec's referenced_table back to a physical relation and runs the DDL. The
   * only thing in the create path that touches Postgres.
   */
  protected async applyCreateForeignKey(
    organizationId: string,
    normalized: {
      internalTable: InternalTable;
      relation: InternalTableRelation;
      physicalName: string;
      shouldDestroyDbConnection: boolean;
      foreign_keys: FkSpec[];
    },
    connectionManagers: Record<string, EntityManager>,
    migration: InternalTableMigration | null
  ) {
    const { internalTable, relation, physicalName, shouldDestroyDbConnection, foreign_keys } = normalized;
    const { appManager, tjdbManager } = connectionManagers;
    const sharedAppManager = appManager?.queryRunner ? appManager : undefined;
    const tenantSchema = findTenantSchema(organizationId);

    const referencedRelations = await this.resolveFkReferencedRelations(
      organizationId,
      foreign_keys,
      relation,
      appManager
    );

    const tjdbQueryRunner = tjdbManager?.queryRunner || tjdbManager.connection.createQueryRunner();
    await tjdbQueryRunner.connect();
    await tjdbQueryRunner.startTransaction();

    try {
      await assertExistingNames(tjdbQueryRunner, tenantSchema, relation.id);
      const foreignKeys = foreign_keys.map(
        (fk) =>
          new TableForeignKey({
            columnNames: fk.column_names,
            referencedTableName: referencedRelations.get(fk.referenced_table).relationId,
            referencedColumnNames: fk.referenced_column_names,
            referencedSchema: tenantSchema,
            ...(fk.on_delete && { onDelete: fk.on_delete }),
            ...(fk.on_update && { onUpdate: fk.on_update }),
          })
      );
      foreignKeys.forEach(assertForeignKeyDefinition);
      await tjdbQueryRunner.createForeignKeys(physicalName, foreignKeys);
      // confirm() runs BEFORE commit, still on this same connection/transaction, so its own
      // introspection sees the not-yet-committed DDL (same-connection visibility) and, if it loses
      // its race with a peer's adjudicatePending (see confirm()'s own comment), the catch below
      // rolls back a transaction that is genuinely still open - never a commit already durable.
      await this.migrationRecorderService.confirm(migration, relation, tjdbQueryRunner, sharedAppManager);
      await tjdbQueryRunner.commitTransaction();
      await this.tooljetDbManager.query("NOTIFY pgrst, 'reload schema'");
      //@ts-expect-error queryRunner has property transactionDepth which is not defined in type EntityManager
      if (!tjdbQueryRunner?.transactionDepth || tjdbQueryRunner.transactionDepth < 1) await tjdbQueryRunner.release();

      return {
        statusCode: 200,
        message: 'Foreign key relation created successfully!',
      };
    } catch (err) {
      await this.migrationRecorderService.discard(migration, relation, sharedAppManager);
      if (err instanceof InvalidColumnDefinitionException) {
        await tjdbQueryRunner.rollbackTransaction();
        //@ts-expect-error queryRunner has property transactionDepth which is not defined in type EntityManager
        if (!tjdbQueryRunner?.transactionDepth || tjdbQueryRunner.transactionDepth < 1) await tjdbQueryRunner.release();
        throw err;
      }
      // Error code: 42710 - indicates FK constraint exists
      if (!shouldDestroyDbConnection && err.code === '42710') {
        await tjdbQueryRunner.rollbackTransaction();
      }

      if (shouldDestroyDbConnection) {
        await tjdbQueryRunner.rollbackTransaction();
        // Same nesting guard as the success path above - a runner reused from a caller's shared
        // transaction (replay) is not this call's to release; only a runner this call created
        // itself (transactionDepth < 1) gets torn down here.
        //@ts-expect-error queryRunner has property transactionDepth which is not defined in type EntityManager
        if (!tjdbQueryRunner?.transactionDepth || tjdbQueryRunner.transactionDepth < 1) {
          await tjdbQueryRunner.release();
        }

        const referencedColumnInfoForError = [...referencedRelations.values()].map(({ relationId, tableName }) => ({
          id: relationId,
          tableName,
        }));

        throw new TooljetDatabaseError(
          err.message,
          {
            origin: 'create_foreign_key',
            // Raw Postgres error text names the physical relation, not the logical table - key on
            // relation.id so the translation actually matches what the driver reported.
            internalTables: [{ id: relation.id, tableName: internalTable.tableName }, ...referencedColumnInfoForError],
          },
          err
        );
      }
    }
  }

  /**
   * Creates foreign keys on an existing relation without recording a migration: for a caller that
   * swaps the relation's history itself and owns both transactions (the managers' query runners).
   * Each parent resolves to its relation in `relation`'s environment and branch, failing closed.
   */
  async createForeignKeysOnRelation(
    relation: InternalTableRelation,
    foreignKeys: FkSpec[],
    connectionManagers: Record<ConnectionManagerKey, EntityManager>
  ): Promise<void> {
    const internalTable = await this.targetInternalTable(relation, connectionManagers.appManager);
    const organizationId = internalTable.organizationId;
    await this.applyCreateForeignKey(
      organizationId,
      {
        internalTable,
        relation,
        physicalName: concatSchemaAndTableName(findTenantSchema(organizationId), relation.id),
        shouldDestroyDbConnection: true,
        foreign_keys: foreignKeys,
      },
      connectionManagers,
      null
    );
  }

  protected async updateForeignKey(
    organizationId: string,
    params,
    connectionManagers: Record<string, EntityManager> = {
      appManager: this.manager,
      tjdbManager: this.tooljetDbManager,
    }
  ) {
    await this.settleBeforeChange(organizationId, params.table_name);
    const normalized = await this.normalizeUpdateForeignKey(organizationId, params);
    const migration = await this.migrationRecorderService.record(
      { action: 'update_foreign_key', request: params, removes: [normalized.target] },
      normalized.internalTable,
      normalized.relation
    );
    return this.applyUpdateForeignKey(organizationId, normalized, connectionManagers, migration);
  }

  /**
   * Resolves table_name to the relation being edited, the constraint named by `foreign_key_id` to
   * an FkSpec (the "target" to drop), and every new `referenced_table_name` to an FkSpec. No DDL.
   */
  protected async normalizeUpdateForeignKey(
    organizationId: string,
    params
  ): Promise<{
    internalTable: InternalTable;
    relation: InternalTableRelation;
    physicalName: string;
    tenantSchema: string;
    target: FkSpec;
    foreign_keys: FkSpec[];
  }> {
    const { table_name, foreign_key_id, foreign_keys } = params;
    if (!foreign_key_id) throw new BadRequestException('Foreign key id is mandatory');
    if (!foreign_keys?.length) throw new BadRequestException('Foreign key details are missing');

    const { internalTable, relation, physicalName } = await this.resolveTable(organizationId, table_name, undefined);
    const tenantSchema = findTenantSchema(organizationId);

    const target = await this.foreignKeyToFkSpec(organizationId, tenantSchema, relation.id, foreign_key_id);

    const referencedTableNames = foreign_keys.map((foreign_key) => foreign_key.referenced_table_name);
    const coRelationIdByTableName = await this.resolveForeignKeyReferenceIds(
      referencedTableNames,
      organizationId,
      this.manager
    );

    const isFKfromCompositePK = await this.checkIfForeignKeyReferencedColumnsAreFromCompositePrimaryKey(
      foreign_keys,
      organizationId
    );

    if (isFKfromCompositePK)
      throw new ConflictException(
        'Foreign key cannot be created as the referenced column is in the composite primary key.'
      );

    return {
      internalTable,
      relation,
      physicalName,
      tenantSchema,
      target,
      foreign_keys: foreign_keys.map((foreignKey) => this.toFkSpec(foreignKey, coRelationIdByTableName)),
    };
  }

  /**
   * Re-resolves the target FkSpec to whichever constraint currently matches it on this relation
   * (not the name recorded at normalize time - that name may belong to a different relation
   * entirely once replay lands), drops it, and creates the replacement.
   */
  protected async applyUpdateForeignKey(
    organizationId: string,
    normalized: {
      internalTable: InternalTable;
      relation: InternalTableRelation;
      physicalName: string;
      tenantSchema: string;
      target: FkSpec;
      foreign_keys: FkSpec[];
    },
    connectionManagers: Record<string, EntityManager>,
    migration: InternalTableMigration | null
  ) {
    const { internalTable, relation, physicalName, tenantSchema, target, foreign_keys } = normalized;
    const { appManager, tjdbManager } = connectionManagers;

    const referencedRelations = await this.resolveFkReferencedRelations(
      organizationId,
      foreign_keys,
      relation,
      appManager
    );
    const constraintName = await this.resolveFkConstraintName(
      organizationId,
      tenantSchema,
      relation,
      target,
      appManager
    );

    const tjdbQueryRunner = tjdbManager?.queryRunner || tjdbManager.connection.createQueryRunner();
    await tjdbQueryRunner.connect();
    await tjdbQueryRunner.startTransaction();

    try {
      await assertExistingNames(tjdbQueryRunner, tenantSchema, relation.id);
      await tjdbQueryRunner.dropForeignKey(physicalName, constraintName);

      const foreignKeys = foreign_keys.map(
        (fk) =>
          new TableForeignKey({
            columnNames: fk.column_names,
            referencedTableName: referencedRelations.get(fk.referenced_table).relationId,
            referencedColumnNames: fk.referenced_column_names,
            referencedSchema: tenantSchema,
            ...(fk.on_delete && { onDelete: fk.on_delete }),
            ...(fk.on_update && { onUpdate: fk.on_update }),
          })
      );
      foreignKeys.forEach(assertForeignKeyDefinition);
      await tjdbQueryRunner.createForeignKeys(physicalName, foreignKeys);

      // confirm() runs BEFORE commit, still on this same connection/transaction, so its own
      // introspection sees the not-yet-committed DDL (same-connection visibility) and, if it loses
      // its race with a peer's adjudicatePending (see confirm()'s own comment), the catch below
      // rolls back a transaction that is genuinely still open - never a commit already durable.
      await this.migrationRecorderService.confirm(migration, relation, tjdbQueryRunner);
      await tjdbQueryRunner.commitTransaction();
      await this.tooljetDbManager.query("NOTIFY pgrst, 'reload schema'");
      //@ts-expect-error queryRunner has property transactionDepth which is not defined in type EntityManager
      if (!tjdbQueryRunner?.transactionDepth || tjdbQueryRunner.transactionDepth < 1) await tjdbQueryRunner.release();
      return {
        statusCode: 200,
        message: 'Foreign key relation created successfully!',
      };
    } catch (err) {
      await this.migrationRecorderService.discard(migration, relation);
      await tjdbQueryRunner.rollbackTransaction();
      //@ts-expect-error queryRunner has property transactionDepth which is not defined in type EntityManager
      if (!tjdbQueryRunner?.transactionDepth || tjdbQueryRunner.transactionDepth < 1) await tjdbQueryRunner.release();
      if (err instanceof InvalidColumnDefinitionException) throw err;
      const referencedColumnInfoForError = [...referencedRelations.values()].map(({ relationId, tableName }) => ({
        id: relationId,
        tableName,
      }));

      throw new TooljetDatabaseError(
        err.message,
        {
          origin: 'update_foreign_key',
          // Raw Postgres error text names the physical relation, not the logical table - key on
          // relation.id so the translation actually matches what the driver reported.
          internalTables: [{ id: relation.id, tableName: internalTable.tableName }, ...referencedColumnInfoForError],
        },
        err
      );
    }
  }

  protected async deleteForeignKey(
    organizationId: string,
    params,
    connectionManagers: Record<string, EntityManager> = {
      appManager: this.manager,
      tjdbManager: this.tooljetDbManager,
    }
  ) {
    await this.settleBeforeChange(organizationId, params.table_name);
    const normalized = await this.normalizeDeleteForeignKey(organizationId, params);
    const migration = await this.migrationRecorderService.record(
      { action: 'delete_foreign_key', request: params, removes: [normalized.target] },
      normalized.internalTable,
      normalized.relation
    );
    return this.applyDeleteForeignKey(organizationId, normalized, connectionManagers, migration);
  }

  /**
   * Resolves table_name and turns the constraint named by `foreign_key_id` into an FkSpec. No DDL.
   */
  protected async normalizeDeleteForeignKey(
    organizationId: string,
    params
  ): Promise<{
    internalTable: InternalTable;
    relation: InternalTableRelation;
    physicalName: string;
    tenantSchema: string;
    target: FkSpec;
  }> {
    const { table_name, foreign_key_id } = params;
    const { internalTable, relation, physicalName } = await this.resolveTable(organizationId, table_name, undefined);
    const tenantSchema = findTenantSchema(organizationId);
    const target = await this.foreignKeyToFkSpec(organizationId, tenantSchema, relation.id, foreign_key_id);

    return { internalTable, relation, physicalName, tenantSchema, target };
  }

  /**
   * No transaction of its own: a single DROP CONSTRAINT is already atomic on the live path. During
   * replay `tjdbManager.queryRunner` is the batch's own already-open transaction, so the statement
   * still lands inside it and rolls back with the rest of the batch on a later migration's failure.
   */
  protected async applyDeleteForeignKey(
    organizationId: string,
    normalized: {
      internalTable: InternalTable;
      relation: InternalTableRelation;
      physicalName: string;
      tenantSchema: string;
      target: FkSpec;
    },
    connectionManagers: Record<string, EntityManager>,
    migration: InternalTableMigration | null
  ) {
    const { internalTable, relation, physicalName, tenantSchema, target } = normalized;
    const { appManager, tjdbManager } = connectionManagers;
    const constraintName = await this.resolveFkConstraintName(
      organizationId,
      tenantSchema,
      relation,
      target,
      appManager
    );

    const tjdbQueryRunner = tjdbManager?.queryRunner || tjdbManager.connection.createQueryRunner();

    try {
      await tjdbQueryRunner.connect();
      await assertExistingNames(tjdbQueryRunner, tenantSchema, relation.id);
      await tjdbQueryRunner.dropForeignKey(physicalName, constraintName);
      await this.tooljetDbManager.query("NOTIFY pgrst, 'reload schema'");
      await this.migrationRecorderService.confirm(migration, relation, tjdbQueryRunner);
      return {
        statusCode: 200,
        message: 'Foreign key relation deleted successfully!',
      };
    } catch (error) {
      await this.migrationRecorderService.discard(migration, relation);
      if (error instanceof InvalidColumnDefinitionException) throw error;
      throw new TooljetDatabaseError(
        error.message,
        {
          origin: 'delete_foreign_key',
          // Raw Postgres error text names the physical relation, not the logical table - key on
          // relation.id so the translation actually matches what the driver reported.
          internalTables: [{ id: relation.id, tableName: internalTable.tableName }],
        },
        error
      );
    } finally {
      // Same nesting guard as create/update foreign key - a runner reused from a caller's shared
      // transaction (replay) is not this call's to release; only a runner this call created itself
      // (transactionDepth < 1) gets torn down here.
      //@ts-expect-error queryRunner has property transactionDepth which is not defined in type EntityManager
      if (!tjdbQueryRunner?.transactionDepth || tjdbQueryRunner.transactionDepth < 1) await tjdbQueryRunner.release();
    }
  }

  protected toFkSpec(foreignKey: TooljetDatabaseForeignKey, coRelationIdByTableName: Record<string, string>): FkSpec {
    const { column_names, referenced_table_name, referenced_column_names, on_delete, on_update } = foreignKey;
    return {
      column_names,
      referenced_table: coRelationIdByTableName[referenced_table_name],
      referenced_column_names,
      ...(on_delete && { on_delete }),
      ...(on_update && { on_update }),
    };
  }

  /**
   * Display name -> co_relation_id, for every table a new foreign key names as `referenced_table_name`.
   * Existence-only: whether the referenced table has a relation in any particular environment is a
   * question for the relation this FkSpec eventually gets applied against, not this lookup.
   */
  protected async resolveForeignKeyReferenceIds(
    referencedTableNames: string[],
    organizationId: string,
    manager: EntityManager
  ): Promise<Record<string, string>> {
    if (!referencedTableNames.length) return {};
    const idsByName = await this.relationResolverService.resolveIdsByName(
      organizationId,
      referencedTableNames,
      undefined,
      manager
    );
    const tables = await manager.find(InternalTable, {
      where: { organizationId, id: In([...idsByName.values()]) },
      select: ['id', 'co_relation_id'],
    });

    const coRelationIdById = new Map(tables.map((table) => [table.id, table.co_relation_id]));
    const coRelationIdByTableName: Record<string, string> = {};
    for (const [name, id] of idsByName) coRelationIdByTableName[name] = coRelationIdById.get(id);

    const missing = referencedTableNames.filter((name) => !coRelationIdByTableName[name]);
    if (missing.length) {
      throw new BadRequestException(`Tables: ${missing.join(',')} - used for Foreign key reference was not found`);
    }

    return coRelationIdByTableName;
  }

  /**
   * Resolves each FkSpec's referenced_table (a co_relation_id) to the relation representing it in
   * the same (environment_id, branch_id) as `relation` - the same per-id sibling lookup
   * resolveForeignKeyDetailsForApply uses, batched over the distinct co_relation_ids in
   * `foreignKeys`. A referenced table with no relation there would let a foreign key point outside
   * the relation's own environment, so resolveSiblingByCoRelationId fails closed rather than
   * letting this skip it.
   */
  protected async resolveFkReferencedRelations(
    organizationId: string,
    foreignKeys: FkSpec[],
    relation: InternalTableRelation,
    manager: EntityManager
  ): Promise<Map<string, { relationId: string; tableName: string }>> {
    const resolved = new Map<string, { relationId: string; tableName: string }>();
    if (!foreignKeys.length) return resolved;

    const coRelationIds = [...new Set(foreignKeys.map((fk) => fk.referenced_table))];
    for (const coRelationId of coRelationIds) {
      const siblingRelation = await this.relationResolverService.resolveSiblingByCoRelationId(
        organizationId,
        coRelationId,
        relation.environmentId,
        relation.branchId,
        manager
      );
      resolved.set(coRelationId, {
        relationId: siblingRelation.id,
        tableName: siblingRelation.internalTable.tableName,
      });
    }
    return resolved;
  }

  /**
   * Forward direction: the constraint named `foreignKeyId` on the relation `relationId`, described
   * structurally. Only used to identify which foreign key a request means - never carries
   * on_delete/on_update, since dropping a constraint doesn't need its old policy.
   */
  protected async foreignKeyToFkSpec(
    organizationId: string,
    tenantSchema: string,
    relationId: string,
    foreignKeyId: string
  ): Promise<FkSpec> {
    const foreignKeys = await fetchForeignKeys(this.tooljetDbManager, tenantSchema, relationId);
    const match = foreignKeys.find((fk) => fk.name === foreignKeyId);
    if (!match) throw new NotFoundException(`Foreign key "${foreignKeyId}" not found on table "${relationId}"`);

    const logicalIdByRelationId = await this.relationResolverService.resolveLogicalIds(
      organizationId,
      [match.referenced_table],
      this.manager
    );
    const referencedLogicalId = logicalIdByRelationId.get(match.referenced_table);
    const referencedInternalTable =
      referencedLogicalId &&
      (await this.manager.findOne(InternalTable, {
        where: { organizationId, id: referencedLogicalId },
      }));
    if (!referencedInternalTable) {
      throw new InternalServerErrorException(
        `Foreign key "${foreignKeyId}" references relation "${match.referenced_table}", which does not resolve to a known internal table`
      );
    }

    return {
      column_names: match.column_names,
      referenced_table: referencedInternalTable.co_relation_id,
      referenced_column_names: match.referenced_column_names,
    };
  }

  /**
   * Reverse direction: which constraint on the relation `relation` currently matches `target`
   * structurally (same columns, same referenced relation). This is
   * looked up fresh every time rather than reusing the name recorded when `target` was built -
   * that name may not even exist on this relation once replay applies the same FkSpec against a
   * different one. No match means the request names a foreign key this relation doesn't have;
   * that must fail rather than silently do nothing.
   */
  protected async resolveFkConstraintName(
    organizationId: string,
    tenantSchema: string,
    relation: InternalTableRelation,
    target: FkSpec,
    manager: EntityManager
  ): Promise<string> {
    const referencedRelations = await this.resolveFkReferencedRelations(organizationId, [target], relation, manager);
    const referencedRelationId = referencedRelations.get(target.referenced_table).relationId;

    const foreignKeys = await fetchForeignKeys(this.tooljetDbManager, tenantSchema, relation.id);
    const candidates = foreignKeys.filter(
      (fk) =>
        fk.referenced_table === referencedRelationId && sameOrderedColumnList(fk.column_names, target.column_names)
    );
    // The referenced columns only choose between keys: one of them may have been renamed since `target` was recorded.
    const match =
      candidates.find((fk) => sameOrderedColumnList(fk.referenced_column_names, target.referenced_column_names)) ??
      candidates[0];

    if (!match) {
      throw new NotFoundException(`No matching foreign key found on table "${relation.id}"`);
    }
    return match.name;
  }

  protected async checkIfForeignKeyReferencedColumnsAreFromCompositePrimaryKey(
    foreignKeys,
    organizationId,
    connectionManagers: Record<string, EntityManager> = {
      appManager: this.manager,
      tjdbManager: this.tooljetDbManager,
    }
  ) {
    if (!foreignKeys.length) return;
    let isFKfromCompositePK = false;
    for (const foreignKeyDetails of foreignKeys) {
      const { referenced_table_name = '', referenced_column_names = [] } = foreignKeyDetails;
      // DDL path (foreign key create/edit validation) - always development, no environment key needed here.
      const referencedTableMetaData = await this.viewTable(
        organizationId,
        { table_name: referenced_table_name },
        connectionManagers
      );
      const { columns = [] } = referencedTableMetaData;
      const pkColumnList = [];

      if (columns.length) {
        columns.forEach((column: any) => {
          const { constraints_type = {} } = column;
          if (constraints_type?.is_primary_key) pkColumnList.push(column.column_name);
        });
      }

      if (
        pkColumnList.length > 1 &&
        referenced_column_names.some((referencedColumnName) => pkColumnList.includes(referencedColumnName))
      ) {
        isFKfromCompositePK = true;
      }
    }
    return isFKfromCompositePK;
  }

  // --- Replay: reapplies a table's own migration chain against a different (empty) relation for
  // the same logical table, e.g. the target of a promote. No controller route, no licence check,
  // no environment resolution beyond the sibling lookup apply() already does. ---

  /**
   * Replays `migrationIds` against `targetRelation` in (sequence, created_at, co_relation_id) order, reproducing the
   * source's shape - including column identity - without minting anything new: every uuid a
   * migration minted the first time it ran is already sitting in that migration's own
   * `resulting_schema` (confirm() writes it there), so this reads it instead of calling uuidv4()
   * again. Reading identity from each migration's own snapshot rather than "whatever the source
   * relation currently looks like" also means a later rename on the source can't corrupt replay of
   * an earlier migration in the same chain.
   *
   * Ticks the real chain, not a synthetic stand-in: one pending application per member of
   * `migrationIds` is recorded against `targetRelation` before the DDL runs and flipped to
   * confirmed once it commits - no new `internal_table_migrations` row is minted for the replay,
   * and none of the source migrations' `resulting_schema` (authoring-time truth) is touched.
   *
   * Atomicity is per migration, not per batch: each migration gets its own app-DB + TJDB
   * transaction, committed and confirmed before the next one replays. This is deliberate, not a
   * shortcut - replayRawSqlMigration always opens its own tenant connection (raw SQL must never run
   * as admin, replay included), so a structured migration's DDL sitting uncommitted in a shared
   * batch transaction would be invisible to a raw_sql migration replayed right after it in the same
   * batch. A failure partway through discards only the pending rows this call never reached
   * (`discardApplications`, never the ones already confirmed or claimed by a raw SQL run) and rethrows, leaving the batch
   * resumable from exactly that migration on the next promote - never skipped, since an applied set
   * with a gap would let a later migration's missing-set computation apply it onto a target still
   * missing its prerequisite.
   */
  async applyMigrations(
    migrationIds: string[],
    targetRelation: InternalTableRelation,
    connectionManagers: Record<ConnectionManagerKey, EntityManager> = {
      appManager: this.manager,
      tjdbManager: this.tooljetDbManager,
    },
    // `alsoInHistory`: migrations of this history that don't run now. They count for which keys it ends with.
    // `releaseKeysFrom`: relations whose keys to this table a drop in this batch may remove first. Such a drop is
    // refused when the table has a change that isn't in the history given.
    options: { alsoInHistory?: string[]; releaseKeysFrom?: string[] } = {}
  ): Promise<void> {
    if (!migrationIds.length) return;
    const { appManager, tjdbManager } = connectionManagers;

    const targetInternalTable = await appManager.findOne(InternalTable, {
      where: { id: targetRelation.internalTableId },
      withDeleted: true,
    });
    if (!targetInternalTable) throw new NotFoundException('Internal table not found for replay target');
    const organizationId = targetInternalTable.organizationId;

    const migrations = await this.loadMigrationsInOrder(migrationIds, appManager);
    // Before anything is recorded, so that a refusal leaves no trace.
    this.assertNoSqlToRun(migrations);

    // Thread `appManager` through every recorder call: when a data migration drives applyMigrations
    // (rollout migration B's foreign-key pass), the recorder's own injected manager is a different
    // pool that cannot see the migration transaction's uncommitted internal_table* rows.
    await this.migrationRecorderService.assertSettled(targetInternalTable, targetRelation, appManager);
    await this.migrationRecorderService.recordApplications(migrationIds, targetRelation, appManager);

    const queryRunner = appManager?.queryRunner || appManager.connection.createQueryRunner();
    const tjdbQueryRunner = tjdbManager?.queryRunner || tjdbManager.connection.createQueryRunner();
    await queryRunner.connect();
    await tjdbQueryRunner.connect();

    // Per-migration commit, not one transaction around the whole batch: replayRawSqlMigration runs
    // on its own tenant connection (raw SQL must never run as admin, replay included), so an
    // uncommitted structured change earlier in this same batch is invisible to it. Committing after
    // each migration - and confirming it immediately - makes every later migration in the batch see
    // everything before it, and turns a mid-batch failure into a resume point instead of a wipe:
    // discardApplications only touches the pending rows this call never got to.
    const remainingIds = new Set(migrationIds);
    // An incremental promote replays only what the target is missing, so the first migration's "before"
    // is the confirmed migration ahead of it in the chain, not nothing.
    let priorSchema: TableSchemaSnapshot | null = await this.schemaBeforeFirstMigration(
      migrations[0],
      targetRelation,
      appManager
    );
    let appliedAny = false;

    try {
      const sharedConnectionManagers = { appManager: queryRunner.manager, tjdbManager: tjdbQueryRunner.manager };
      const history = [...migrationIds, ...(options.alsoInHistory ?? [])];
      const lost = await this.findLostForeignKeyParents(history, targetRelation, organizationId, appManager);
      for (const sourceMigration of migrations) {
        // The runner remembers a table's columns and doesn't see what raw SQL changed on its own connection.
        tjdbQueryRunner.loadedTables = [];
        await queryRunner.startTransaction();
        await tjdbQueryRunner.startTransaction();
        try {
          const { action: replayed } = (sourceMigration.payload ?? {}) as Partial<StructuredMigrationPayload>;
          // Ahead of the DDL: a key to the table itself resolves only through a live relation.
          if (sourceMigration.kind === 'baseline' || replayed === 'create_table') {
            await this.restoreDroppedRelation(organizationId, targetRelation, history, queryRunner.manager);
          }
          if (sourceMigration.kind === 'baseline') {
            await this.replayBaselineMigration(
              sourceMigration,
              organizationId,
              targetRelation,
              sharedConnectionManagers,
              lost
            );
          } else if (sourceMigration.kind === 'raw_sql') {
            await this.replayRawSqlMigration(
              sourceMigration,
              targetInternalTable,
              targetRelation,
              sharedConnectionManagers,
              appManager
            );
          } else {
            const { action } = sourceMigration.payload as StructuredMigrationPayload;
            if (action === 'drop_table' && options.releaseKeysFrom) {
              await this.assertNoOtherChanges(targetRelation, targetInternalTable, history, queryRunner.manager);
              await this.releaseForeignKeys(
                targetRelation,
                organizationId,
                options.releaseKeysFrom,
                sharedConnectionManagers
              );
            }
            await this.replayStructuredMigration(
              sourceMigration,
              priorSchema,
              organizationId,
              targetRelation,
              sharedConnectionManagers,
              lost
            );
          }
          await queryRunner.commitTransaction();
          await tjdbQueryRunner.commitTransaction();
        } catch (err) {
          await rollbackQuietly(queryRunner, this.tableOperationsLogger);
          await rollbackQuietly(tjdbQueryRunner, this.tableOperationsLogger);
          throw err;
        }

        appliedAny = true;
        remainingIds.delete(sourceMigration.id);
        // A raw SQL line is confirmed with its columns, right after its own commit.
        if (sourceMigration.kind !== 'raw_sql') {
          await this.migrationRecorderService.confirmApplications([sourceMigration.id], targetRelation, appManager);
        }
        priorSchema = sourceMigration.resultingSchema;
      }

      await this.tooljetDbManager.query("NOTIFY pgrst, 'reload schema'");
    } catch (err) {
      // Never skip: only the pending ids this call never reached are discarded, not the ones
      // already confirmed above - an applied set with a gap would make a later promote's missing-set
      // computation apply a downstream migration onto a target that never got its prerequisite.
      // Failing here must not replace the error that stopped the replay.
      const log = (error: Error) => this.tableOperationsLogger.error(`Replay cleanup failed: ${error.message}`);
      await this.migrationRecorderService
        .discardApplications(Array.from(remainingIds), targetRelation, appManager)
        .catch(log);
      // The schema did change for whatever committed before the failure - a partial-failure caller
      // still needs PostgREST to see it.
      if (appliedAny) await this.tooljetDbManager.query("NOTIFY pgrst, 'reload schema'").catch(log);

      // TooljetDatabaseError's constructor assumes a QueryFailedError shape (it indexes
      // err.driverError) and throws a TypeError on anything else - a fail-closed NotFoundException
      // from a sibling resolver, e.g., would otherwise crash the wrap instead of surfacing itself.
      if (!(err instanceof QueryFailedError)) throw err;
      throw new TooljetDatabaseError(
        err.message,
        {
          origin: 'apply_migrations',
          internalTables: [{ id: targetRelation.id, tableName: targetInternalTable.tableName }],
        },
        err
      );
    } finally {
      //@ts-expect-error queryRunner has property transactionDepth which is not defined in type EntityManager
      if (!queryRunner?.transactionDepth || queryRunner.transactionDepth < 1) await queryRunner.release();
      //@ts-expect-error queryRunner has property transactionDepth which is not defined in type EntityManager
      if (!tjdbQueryRunner?.transactionDepth || tjdbQueryRunner.transactionDepth < 1) await tjdbQueryRunner.release();
    }
  }

  /**
   * A history can create a table again after dropping it. The drop marked the relation and retired or renamed the
   * registry row, so both come back under the table's name; the applications recorded so far stay. A name taken
   * meanwhile gives a temporary one, in the shape a pull renames.
   */
  private async restoreDroppedRelation(
    organizationId: string,
    target: InternalTableRelation,
    history: string[],
    manager: EntityManager
  ): Promise<void> {
    await this.lockRegistryRow(target.internalTableId, manager);
    const relation = await manager.findOne(InternalTableRelation, {
      where: { id: target.id, droppedAt: Not(IsNull()) },
    });
    if (!relation) return;

    const table = await manager.findOneOrFail(InternalTable, {
      where: { id: relation.internalTableId, organizationId },
      withDeleted: true,
    });
    const environment = await manager.findOneByOrFail(AppEnvironment, { id: relation.environmentId });
    await this.assertDroppedByThisHistory(environment, relation, history, manager);
    const branch = await manager.findOneByOrFail(WorkspaceBranch, { id: relation.branchId });
    const suffix = offDefaultTableName('', table.id);
    let name = relation.tableName ?? table.tableName;
    if (name.endsWith(suffix)) name = name.slice(0, -suffix.length);

    const takesRegistryName = environment.priority === 1 && branch.isDefault && relation.tableName === null;
    const holders: unknown[] = await manager.query(
      `SELECT 1 FROM internal_tables it
         LEFT JOIN internal_table_relations r
           ON r.internal_table_id = it.id AND r.environment_id = $3 AND r.branch_id = $4 AND r.dropped_at IS NULL
        WHERE it.organization_id = $1 AND it.id <> $2 AND it.deleted_at IS NULL
          AND (COALESCE(r.table_name, it.table_name) = $5 AND r.id IS NOT NULL OR $6 AND it.table_name = $5)`,
      // The registry name counts only for a relation that takes its name from it.
      [organizationId, table.id, relation.environmentId, relation.branchId, name, takesRegistryName]
    );
    if (holders.length) name = `${name.slice(0, 86)}_${uuidv4().slice(0, 8)}`;

    // The default branch's development name lives on the registry row, every other name on the relation.
    const pin = takesRegistryName ? null : name;
    let registryName = table.tableName;
    if (pin === null) registryName = name;
    else if (table.deletedAt && !branch.isDefault) registryName = offDefaultTableName(name, table.id);

    await this.releaseStalePins(organizationId, [name], manager);
    await manager.query(
      `UPDATE internal_table_relations SET dropped_at = NULL, dropped_in_git = false, table_name = $2 WHERE id = $1`,
      [relation.id, pin]
    );
    await manager.query(`UPDATE internal_tables SET deleted_at = NULL, table_name = $2 WHERE id = $1`, [
      table.id,
      registryName,
    ]);
  }

  /**
   * A table someone dropped meanwhile stays dropped: the change applied last to the relation has to be a drop of the
   * history being replayed. A user's drop is recorded on development only and takes every environment's relation, so
   * above it the development relation tells.
   */
  private async assertDroppedByThisHistory(
    environment: AppEnvironment,
    relation: InternalTableRelation,
    history: string[],
    manager: EntityManager
  ): Promise<void> {
    if (environment.priority > 1) {
      const inDevelopment: unknown[] = await manager.query(
        `SELECT 1 FROM internal_table_relations r JOIN app_environments e ON e.id = r.environment_id
          WHERE r.internal_table_id = $1 AND r.branch_id = $2 AND r.dropped_at IS NULL AND e.priority = 1`,
        [relation.internalTableId, relation.branchId]
      );
      if (!inDevelopment.length) throw droppedMeanwhile();
    }

    // By when they were applied: a pull can run a drop that sorts before lines the relation already has. Lines
    // recorded together keep their history order.
    const applied = await manager
      .createQueryBuilder(InternalTableMigration, 'm')
      .innerJoin(InternalTableMigrationApplication, 'a', 'a.migration_id = m.id')
      .where('a.relation_id = :relationId AND a.applied_at IS NOT NULL', { relationId: relation.id })
      .orderBy('a.appliedAt')
      .addOrderBy('m.sequence')
      .addOrderBy('m.createdAt')
      .getMany();
    // A revert pair runs nothing, so it says nothing about the table.
    const reverted = new Set(applied.map((migration) => migration.revertsMigrationId));
    const last = applied.filter((migration) => !migration.revertsMigrationId && !reverted.has(migration.id)).pop();
    const action = (last?.payload as Partial<StructuredMigrationPayload> | undefined)?.action;
    if (action !== 'drop_table' || !history.includes(last.id)) throw droppedMeanwhile();
  }

  /** Until the transaction ends no other change can be recorded for the relation: that updates or references its row. */
  private async assertNoOtherChanges(
    relation: InternalTableRelation,
    table: InternalTable,
    history: string[],
    manager: EntityManager
  ): Promise<void> {
    await this.lockRegistryRow(table.id, manager);
    await manager.query(`SELECT 1 FROM internal_table_relations WHERE id = $1 FOR UPDATE`, [relation.id]);
    const others: unknown[] = await manager.query(
      `SELECT 1 FROM internal_table_migration_applications
        WHERE relation_id = $1 AND NOT (migration_id = ANY($2::uuid[])) LIMIT 1`,
      [relation.id, history]
    );
    if (!others.length) return;
    const name = (relation.tableName ?? table.tableName).replace(`_${table.id}`, '');
    throw new ConflictException(`${name} was changed while it was being pulled; pull again`);
  }

  /**
   * Removes the keys into `target` from the relations named, ahead of its drop and in the same transaction. Any other
   * key is one the caller can't account for, so it stays and the drop is refused by the table's name.
   */
  private async releaseForeignKeys(
    target: InternalTableRelation,
    organizationId: string,
    releaseKeysFrom: string[],
    { appManager, tjdbManager }: Record<string, EntityManager>
  ): Promise<void> {
    const tenantSchema = findTenantSchema(organizationId);
    const keys: { conname: string; relation_id: string }[] = await tjdbManager.query(
      `SELECT c.conname, child.relname AS relation_id
         FROM pg_constraint c JOIN pg_class child ON child.oid = c.conrelid
        WHERE c.contype = 'f' AND c.confrelid = to_regclass($1) AND c.conrelid <> c.confrelid`,
      [`"${tenantSchema}"."${target.id}"`]
    );
    for (const key of keys.filter((key) => releaseKeysFrom.includes(key.relation_id))) {
      await tjdbManager.query(
        `ALTER TABLE ${quoteIdentifier(tenantSchema)}.${quoteIdentifier(key.relation_id)}
          DROP CONSTRAINT ${quoteIdentifier(key.conname)}`
      );
    }
    const kept = keys.filter((key) => !releaseKeysFrom.includes(key.relation_id));
    if (!kept.length) return;

    const referencing: { name: string }[] = await appManager.query(
      `SELECT replace(COALESCE(r.table_name, it.table_name), '_' || it.id, '') AS name
         FROM internal_table_relations r JOIN internal_tables it ON it.id = r.internal_table_id
        WHERE r.id = ANY($1::uuid[]) AND r.dropped_at IS NULL`,
      [kept.map((key) => key.relation_id)]
    );
    // A table left without a relation row is named by its physical table.
    const names = referencing.length ? referencing.map((table) => table.name) : kept.map((key) => key.relation_id);
    throw new BadRequestException(
      `${names.join(', ')} still has a foreign key to this table that git doesn't account for; remove it and push, ` +
        'then pull again'
    );
  }

  /** A raw SQL line can't run while SQL mode is disabled, and otherwise only where a person asked for it. */
  assertNoSqlToRun(migrations: { kind: string; name?: string | null }[]): void {
    const rawSql = migrations.find((migration) => migration.kind === 'raw_sql');
    if (!rawSql) return;
    const name = rawSql.name ?? 'Raw SQL migration';
    if (isSQLModeDisabled()) throw new BadRequestException(`"${name}" is a SQL migration, and SQL mode is disabled`);
    if (!RequestContext.isAttended) throw new WaitingTableException(name);
  }

  /**
   * The recorded schema just before `first` in its table's chain, or null when `first` starts it.
   * Only a predecessor with a confirmed application on `targetRelation` counts: `applyMigrations`
   * has already recorded the whole batch as pending by now, and a fork sibling the target skipped
   * must not stand in for the migration the target actually ran.
   */
  private async schemaBeforeFirstMigration(
    first: InternalTableMigration | undefined,
    targetRelation: InternalTableRelation,
    appManager: EntityManager
  ): Promise<TableSchemaSnapshot | null> {
    if (!first) return null;
    const candidates = await appManager.find(InternalTableMigration, {
      where: {
        internalTableId: first.internalTableId,
        sequence: LessThanOrEqual(first.sequence),
        resultingSchema: Not(IsNull()),
      },
    });
    if (!candidates.length) return null;
    const confirmed = await appManager.find(InternalTableMigrationApplication, {
      where: {
        relationId: targetRelation.id,
        migrationId: In(candidates.map((candidate) => candidate.id)),
        appliedAt: Not(IsNull()),
      },
    });
    const confirmedIds = new Set(confirmed.map((application) => application.migrationId));
    const predecessors = candidates
      .filter((candidate) => confirmedIds.has(candidate.id) && compareMigrationOrder(candidate, first) < 0)
      .sort(compareMigrationOrder);
    return predecessors[predecessors.length - 1]?.resultingSchema ?? null;
  }

  /**
   * Every uuid replay relies on - a column's identity, an FK's referenced table - comes from
   * reading a migration's own `resulting_schema`, never minting fresh. A migration whose authoring
   * was never confirmed (`resulting_schema IS NULL`: still pending, or a crash that hasn't been
   * adjudicated) has nothing there to read, so every one of those lookups would silently resolve
   * to `undefined` and get written into the target relation's identity map with no error. Fail
   * before any DDL runs rather than let that happen.
   */
  private async loadMigrationsInOrder(
    migrationIds: string[],
    appManager: EntityManager
  ): Promise<InternalTableMigration[]> {
    const migrations = await appManager.find(InternalTableMigration, { where: { id: In(migrationIds) } });
    const unconfirmed = migrations.find((migration) => migration.resultingSchema === null);
    if (unconfirmed) {
      throw new BadRequestException(`Migration ${unconfirmed.id} has not been confirmed, cannot be replayed`);
    }
    return migrations.sort(compareMigrationOrder);
  }

  /**
   * The parents replay leaves every key to out: not live where the table is replayed, and the history itself removes
   * those keys. The history is what `targetRelation` has plus `migrationIds`. `recorded` holds the ids the schemas name.
   */
  private async findLostForeignKeyParents(
    migrationIds: string[],
    targetRelation: InternalTableRelation,
    organizationId: string,
    appManager: EntityManager
  ): Promise<LostParents> {
    const { internalTableId } = targetRelation;
    const all = await appManager.find(InternalTableMigration, {
      where: { internalTableId, resultingSchema: Not(IsNull()) },
    });
    const applied = await appManager.findBy(InternalTableMigrationApplication, {
      relationId: targetRelation.id,
      appliedAt: Not(IsNull()),
    });
    const inHistory = new Set([...migrationIds, ...applied.map((application) => application.migrationId)]);
    const migrations = all.filter((migration) => inHistory.has(migration.id)).sort(compareMigrationOrder);
    const ids = [
      ...new Set(
        migrations.flatMap(
          ({ resultingSchema }) => resultingSchema.foreign_keys?.map((key) => key.referenced_table) ?? []
        )
      ),
    ];
    const parents = await findForeignKeyParents(appManager, organizationId, ids, targetRelation.branchId);
    const coRelationIdOf = (id: string) => parentCoRelationId(id, parents);
    const toLine = (migration: InternalTableMigration) => keyHistoryLine(migration, coRelationIdOf);
    const history = foreignKeyHistory(migrations.map(toLine), all.map(toLine));
    const after = history.get(migrations[migrations.length - 1]?.id)?.after ?? [];
    const kept = new Set(after.map((key) => key.referenced_table));
    const gone = ids.map(coRelationIdOf).filter((coRelationId) => coRelationId && !kept.has(coRelationId));
    const live: { co_relation_id: string }[] = gone.length
      ? await appManager.query(
          `SELECT it.co_relation_id::text AS co_relation_id
             FROM internal_tables it
             JOIN internal_table_relations r ON r.internal_table_id = it.id
            WHERE it.organization_id = $1 AND it.deleted_at IS NULL AND it.co_relation_id::text = ANY($2::text[])
              AND r.environment_id = $3 AND r.branch_id = $4 AND r.dropped_at IS NULL`,
          [organizationId, gone, targetRelation.environmentId, targetRelation.branchId]
        )
      : [];
    const present = new Set(live.map((row) => row.co_relation_id));
    const coRelationIds = new Set(gone.filter((coRelationId) => !present.has(coRelationId)));
    return { recorded: new Set(ids.filter((id) => coRelationIds.has(coRelationIdOf(id)))), coRelationIds, history };
  }

  /** Substitutes `refs`/`{{self}}` into the stored DDL and runs it, then copies the payload's
   * column-uuid map onto the target relation - a baseline never mints, it only carries forward
   * identity the source table already had. */
  private async replayBaselineMigration(
    sourceMigration: InternalTableMigration,
    organizationId: string,
    targetRelation: InternalTableRelation,
    connectionManagers: Record<string, EntityManager>,
    lost: LostParents
  ): Promise<void> {
    const { appManager, tjdbManager } = connectionManagers;
    const payload = sourceMigration.payload as {
      ddl: string;
      refs: Record<string, string>;
      column_uuids?: Record<string, string>;
    };
    const tjdbQueryRunner = tjdbManager.queryRunner;

    const refs = Object.entries(payload.refs ?? {});
    const lostRefs = refs
      .filter(([, coRelationId]) => lost.coRelationIds.has(coRelationId))
      .map(([name]) => `{{${name}}}`);
    // One statement per key.
    const recorded = lostRefs.length
      ? payload.ddl
          .split(';\n')
          .filter((statement) => !lostRefs.some((ref) => statement.includes(ref)))
          .join(';\n')
      : payload.ddl;
    const resolvedIdByPlaceholder = await this.resolveRefPlaceholders(
      Object.fromEntries(refs.filter(([name]) => !lostRefs.includes(`{{${name}}}`))),
      organizationId,
      targetRelation,
      appManager
    );
    // Temporary: baselines hardcode the authoring workspace's schema name, so one pulled from another
    // workspace is retargeted here. Goes when baselines are stored schema-free.
    const ddl = this.resolvePlaceholders(recorded, resolvedIdByPlaceholder, sourceMigration.id).replace(
      /"workspace_[0-9a-f-]{36}"/g,
      `"${findTenantSchema(organizationId)}"`
    );
    await tjdbQueryRunner.query(ddl);

    if (!isSQLModeDisabled()) {
      await transferTableOwnershipToTenant(
        tjdbQueryRunner,
        findTenantSchema(organizationId),
        targetRelation.id,
        `user_${organizationId}`
      );
    }

    if (payload.column_uuids && Object.keys(payload.column_uuids).length) {
      const columnNames = { ...(targetRelation.configurations?.columns?.column_names || {}), ...payload.column_uuids };
      const columnConfigurations = { ...(targetRelation.configurations?.columns?.configurations || {}) };
      for (const uuid of Object.values(payload.column_uuids)) columnConfigurations[uuid] ??= {};
      targetRelation.configurations = { columns: { column_names: columnNames, configurations: columnConfigurations } };
      await appManager.save(targetRelation);
    }
  }

  /** Resolves `refs`/`{{self}}` to concrete relation ids against `targetRelation`'s own
   * environment/branch - shared by every replay path that substitutes placeholders
   * (`replayBaselineMigration`, `replayRawSqlMigration`), so a sibling lookup can't drift between them.
   * `self` is seeded last, after the `refs` loop: `self` always means this table's own relation, even
   * if the caller's `refs` map also has a `self` key (same rule B1's authoring-time
   * `substitutePlaceholders` enforces - a `refs.self` entry must not be able to override it). */
  private async resolveRefPlaceholders(
    refs: Record<string, string> | undefined,
    organizationId: string,
    targetRelation: InternalTableRelation,
    appManager: EntityManager,
    sql?: string
  ): Promise<Map<string, string>> {
    const resolvedIdByPlaceholder = new Map<string, string>();
    for (const [placeholder, coRelationId] of Object.entries(refs || {})) {
      const sibling = await this.relationResolverService.resolveSiblingByCoRelationId(
        organizationId,
        coRelationId,
        targetRelation.environmentId,
        targetRelation.branchId,
        appManager
      );
      resolvedIdByPlaceholder.set(placeholder, sibling.id);
    }
    // ponytail: a raw SQL migration recorded before `{{table.<name>}}` was listed in refs; found by current name
    for (const tableName of tablePlaceholderNames(sql ?? '')) {
      if (resolvedIdByPlaceholder.has(`table.${tableName}`)) continue;
      const internalTable = await this.findTableByName(organizationId, tableName, undefined, appManager);
      if (!internalTable) throw new NotFoundException('Internal table not found: ' + tableName);
      const sibling = await this.relationResolverService.resolveSiblingByCoRelationId(
        organizationId,
        internalTable.co_relation_id,
        targetRelation.environmentId,
        targetRelation.branchId,
        appManager
      );
      resolvedIdByPlaceholder.set(`table.${tableName}`, sibling.id);
    }
    resolvedIdByPlaceholder.set('self', targetRelation.id);
    return resolvedIdByPlaceholder;
  }

  private resolvePlaceholders(
    ddlOrSql: string,
    resolvedIdByPlaceholder: Map<string, string>,
    migrationId: string
  ): string {
    return ddlOrSql.replace(/\{\{([\w.-]+)\}\}/g, (_match, key) => {
      const resolved = resolvedIdByPlaceholder.get(key);
      if (!resolved) throw new Error(`Unresolved placeholder "{{${key}}}" in migration ${migrationId}`);
      return resolved;
    });
  }

  /**
   * Executes a raw SQL migration's stored statement against `targetRelation` as the workspace's own
   * tenant role, on its own connection - never `tjdbQueryRunner`, the admin connection every other
   * replay path uses. This is the one place replay must not reuse the ambient admin connection every
   * other `apply*`/`replay*` method gets handed, since raw SQL's whole reason for existing is to
   * never run as admin, including on replay.
   *
   * It runs once. The line is claimed with the transaction's number, committed on `claimManager` (outside the replay's
   * open transaction) before the SQL runs, and finished after the commit by the same `finishRawSql` that authoring
   * uses, so replay can't drift from what authoring records. Returning means it ran and is confirmed.
   */
  private async replayRawSqlMigration(
    sourceMigration: InternalTableMigration,
    targetInternalTable: InternalTable,
    targetRelation: InternalTableRelation,
    connectionManagers: Record<string, EntityManager>,
    claimManager: EntityManager
  ): Promise<void> {
    const { organizationId } = targetInternalTable;
    const { appManager } = connectionManagers;
    const payload = sourceMigration.payload as { sql: string; refs: Record<string, string> };

    const resolvedIdByPlaceholder = await this.resolveRefPlaceholders(
      payload.refs,
      organizationId,
      targetRelation,
      appManager,
      payload.sql
    );
    const sql = this.resolvePlaceholders(payload.sql, resolvedIdByPlaceholder, sourceMigration.id);

    const tjdbTenantConfigs = await appManager.findOne(OrganizationTjdbConfigurations, { where: { organizationId } });
    if (!tjdbTenantConfigs) throw new NotFoundException(`Tooljet database schema configuration doesn't exist`);
    const { pgPassword, pgUser } = tjdbTenantConfigs;
    const tjdbPassKey = await decryptTooljetDatabasePassword(pgPassword);
    const tenantSchema = findTenantSchema(organizationId);
    const { tooljetDbTenantConnection } = await createTooljetDatabaseConnection(tjdbPassKey, pgUser, tenantSchema);

    // Same pattern as the authoring path in tooljet-db-raw-sql-migration.service.ts, and for the same
    // reason: `SET LOCAL` only holds for the life of an explicit transaction, so search_path,
    // lock_timeout and the migration SQL all have to run on one QueryRunner's connection inside one
    // transaction - calling `.query()` on the DataSource instead hands each statement a different
    // pooled connection, silently dropping both settings.
    const tjdbQueryRunner = tooljetDbTenantConnection.createQueryRunner();
    await tjdbQueryRunner.connect();
    await tjdbQueryRunner.startTransaction();

    let isClaimed = false;
    try {
      await tjdbQueryRunner.query(`SET search_path TO "${tenantSchema}"`);
      await tjdbQueryRunner.query(`SET LOCAL lock_timeout = '3s'`);
      const claim = await this.migrationRecorderService.transactionClaim(tjdbQueryRunner);
      isClaimed = await this.migrationRecorderService.claimApplication(
        sourceMigration.id,
        targetRelation.id,
        claim,
        claimManager
      );
      if (!isClaimed) {
        throw new ConflictException(
          `Another run of '${sourceMigration.name}' on ${targetInternalTable.tableName} is in progress`
        );
      }
      await tjdbQueryRunner.query(sql);
      // A crash must not lose SQL that gets recorded as applied, whatever the SQL itself set.
      await tjdbQueryRunner.query('SET synchronous_commit = on');
      await tjdbQueryRunner.commitTransaction();
      await this.migrationRecorderService.finishRawSql(sourceMigration.id, targetRelation, claimManager);
    } catch (err) {
      await rollbackQuietly(tjdbQueryRunner, this.tableOperationsLogger);
      if (!isClaimed) throw err;
      const outcome = await this.migrationRecorderService.settleRun(
        sourceMigration.id,
        targetInternalTable,
        targetRelation,
        claimManager
      );
      // Committed after all: the batch goes on.
      if (outcome !== 'applied') throw err;
    } finally {
      await tjdbQueryRunner.release();
      await tooljetDbTenantConnection.destroy();
    }
  }

  /**
   * Reassembles the shape `apply*` expects from a structured migration's stored `{action,
   * request}`, then calls the exact same `apply*` method perform() calls - never a copy of it.
   * `priorSchema`/the migration's own `resultingSchema` (both real TableSchemaSnapshots, built by
   * confirm() the first time this migration ran) stand in for normalize()'s uuid minting: a column
   * this migration inserted is looked up by name in its own resultingSchema, one it edited or
   * deleted is looked up by its old name in the prior migration's resultingSchema. Nothing here
   * calls uuidv4().
   */
  private async replayStructuredMigration(
    sourceMigration: InternalTableMigration,
    priorSchema: TableSchemaSnapshot | null,
    organizationId: string,
    targetRelation: InternalTableRelation,
    connectionManagers: Record<string, EntityManager>,
    lost: LostParents
  ): Promise<void> {
    const { appManager } = connectionManagers;
    const { action, request } = sourceMigration.payload as StructuredMigrationPayload;
    const postSchema = sourceMigration.resultingSchema as TableSchemaSnapshot | null;
    // The previous line's ids, and the target's own where that line has none. Without SQL mode the target's own come
    // first: a rename and its revert may not have run here, and the recorded schema has the revert's id.
    const recordedIds = Object.fromEntries(
      (priorSchema?.columns ?? []).filter((column) => column.uuid).map((column) => [column.name, column.uuid])
    );
    const ownIds = targetRelation.configurations?.columns?.column_names ?? {};
    const idsBefore: Record<string, string> = isSQLModeDisabled()
      ? { ...recordedIds, ...ownIds }
      : { ...ownIds, ...recordedIds };
    const uuidBefore = (name: string) => idsBefore[name];
    const uuidAfter = (name: string) => postSchema?.columns.find((column) => column.name === name)?.uuid;
    const tenantSchema = findTenantSchema(organizationId);
    const physicalName = concatSchemaAndTableName(tenantSchema, targetRelation.id);
    const removedKey = (foreignKeyId: string) =>
      this.keyToRemove(foreignKeyId, sourceMigration.id, organizationId, targetRelation, appManager, lost);

    switch (action) {
      case 'create_table': {
        const columnNames: Record<string, string> = {};
        const columnConfigurations: Record<string, unknown> = {};
        for (const column of request.columns) {
          const uuid = uuidAfter(column.column_name);
          columnNames[column.column_name] = uuid;
          columnConfigurations[uuid] = column?.configurations || {};
        }
        const foreignKeys = await this.fkSpecsFromRecordedMigration(
          request.foreign_keys || [],
          postSchema,
          organizationId,
          appManager,
          lost.recorded
        );
        await this.applyCreateTable(
          { organizationId, columns: request.columns, columnNames, columnConfigurations, foreignKeys },
          targetRelation,
          connectionManagers
        );
        return;
      }
      case 'drop_table': {
        await this.applyDropTable(
          {
            organizationId,
            internalTable: targetRelation.internalTable ?? (await this.targetInternalTable(targetRelation, appManager)),
          },
          [targetRelation],
          connectionManagers
        );
        return;
      }
      case 'add_column': {
        const columnUuid = uuidAfter(request.column.column_name);
        const foreignKeys = await this.fkSpecsFromRecordedMigration(
          request.foreign_keys || [],
          postSchema,
          organizationId,
          appManager,
          lost.recorded
        );
        await this.applyAddColumn(
          { organizationId, column: request.column, columnUuid, foreignKeys },
          targetRelation,
          connectionManagers
        );
        return;
      }
      case 'drop_column': {
        const columnName = request.column.column_name;
        await this.applyDropColumn(
          { organizationId, columnName, columnUuid: uuidBefore(columnName) },
          targetRelation,
          connectionManagers
        );
        return;
      }
      case 'edit_column': {
        const { column } = request;
        const columnName = column.column_name;
        const newColumnName = column?.new_column_name;
        const columnUuid = uuidBefore(columnName);
        const removed = request.foreign_key_id_to_delete && (await removedKey(request.foreign_key_id_to_delete));
        const foreignKeyIdToDelete = removed
          ? await this.resolveFkConstraintName(organizationId, tenantSchema, targetRelation, removed, appManager)
          : undefined;
        await this.applyEditColumn(
          { organizationId, column, columnName, newColumnName, columnUuid, foreignKeyIdToDelete },
          targetRelation,
          connectionManagers
        );
        return;
      }
      case 'edit_table': {
        const diff = this.buildEditTableColumnDiff(request, idsBefore, (name) => uuidAfter(name));
        await this.applyEditTable(
          { organizationId, ...diff, newTableName: request.new_table_name },
          targetRelation,
          connectionManagers
        );
        return;
      }
      case 'create_foreign_key': {
        const foreign_keys = await this.fkSpecsFromRecordedMigration(
          request.foreign_keys,
          postSchema,
          organizationId,
          appManager,
          lost.recorded
        );
        const targetInternalTable =
          targetRelation.internalTable ?? (await this.targetInternalTable(targetRelation, appManager));
        await this.applyCreateForeignKey(
          organizationId,
          {
            internalTable: targetInternalTable,
            relation: targetRelation,
            physicalName,
            shouldDestroyDbConnection: true,
            foreign_keys,
          },
          connectionManagers,
          null
        );
        return;
      }
      case 'update_foreign_key': {
        const foreign_keys = await this.fkSpecsFromRecordedMigration(
          request.foreign_keys,
          postSchema,
          organizationId,
          appManager,
          lost.recorded
        );
        const target = await removedKey(request.foreign_key_id);
        const targetInternalTable =
          targetRelation.internalTable ?? (await this.targetInternalTable(targetRelation, appManager));
        const relation = { internalTable: targetInternalTable, relation: targetRelation, physicalName };
        // The old key isn't here: only the new one is left to make.
        if (!target) {
          await this.applyCreateForeignKey(
            organizationId,
            { ...relation, shouldDestroyDbConnection: true, foreign_keys },
            connectionManagers,
            null
          );
          return;
        }
        // With the new key left out, this only drops the old one.
        await this.applyUpdateForeignKey(
          organizationId,
          { ...relation, tenantSchema, target, foreign_keys },
          connectionManagers,
          null
        );
        return;
      }
      case 'delete_foreign_key': {
        const target = await removedKey(request.foreign_key_id);
        if (!target) return;
        const targetInternalTable =
          targetRelation.internalTable ?? (await this.targetInternalTable(targetRelation, appManager));
        await this.applyDeleteForeignKey(
          organizationId,
          { internalTable: targetInternalTable, relation: targetRelation, physicalName, tenantSchema, target },
          connectionManagers,
          null
        );
        return;
      }
      default:
        throw new BadRequestException(`Cannot replay migration action "${action}"`);
    }
  }

  private async targetInternalTable(
    targetRelation: InternalTableRelation,
    appManager: EntityManager
  ): Promise<InternalTable> {
    return appManager.findOne(InternalTable, { where: { id: targetRelation.internalTableId }, withDeleted: true });
  }

  /**
   * The FkSpecs a replayed migration's foreign keys describe. The parent is the table the migration's
   * own recorded schema says each key was bound to, never the name in the request: that name is the
   * parent's name when the key was created, and is wrong - or another table's - once the parent has
   * been renamed or dropped. Constraint behaviour (on_delete/on_update) is not in the snapshot, so it
   * comes from the request.
   *
   * A parent that has been dropped fails here with its name, rather than binding to nothing. Keys to a parent in
   * `lost` are left out.
   */
  private async fkSpecsFromRecordedMigration(
    requestKeys: TooljetDatabaseForeignKey[],
    recordedSchema: TableSchemaSnapshot | null,
    organizationId: string,
    appManager: EntityManager,
    lost: ReadonlySet<string>
  ): Promise<FkSpec[]> {
    if (!requestKeys.length) return [];

    let matched: ReturnType<typeof matchRecordedForeignKeys<TooljetDatabaseForeignKey>>;
    try {
      matched = matchRecordedForeignKeys(requestKeys, recordedSchema).filter(
        (match) => !lost.has(match.referencedRelationId)
      );
    } catch (error) {
      throw new BadRequestException(error.message);
    }
    const parents = await this.relationResolverService.resolveForeignKeyParents(
      organizationId,
      matched.map((match) => match.referencedRelationId),
      appManager
    );

    return matched.map(({ request, referencedRelationId }) => {
      const parent = parents.get(referencedRelationId);
      if (!parent) {
        throw new BadRequestException(
          `Foreign key on (${request.column_names.join(', ')}) references a table that no longer exists`
        );
      }
      if (parent.deleted) {
        throw new BadRequestException(
          `Foreign key on (${request.column_names.join(', ')}) references table "${parent.tableName}", which was dropped`
        );
      }
      const { column_names, referenced_column_names, on_delete, on_update } = request;
      return {
        column_names,
        referenced_table: parent.coRelationId,
        referenced_column_names,
        ...(on_delete && { on_delete }),
        ...(on_update && { on_update }),
      };
    });
  }

  /**
   * The key a replayed line takes away, as it is to be looked for on `targetRelation`: by parent and columns, as the
   * constraint name is the source's. Undefined when there is nothing to remove: the parent is lost, or the table no
   * longer has the key and no other key to that parent that the history doesn't end with.
   */
  private async keyToRemove(
    foreignKeyId: string,
    migrationId: string,
    organizationId: string,
    targetRelation: InternalTableRelation,
    appManager: EntityManager,
    lost: LostParents
  ): Promise<FkSpec | undefined> {
    const [removed] = lost.history.get(migrationId).removed;
    if (!removed) throw new NotFoundException(`Foreign key "${foreignKeyId}" not found in migration history`);
    if (lost.coRelationIds.has(removed.referenced_table)) return;

    const parents = await this.resolveFkReferencedRelations(organizationId, [removed], targetRelation, appManager);
    const parentRelationId = parents.get(removed.referenced_table).relationId;
    const live = await fetchForeignKeys(this.tooljetDbManager, findTenantSchema(organizationId), targetRelation.id);
    const toParent = live.filter((key) => key.referenced_table === parentRelationId);
    if (toParent.some((key) => sameOrderedColumnList(key.column_names, removed.column_names))) return removed;

    const endsWith = [...lost.history.values()]
      .pop()
      .after.filter((key) => key.referenced_table === removed.referenced_table);
    const unaccounted = toParent.some(
      (key) => !endsWith.some((end) => sameOrderedColumnList(end.column_names, key.column_names))
    );
    if (unaccounted) {
      throw new NotFoundException(`No matching foreign key found on table "${targetRelation.id}"`);
    }
  }

  async createTooljetDbTenantSchemaAndRole(organizationId: string, entityManager: EntityManager) {
    if (isSQLModeDisabled()) return;

    const dbUser = `user_${organizationId}`;
    const dbSchema = `workspace_${organizationId}`;
    const dbPassword = generateTJDBPasswordForRole();
    const tjDbName = this.configService.get('TOOLJET_DB');
    const tooljetDbAdminUser = this.configService.get('TOOLJET_DB_USER');

    const encryptedValue = await encryptTooljetDatabasePassword(dbPassword);
    await updatePasswordToOrganizationTable(entityManager, organizationId, encryptedValue, dbUser);

    await this.tooljetDbManager.transaction(async (tooljetDbTransactionManager) => {
      await createNewTjdbRole(tooljetDbTransactionManager, dbUser, dbPassword, tjDbName);
      await createAndGrantSchemaPrivilege(tooljetDbTransactionManager, dbSchema, dbUser);
      await createAndGrantTablePrivilege(tooljetDbTransactionManager, dbSchema, dbUser, tooljetDbAdminUser);
      await grantSequencePrivilege(tooljetDbTransactionManager, dbSchema, dbUser, tooljetDbAdminUser);
      await grantTenantRoleToTjdbAdminRole(tooljetDbTransactionManager, dbUser, tooljetDbAdminUser);
      await tooljetDbTransactionManager.query("NOTIFY pgrst, 'reload schema'");
    });
  }

  async deleteTooljetDbTenantSchemaAndRole(organizationId: string) {
    const dbUser = `user_${organizationId}`;
    const dbSchema = `workspace_${organizationId}`;

    await this.tooljetDbManager.transaction(async (tooljetDbTransactionManager) => {
      await tooljetDbTransactionManager.query(`REVOKE USAGE ON SCHEMA "${dbSchema}" FROM "${dbUser}";`);
      await tooljetDbTransactionManager.query(`DROP SCHEMA "${dbSchema}" CASCADE;`);

      await tooljetDbTransactionManager.query(`DROP OWNED BY "${dbUser}"`);
      await tooljetDbTransactionManager.query(`DROP ROLE "${dbUser}";`);
    });
  }
}
