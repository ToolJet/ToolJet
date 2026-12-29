import { BadRequestException, Injectable, Logger, NotFoundException } from '@nestjs/common';
import { EntityManager, QueryFailedError, IsNull, Not } from 'typeorm';
import { InternalTable } from '@entities/internal_table.entity';
import { InternalTableMigrationApplication } from '@entities/internal_table_migration_application.entity';
import { InternalTableMigration } from '@entities/internal_table_migration.entity';
import { InternalTableRelation } from '@entities/internal_table_relation.entity';
import { OrganizationTjdbConfigurations } from 'src/entities/organization_tjdb_configurations.entity';
import {
  createTooljetDatabaseConnection,
  decryptTooljetDatabasePassword,
  findTenantSchema,
  isSQLModeDisabled,
} from 'src/helpers/tooljet_db.helper';
import { buildTableSchemaSnapshot, TableSchemaSnapshot } from '../helpers/table-schema-snapshot';
import { unsupportedColumnTypes } from '../helpers/column-type-change';
import { rollbackQuietly } from '../helpers/rollback-quietly';
import { TJDB, TooljetDatabaseError } from '../types';
import { TooljetDbRelationResolverService } from './relation-resolver.service';
import {
  mayHaveBeenApplied,
  StructuredMigrationPayload,
  TooljetDbMigrationRecorderService,
} from './tooljet-db-migration-recorder.service';
import { TooljetDbTableOperationsService } from './tooljet-db-table-operations.service';
import { RawSqlMigrationDto } from '../dto/raw-sql-migration.dto';
import { tablePlaceholderNames } from '../helpers/sql-placeholders';
import { RevertMigrationDto } from '../dto/revert-migration.dto';
import { TooljetDbMigrationSqlCompilerService } from './tooljet-db-migration-sql-compiler.service';

/**
 * The public shape for a recorded/reverted migration - matches `getTableMigrations`' per-item
 * shape (minus `migrationNumber`, meaningless for a single-migration response). Deliberately NOT
 * the raw `InternalTableMigration` entity: `payload`/`resultingSchema` are internal bookkeeping -
 * resultingSchema in particular embeds physical relation ids in its `foreign_keys[].referenced_table`
 * (the actual Postgres table name in the tenant schema), which nothing outside this module should
 * see directly. `sql` goes through the same compiler `getTableMigrations` uses instead.
 */
export interface RawSqlMigrationResult {
  id: string;
  kind: InternalTableMigration['kind'];
  name: string | null;
  sequence: string;
  createdAt: Date;
  createdBy: string | null;
  sql: string | null;
}

/** A relation the type gate inspects. `tableLabel` is absent for the migrated table itself. */
type TouchedTable = { relationId: string; columnNames: Record<string, string>; tableLabel?: string };

type UnsupportedColumn = { name: string; dataType: string; tableLabel?: string };

/**
 * Records a raw SQL migration step: substitutes `{{placeholders}}` and runs the statement as the
 * workspace's own tenant role (never the TJDB admin - `sqlExecution`'s DML-only allow-list stays
 * untouched, this is a separate, already-gated authoring path). The migration is recorded as pending,
 * with the number of the transaction that runs it, before the SQL runs; column identity is reconciled
 * and the line confirmed after the commit.
 */
@Injectable()
export class TooljetDbRawSqlMigrationService {
  private readonly logger = new Logger(TooljetDbRawSqlMigrationService.name);

  constructor(
    protected readonly manager: EntityManager,
    protected readonly relationResolverService: TooljetDbRelationResolverService,
    protected readonly migrationRecorderService: TooljetDbMigrationRecorderService,
    protected readonly tableOperationsService: TooljetDbTableOperationsService,
    protected readonly migrationSqlCompilerService: TooljetDbMigrationSqlCompilerService
  ) {}

  async recordRawSqlMigration(
    organizationId: string,
    tableId: string,
    dto: RawSqlMigrationDto
  ): Promise<RawSqlMigrationResult> {
    this.assertSqlModeEnabled();
    const internalTable = await this.manager.findOne(InternalTable, { where: { id: tableId, organizationId } });
    if (!internalTable) throw new NotFoundException('Internal table not found: ' + tableId);

    await this.migrationRecorderService.assertSettled(
      internalTable,
      await this.relationResolverService.getRelation(organizationId, tableId, undefined, this.manager)
    );

    // Authoring always targets the table's own development relation - same resolution
    // create_table/add_column use with no environment_id supplied.
    const relation = await this.relationResolverService.getRelation(organizationId, tableId, undefined, this.manager);

    const tjdbTenantConfigs = await this.manager.findOne(OrganizationTjdbConfigurations, {
      where: { organizationId },
    });
    if (!tjdbTenantConfigs) throw new NotFoundException(`Tooljet database schema configuration doesn't exist`);

    const { pgPassword, pgUser } = tjdbTenantConfigs;
    const tjdbPassKey = await decryptTooljetDatabasePassword(pgPassword);
    const tenantSchema = findTenantSchema(organizationId);
    const { tooljetDbTenantConnection } = await createTooljetDatabaseConnection(tjdbPassKey, pgUser, tenantSchema);

    // One explicit transaction: its number is what the recorded line is settled by.
    const tjdbQueryRunner = tooljetDbTenantConnection.createQueryRunner();
    await tjdbQueryRunner.connect();
    await tjdbQueryRunner.startTransaction();

    let migration: InternalTableMigration | undefined;
    const result = (): RawSqlMigrationResult => ({
      id: migration.id,
      kind: migration.kind,
      name: migration.name,
      sequence: migration.sequence,
      createdAt: migration.createdAt,
      createdBy: migration.createdBy,
      sql: this.migrationSqlCompilerService.compile(migration),
    });

    try {
      const { sql, siblingRelations, tableRefs } = await this.substitutePlaceholders(
        dto,
        organizationId,
        relation.id,
        relation.environmentId,
        relation.branchId
      );

      // Bare, unqualified `{{placeholders}}` (e.g. the architecture doc's own
      // `ALTER TABLE {{students}} ...` example) need the tenant schema on the search path to
      // resolve - the same reason sqlExecution sets it before running caller SQL.
      await tjdbQueryRunner.query(`SET search_path TO "${tenantSchema}"`);
      // DDL in a migration takes ACCESS EXCLUSIVE. Fail fast on contention rather than spending
      // the pool's 60s statement_timeout queued behind an app query holding a conflicting lock.
      await tjdbQueryRunner.query(`SET LOCAL lock_timeout = '3s'`);

      const priorColumnNames = relation.configurations?.columns?.column_names || {};
      // Every table the migration can reach, self first. `refs` is how cross-table DDL (a foreign
      // key, say) legally touches a sibling, so a sibling needs the same before/after comparison
      // the addressed table gets - otherwise an unsupported type slips in through the side door.
      const touchedTables: TouchedTable[] = [
        { relationId: relation.id, columnNames: priorColumnNames },
        ...siblingRelations.map((sibling) => ({
          relationId: sibling.id,
          columnNames: sibling.configurations?.columns?.column_names || {},
          tableLabel: sibling.internalTable?.tableName ?? sibling.id,
        })),
      ];
      const snapshotTouchedTables = () =>
        Promise.all(
          touchedTables.map((table) =>
            buildTableSchemaSnapshot(tjdbQueryRunner, tenantSchema, table.relationId, table.columnNames)
          )
        );

      const before = await snapshotTouchedTables();
      const claim = await this.migrationRecorderService.transactionClaim(tjdbQueryRunner);
      migration = await this.migrationRecorderService.recordRawSql(
        { sql: dto.sql, refs: { ...dto.refs, ...tableRefs }, name: dto.name, description: dto.description },
        internalTable,
        relation,
        claim,
        dto.reverts_migration_id ?? null
      );
      await tjdbQueryRunner.query(sql);
      const after = await snapshotTouchedTables();

      this.assertNoUnsupportedColumnTypes(touchedTables, before, after);

      // PostgREST serves the data layer off a cached schema, so a column this migration added is
      // invisible to it (PGRST204 on the next write) until the cache reloads - every other DDL path
      // notifies for the same reason. Issued on the tenant transaction, not after commit, so a
      // migration that rolls back never announces a schema it didn't leave behind.
      await tjdbQueryRunner.query("NOTIFY pgrst, 'reload schema'");

      // A crash must not lose SQL that gets recorded as applied, whatever the SQL itself set.
      await tjdbQueryRunner.query('SET synchronous_commit = on');
      await tjdbQueryRunner.commitTransaction();
      await this.migrationRecorderService.finishNewRawSql(migration.id, internalTable, relation);
      return result();
    } catch (err) {
      await rollbackQuietly(tjdbQueryRunner, this.logger);

      // Settled here, so that nobody runs a second time what may already have run.
      if (migration) {
        const outcome = await this.migrationRecorderService.settleRun(migration.id, internalTable, relation);
        if (outcome === 'applied') return result();
        if (outcome !== 'not applied') {
          // The code only: Postgres messages can quote row values.
          const { code } = err as { code?: string };
          this.logger.error(`Raw SQL migration ${migration.id} is not settled (Postgres error ${code ?? 'none'})`);
          throw mayHaveBeenApplied();
        }
      }

      // Same guard edit_column/apply_migrations use: TooljetDatabaseError's constructor assumes a
      // QueryFailedError shape (it indexes err.driverError) - a BadRequestException from
      // substitutePlaceholders/assertNoUnsupportedColumnTypes would crash the wrap instead of
      // surfacing itself.
      if (!(err instanceof QueryFailedError)) throw err;
      throw new TooljetDatabaseError(
        err.message,
        { origin: 'raw_sql', internalTables: [{ id: relation.id, tableName: internalTable.tableName }] },
        err
      );
    } finally {
      await tjdbQueryRunner.release();
      await tooljetDbTenantConnection.destroy();
    }
  }

  /**
   * A revert is just a user-authored raw SQL migration whose `reverts_migration_id` the caller
   * cannot spoof - it's forced from the URL, not the body. The chain only ever grows: this appends
   * a new migration, it never touches or removes the one being reverted.
   *
   * Only one destructive case exists today: undoing an `add_column` drops that column and its
   * data. Same discriminator `ADJUDICATION_PREDICATES.add_column` and `replayStructuredMigration`
   * use to identify the action - reimplementing it here would risk drifting from theirs.
   */
  async revert(
    organizationId: string,
    tableId: string,
    migrationId: string,
    dto: RevertMigrationDto
  ): Promise<RawSqlMigrationResult> {
    this.assertSqlModeEnabled();
    // Org-scope before anything else: recordRawSqlMigration below re-checks this itself, but
    // deciding whether to reveal the destructive-column warning on `targetMigration` first would
    // leak that column's name to a caller who supplied someone else's org id.
    const internalTable = await this.manager.findOne(InternalTable, { where: { id: tableId, organizationId } });
    if (!internalTable) throw new NotFoundException('Internal table not found: ' + tableId);

    const targetMigration = await this.manager.findOne(InternalTableMigration, { where: { id: migrationId } });
    if (!targetMigration || targetMigration.internalTableId !== tableId) {
      throw new NotFoundException(`Migration not found for this table: ${migrationId}`);
    }
    // Only what was applied to this branch's development relation can be reverted on it.
    const relation = await this.relationResolverService.getRelation(organizationId, tableId);
    const applied = await this.manager.findOne(InternalTableMigrationApplication, {
      where: { migrationId, relationId: relation.id, appliedAt: Not(IsNull()) },
    });
    if (!applied) throw new NotFoundException(`Migration not found for this table: ${migrationId}`);

    const payload = targetMigration.payload as StructuredMigrationPayload;
    const isAddColumn = targetMigration.kind === 'structured' && payload?.action === 'add_column';
    if (isAddColumn && !dto.confirmed) {
      throw new BadRequestException(
        `Reverting this migration will drop column "${payload.request.column.column_name}" and permanently ` +
          `delete its data. Pass confirmed: true to proceed.`
      );
    }

    // The second irreversible operation. Reverting restores the column's *type*; values the
    // original cast coerced, rounded or rewrote are already gone and no revert SQL can bring them
    // back, so say so before the caller commits to it.
    if (!isAddColumn && !dto.confirmed) {
      const typeChanged = await this.findTypeChangedColumns(targetMigration, relation.id);
      if (typeChanged.length) {
        const described = typeChanged.map(({ name, fromType }) => `"${name}" back to ${fromType}`).join(', ');
        throw new BadRequestException(
          `Reverting this migration changes ${described}. Values that the original type change coerced ` +
            `cannot be recovered. Pass confirmed: true to proceed.`
        );
      }
    }

    return this.recordRawSqlMigration(organizationId, tableId, {
      sql: dto.sql,
      refs: dto.refs,
      reverts_migration_id: migrationId,
    });
  }

  private assertSqlModeEnabled(): void {
    if (isSQLModeDisabled()) {
      throw new BadRequestException('SQL migrations are not available because SQL mode is disabled');
    }
  }

  /**
   * Rejects a migration that left any touched table with a column type the structured routes
   * cannot represent.
   *
   * Post-flight rather than pre-flight: comparing resulting schemas means an ALTER, a CREATE TABLE
   * and a DO block all land in the same introspection, with no SQL parsing and no per-statement
   * special-casing. Running the DDL before rejecting it costs nothing, because the caller's `catch`
   * rolls the tenant transaction back on any throw - rejected DDL never survives to be observed.
   *
   * A guardrail against accident, not an enforced invariant: physical table names are UUIDs and
   * `search_path` is scoped to this workspace, so an author can hardcode a UUID instead of a
   * `{{placeholder}}` and reach a table absent from `touchedTables`. Schema isolation still holds -
   * only their own workspace's tables are reachable - so the omission costs safety, not isolation.
   * Don't later mistake this for a guarantee.
   *
   * Temporary: it exists until native Postgres types are escalated into `TJDB`, at which point
   * deleting it is the intended end state, not a regression.
   */
  private assertNoUnsupportedColumnTypes(
    touchedTables: TouchedTable[],
    before: TableSchemaSnapshot[],
    after: TableSchemaSnapshot[]
  ): void {
    const violations: UnsupportedColumn[] = touchedTables.flatMap((table, index) =>
      unsupportedColumnTypes(before[index].columns, after[index].columns).map((violation) => ({
        ...violation,
        tableLabel: table.tableLabel,
      }))
    );

    if (violations.length) throw new BadRequestException(buildUnsupportedColumnTypeMessage(violations));
  }

  /**
   * Columns whose `data_type` differs between this migration's `resulting_schema` and its
   * predecessor's.
   *
   * A type change cannot be recognised from a payload the way `add_column` can:
   * `request.column.data_type` records the type the column was changed *to*, never the one it
   * replaced. Comparing the two snapshots also covers a type change made through a raw SQL
   * migration, whose payload is arbitrary text.
   *
   * Matched on column uuid, never name - a rename in the same migration would otherwise read as a
   * dropped column plus a brand-new one. The first migration in a chain has no predecessor to
   * compare against; a baseline records a table as it already was, so there is nothing to warn on.
   */
  private async findTypeChangedColumns(
    migration: InternalTableMigration,
    relationId: string
  ): Promise<Array<{ name: string; fromType: string }>> {
    const resultingSchema = migration.resultingSchema as TableSchemaSnapshot | null;
    if (!resultingSchema?.columns?.length) return [];

    const previous = await this.manager
      .createQueryBuilder(InternalTableMigration, 'm')
      .innerJoin(InternalTableMigrationApplication, 'a', 'a.migration_id = m.id AND a.relation_id = :relationId', {
        relationId,
      })
      .where('m.internal_table_id = :tableId', { tableId: migration.internalTableId })
      .andWhere('m.sequence < :sequence', { sequence: migration.sequence })
      .andWhere('a.applied_at IS NOT NULL')
      .orderBy('m.sequence', 'DESC')
      .getOne();
    const previousColumns = (previous?.resultingSchema as TableSchemaSnapshot | null)?.columns;
    if (!previousColumns?.length) return [];

    const previousTypeByUuid = new Map(previousColumns.map((column) => [column.uuid, column.data_type]));

    return resultingSchema.columns
      .filter(
        (column) => previousTypeByUuid.has(column.uuid) && previousTypeByUuid.get(column.uuid) !== column.data_type
      )
      .map((column) => ({ name: column.name, fromType: previousTypeByUuid.get(column.uuid) }));
  }

  /**
   * Resolves `{{name}}` tokens against the caller-supplied `refs` map (unchanged - the closed
   * -substitution path baseline synthesis and replay both depend on), plus two additional forms
   * resolved independently of `refs`: `{{self}}` (this table's own relation, seeded last so it
   * always wins) and `{{table.<name>}}` (another table, resolved fresh by its current display
   * name via the same resolveTable() seed-data SQL uses - this is the user-facing path the
   * editor's autocomplete drives).
   *
   * `assertTableDdlTargetsAreTemplated` runs first and inspects the *original* SQL - it must see
   * literal table names before substitution replaces them.
   */
  private async substitutePlaceholders(
    dto: RawSqlMigrationDto,
    organizationId: string,
    selfRelationId: string,
    environmentId: string,
    branchId: string
  ): Promise<{ sql: string; siblingRelations: InternalTableRelation[]; tableRefs: Record<string, string> }> {
    this.assertTableDdlTargetsAreTemplated(dto.sql);

    const resolvedIdByPlaceholder = new Map<string, string>();
    // Keyed by relation id, not placeholder - two placeholders can legally point at the same
    // sibling, and the type gate must inspect each touched table once.
    const siblingRelationById = new Map<string, InternalTableRelation>();
    for (const [placeholder, coRelationId] of Object.entries(dto.refs || {})) {
      const sibling = await this.relationResolverService.resolveSiblingByCoRelationId(
        organizationId,
        coRelationId,
        environmentId,
        branchId,
        this.manager
      );
      resolvedIdByPlaceholder.set(placeholder, sibling.id);
      if (sibling.id !== selfRelationId) siblingRelationById.set(sibling.id, sibling);
    }

    // {{table.<name>}} - independent of refs, resolved once per distinct name. Recorded as refs under the
    // same key (by co_relation_id, which survives a rename) so promote sees the table as a dependency
    // and replay resolves it in the target environment.
    const tableRefs: Record<string, string> = {};
    for (const tableName of tablePlaceholderNames(dto.sql)) {
      const { internalTable, relation: sibling } = await this.tableOperationsService.resolveTable(
        organizationId,
        tableName,
        environmentId,
        this.manager
      );
      // resolveTable's relation has no internalTable eagerly loaded (unlike
      // resolveSiblingByCoRelationId, which attaches it) - the type gate's violation message
      // needs it for tableLabel, so attach it here the same way.
      sibling.internalTable = internalTable;
      resolvedIdByPlaceholder.set(`table.${tableName}`, sibling.id);
      tableRefs[`table.${tableName}`] = internalTable.co_relation_id;
      if (sibling.id !== selfRelationId) siblingRelationById.set(sibling.id, sibling);
    }

    // Seeded last: `self` always means this table's own relation, even if the caller's `refs` map
    // also has a `self` key.
    resolvedIdByPlaceholder.set('self', selfRelationId);

    const sql = dto.sql.replace(/\{\{([\w.-]+)\}\}/g, (_match, key) => {
      const resolved = resolvedIdByPlaceholder.get(key);
      if (!resolved) throw new BadRequestException(`Unresolved placeholder "{{${key}}}" in raw SQL migration`);
      return resolved;
    });

    return { sql, siblingRelations: Array.from(siblingRelationById.values()), tableRefs };
  }

  /**
   * Every `CREATE|ALTER|DROP TABLE` target must be an exact `{{self}}`/`{{table.<name>}}` token -
   * a literal table name (or a hardcoded uuid) is rejected here instead of left to fail at
   * execution or, worse, silently succeed against a table `assertNoUnsupportedColumnTypes` never
   * inspected. A token check, not a DDL parser: the only positions inspected are exact keyword
   * matches, so a placeholder-shaped token inside a string literal or comment isn't validated -
   * same accepted boundary as this file's placeholder substitution itself.
   */
  private assertTableDdlTargetsAreTemplated(sql: string): void {
    const targetPattern = /\b(?:CREATE|ALTER|DROP)\s+TABLE\s+(?:IF\s+(?:NOT\s+)?EXISTS\s+)?("?[^\s(;]+)/gi;
    const templatedPattern = /^"?\{\{(?:self|table\.[\w-]+)\}\}"?$/;

    for (const match of sql.matchAll(targetPattern)) {
      const target = match[1];
      if (!templatedPattern.test(target)) {
        throw new BadRequestException(
          `Table DDL must target "{{self}}" or "{{table.<name>}}", found literal identifier "${target}"`
        );
      }
    }
  }
}

/**
 * One exception naming every column the migration left with an unsupported type, across every
 * table it touched. `tableLabel` is set only for a sibling's violation (a fault on the migrated
 * table itself needs no table name - it's the one the caller already asked about).
 */
function buildUnsupportedColumnTypeMessage(violations: UnsupportedColumn[]): string {
  const supportedTypes = Object.values(TJDB).join(', ');
  const descriptions = violations.map((violation) =>
    violation.tableLabel
      ? `column "${violation.name}" in table "${violation.tableLabel}" uses type "${violation.dataType}"`
      : `column "${violation.name}" uses type "${violation.dataType}"`
  );
  return (
    `Cannot record this migration: ${descriptions.join('; ')}, which ToolJet Database does not support yet. ` +
    `Supported types: ${supportedTypes}. Change the column to a supported type, or remove it from this migration.`
  );
}
