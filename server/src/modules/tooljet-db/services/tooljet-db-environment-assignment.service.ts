import { BadRequestException, Injectable, NotFoundException } from '@nestjs/common';
import { EntityManager, QueryRunner } from 'typeorm';
import { InjectEntityManager } from '@nestjs/typeorm';
import { v4 as uuidv4 } from 'uuid';
import {
  findTenantSchema,
  isSQLModeDisabled,
  transferSequenceOwnershipToTenant,
  transferTableOwnershipToTenant,
} from 'src/helpers/tooljet_db.helper';
import { InternalTable } from '@entities/internal_table.entity';
import { InternalTableRelation } from '@entities/internal_table_relation.entity';
import { AppEnvironment } from '@entities/app_environments.entity';
import { WorkspaceBranch } from '@entities/workspace_branch.entity';
import { InternalTableMigration, InternalTableMigrationKind } from '@entities/internal_table_migration.entity';
import { buildTableSchemaSnapshot } from '../helpers/table-schema-snapshot';
import { BaselineMigration, rewriteSerialDefaults, synthesizeBaseline } from '../helpers/baseline-synthesis';
import { TooljetDbMigrationRecorderService } from './tooljet-db-migration-recorder.service';
import { TooljetDbMigrationSqlCompilerService } from './tooljet-db-migration-sql-compiler.service';
import { planForeignKeyClone, resolveForeignKeyClone } from '../helpers/clone-foreign-keys';
import { computeMissingMigrations } from './tooljet-db-promote.service';
import { LicenseTermsService } from '@modules/licensing/interfaces/IService';
import { AppEnvironmentUtilService } from '@modules/app-environments/util.service';
import { ForeignKeyDependent, InternalTableRepository, TableDependent } from '../repository';

type AssignmentResult = { productionRelationId: string; developmentRelationId: string };

export type RepairBaselineResult = { baseline_error: null; migrations_recorded: number };

export type BaselineErrorRow = {
  tableId: string;
  tableName: string;
  environmentId: string;
  environmentName: string;
  baselineError: string;
};

export type TableMigrationChainEntry = {
  id: string;
  kind: InternalTableMigrationKind;
  name: string | null;
  description: string | null;
  sequence: string;
  // 1-based position in this table's ordered chain - display-only, computed on read so the
  // frontend never has to re-derive it (and disagree with itself) from array position.
  migrationNumber: number;
  createdAt: Date;
  createdBy: string | null;
  sql: string | null;
};

export type EnvironmentMigrationState = {
  environmentId: string;
  environmentName: string;
  appliedMigrationIds: string[];
  baselineError: string | null;
};

export type TableMigrationsResult = {
  migrations: TableMigrationChainEntry[];
  environments: EnvironmentMigrationState[];
};

export type EnvironmentCloneManagers = { appManager: EntityManager; tjdbManager: EntityManager };

/** Internal table ids: copied, skipped (no higher environment has the table), failed (left uncopied, retryable). */
export type EnvironmentCloneResult = { copied: string[]; skipped: string[]; failed: string[] };

type CloneCandidate = {
  internal_table_id: string;
  source_relation_id: string | null;
  configurations: any;
  baseline_error: string | null;
};

type ClonedTable = { internalTableId: string; sourceRelationId: string; targetRelationId: string };

/**
 * `CREATE TABLE ... LIKE ... INCLUDING ALL` of `sourceRelationId` as `targetRelationId`, handed to the
 * tenant role, with every serial default moved to a sequence of its own. Foreign keys are not copied.
 */
export async function materializeLikeClone(
  tjdbQueryRunner: QueryRunner,
  schema: string,
  sourceRelationId: string,
  targetRelationId: string,
  columnNames: Record<string, string>,
  organizationId: string
): Promise<void> {
  await tjdbQueryRunner.query(
    `CREATE TABLE IF NOT EXISTS "${schema}"."${targetRelationId}" (LIKE "${schema}"."${sourceRelationId}" INCLUDING ALL)`
  );
  if (!isSQLModeDisabled()) {
    await transferTableOwnershipToTenant(tjdbQueryRunner, schema, targetRelationId, `user_${organizationId}`);
  }
  // LIKE copies serial defaults verbatim - still pointing at the source's sequence.
  await rewriteTwinSerialDefaults(
    tjdbQueryRunner,
    schema,
    sourceRelationId,
    targetRelationId,
    columnNames,
    organizationId
  );
}

/**
 * Gives every live table on the default branch with no relation in `targetEnvironmentId` an empty copy
 * there, cloned from the nearest higher-priority environment that has one (none: skipped). The copy
 * inherits the source relation's confirmed migration applications; no migration rows are written.
 *
 * Pass 1 copies each table in its own transaction (a savepoint when `appManager` is already in one) under
 * promote's `${tableId}:${environmentId}` advisory lock, held to the end of the run. Pass 2 adds the
 * source's foreign keys against the same-environment relations of their targets; a copy whose target has
 * none is dropped again (fail closed). One run per workspace at a time. Idempotent: a rerun copies only
 * what is still missing.
 */
export async function cloneTablesIntoLowerEnvironment(
  organizationId: string,
  targetEnvironmentId: string,
  { appManager, tjdbManager }: EnvironmentCloneManagers
): Promise<EnvironmentCloneResult> {
  const result: EnvironmentCloneResult = { copied: [], skipped: [], failed: [] };
  const [target] = await appManager.query(
    `SELECT id, priority FROM app_environments WHERE id = $1 AND organization_id = $2`,
    [targetEnvironmentId, organizationId]
  );
  const [branch] = await appManager.query(
    `SELECT id FROM organization_git_sync_branches WHERE organization_id = $1 AND is_default = true`,
    [organizationId]
  );
  if (!target || !branch) return result;

  const candidates: CloneCandidate[] = await appManager.query(
    `SELECT it.id AS internal_table_id, source.id AS source_relation_id, source.configurations, source.baseline_error
     FROM internal_tables it
     LEFT JOIN LATERAL (
       SELECT r.id, r.configurations, r.baseline_error
       FROM internal_table_relations r
       JOIN app_environments e ON e.id = r.environment_id
       WHERE r.internal_table_id = it.id AND r.branch_id = $2 AND e.organization_id = $1 AND e.priority > $3
       ORDER BY e.priority ASC
       LIMIT 1
     ) source ON true
     WHERE it.organization_id = $1 AND it.deleted_at IS NULL
       AND NOT EXISTS (
         SELECT 1 FROM internal_table_relations t
         WHERE t.internal_table_id = it.id AND t.environment_id = $4 AND t.branch_id = $2
       )
     ORDER BY it.id`,
    [organizationId, branch.id, target.priority, target.id]
  );
  if (!candidates.length) return result;

  const schema = findTenantSchema(organizationId);
  const lockQueryRunner = appManager.connection.createQueryRunner();
  const tjdbQueryRunner = tjdbManager.connection.createQueryRunner();
  const heldLocks: string[] = [];
  await lockQueryRunner.connect();
  await tjdbQueryRunner.connect();
  try {
    const workspaceLock = `tjdb-env-seed:${organizationId}`;
    await lockQueryRunner.query('SELECT pg_advisory_lock(hashtextextended($1, 0))', [workspaceLock]);
    heldLocks.push(workspaceLock);

    const copies: ClonedTable[] = [];
    for (const candidate of candidates) {
      const internalTableId = candidate.internal_table_id;
      if (!candidate.source_relation_id) {
        result.skipped.push(internalTableId);
        continue;
      }
      try {
        const tableLock = `${internalTableId}:${target.id}`;
        const [{ locked }] = await lockQueryRunner.query(
          'SELECT pg_try_advisory_lock(hashtextextended($1, 0)) AS locked',
          [tableLock]
        );
        if (!locked) throw new Error('a promote into this environment is in progress');
        heldLocks.push(tableLock);

        const targetRelationId = await copyRelation(
          appManager,
          tjdbQueryRunner,
          organizationId,
          schema,
          candidate,
          target.id,
          branch.id
        );
        if (targetRelationId) {
          copies.push({ internalTableId, sourceRelationId: candidate.source_relation_id, targetRelationId });
        }
      } catch (error) {
        result.failed.push(internalTableId);
        console.warn(
          `tjdb environment copy: workspace=${organizationId} table=${internalTableId} not copied: ${error?.message}`
        );
      }
    }

    const failedForeignKeys = await cloneForeignKeys(
      appManager,
      tjdbQueryRunner,
      organizationId,
      schema,
      copies,
      target.id,
      branch.id
    );
    for (const copy of copies) {
      (failedForeignKeys.has(copy.internalTableId) ? result.failed : result.copied).push(copy.internalTableId);
    }
    return result;
  } finally {
    try {
      for (const lock of heldLocks.reverse()) {
        await lockQueryRunner.query('SELECT pg_advisory_unlock(hashtextextended($1, 0))', [lock]);
      }
    } finally {
      await lockQueryRunner.release();
      await tjdbQueryRunner.release();
    }
  }
}

async function copyRelation(
  appManager: EntityManager,
  tjdbQueryRunner: QueryRunner,
  organizationId: string,
  schema: string,
  candidate: CloneCandidate,
  targetEnvironmentId: string,
  branchId: string
): Promise<string | null> {
  return appManager.transaction(async (transactionManager) => {
    const [inserted] = await transactionManager.query(
      `INSERT INTO internal_table_relations
         (id, internal_table_id, environment_id, branch_id, configurations, baseline_error, created_at)
       VALUES ($1, $2, $3, $4, $5, $6, now())
       ON CONFLICT (internal_table_id, environment_id, branch_id) DO NOTHING
       RETURNING id`,
      [
        uuidv4(),
        candidate.internal_table_id,
        targetEnvironmentId,
        branchId,
        candidate.configurations,
        candidate.baseline_error,
      ]
    );
    if (!inserted) return null;

    await transactionManager.query(
      `INSERT INTO internal_table_migration_applications (migration_id, relation_id, applied_at)
       SELECT migration_id, $1, now() FROM internal_table_migration_applications
       WHERE relation_id = $2 AND applied_at IS NOT NULL
       ON CONFLICT (migration_id, relation_id) DO NOTHING`,
      [inserted.id, candidate.source_relation_id]
    );

    await runTjdbTransaction(tjdbQueryRunner, async () => {
      await materializeLikeClone(
        tjdbQueryRunner,
        schema,
        candidate.source_relation_id,
        inserted.id,
        candidate.configurations?.columns?.column_names ?? {},
        organizationId
      );
      await tjdbQueryRunner.query(`NOTIFY pgrst, 'reload schema'`);
    });
    return inserted.id;
  });
}

/** Returns the internal table ids whose copy was dropped because a foreign key could not be recreated. */
async function cloneForeignKeys(
  appManager: EntityManager,
  tjdbQueryRunner: QueryRunner,
  organizationId: string,
  schema: string,
  copies: ClonedTable[],
  targetEnvironmentId: string,
  branchId: string
): Promise<Set<string>> {
  const failed = new Set<string>();
  if (!copies.length) return failed;

  const targetRelations: Array<{ co_relation_id: string; internal_table_id: string; relation_id: string }> =
    await appManager.query(
      `SELECT it.co_relation_id, it.id AS internal_table_id, r.id AS relation_id
       FROM internal_tables it
       JOIN internal_table_relations r ON r.internal_table_id = it.id
       WHERE it.organization_id = $1 AND it.deleted_at IS NULL AND r.environment_id = $2 AND r.branch_id = $3`,
      [organizationId, targetEnvironmentId, branchId]
    );
  const relationIdByCoRelationId = new Map(targetRelations.map((row) => [row.co_relation_id, row.relation_id]));
  const tableIdByCoRelationId = new Map(targetRelations.map((row) => [row.co_relation_id, row.internal_table_id]));

  const ddlByTableId = new Map<string, string>();
  const referencedTableIds = new Map<string, string[]>();
  for (const copy of copies) {
    try {
      const plan = await planForeignKeyClone(appManager, tjdbQueryRunner, schema, copy.sourceRelationId);
      if (!plan) continue;
      const ddl = resolveForeignKeyClone(plan, copy.targetRelationId, relationIdByCoRelationId);
      if (!ddl) throw new Error('a referenced table has no copy in this environment');
      ddlByTableId.set(copy.internalTableId, ddl);
      referencedTableIds.set(
        copy.internalTableId,
        Object.values(plan.refs).map((coRelationId) => tableIdByCoRelationId.get(coRelationId))
      );
    } catch (error) {
      failed.add(copy.internalTableId);
      console.warn(
        `tjdb environment copy: workspace=${organizationId} table=${copy.internalTableId} foreign keys not copied: ${error?.message}`
      );
    }
  }

  // A copy referencing a failed copy fails too, so nothing surviving points at a dropped table.
  let changed = true;
  while (changed) {
    changed = false;
    for (const [tableId, referenced] of referencedTableIds) {
      if (!failed.has(tableId) && referenced.some((referencedId) => failed.has(referencedId))) {
        failed.add(tableId);
        changed = true;
      }
    }
  }

  for (const copy of copies) {
    if (failed.has(copy.internalTableId)) {
      await discardCopy(appManager, tjdbQueryRunner, schema, copy);
      continue;
    }
    const ddl = ddlByTableId.get(copy.internalTableId);
    if (!ddl) continue;
    try {
      await runTjdbTransaction(tjdbQueryRunner, async () => {
        for (const statement of ddl.split(';\n')) await tjdbQueryRunner.query(statement);
        await tjdbQueryRunner.query(`NOTIFY pgrst, 'reload schema'`);
      });
    } catch (error) {
      failed.add(copy.internalTableId);
      console.warn(
        `tjdb environment copy: workspace=${organizationId} table=${copy.internalTableId} foreign keys not added: ${error?.message}`
      );
      await discardCopy(appManager, tjdbQueryRunner, schema, copy);
    }
  }
  return failed;
}

async function discardCopy(
  appManager: EntityManager,
  tjdbQueryRunner: QueryRunner,
  schema: string,
  copy: ClonedTable
): Promise<void> {
  try {
    await runTjdbTransaction(tjdbQueryRunner, async () => {
      await tjdbQueryRunner.query(`DROP TABLE IF EXISTS "${schema}"."${copy.targetRelationId}"`);
      await tjdbQueryRunner.query(`NOTIFY pgrst, 'reload schema'`);
    });
    await appManager.query(`DELETE FROM internal_table_relations WHERE id = $1`, [copy.targetRelationId]);
  } catch (error) {
    console.error(`tjdb environment copy: could not discard copy ${copy.targetRelationId}`, error);
  }
}

async function runTjdbTransaction(tjdbQueryRunner: QueryRunner, work: () => Promise<void>): Promise<void> {
  await tjdbQueryRunner.startTransaction();
  try {
    await work();
    await tjdbQueryRunner.commitTransaction();
  } catch (error) {
    await tjdbQueryRunner.rollbackTransaction();
    throw error;
  }
}

async function rewriteTwinSerialDefaults(
  tjdbQueryRunner: QueryRunner,
  schema: string,
  sourceRelationId: string,
  targetRelationId: string,
  columnNames: Record<string, string>,
  organizationId: string
): Promise<void> {
  const snapshot = await buildTableSchemaSnapshot(tjdbQueryRunner, schema, targetRelationId, columnNames);
  // Match against the source relation id - that is the sequence name LIKE copied in. On a
  // re-run the defaults already point at the twin, so nothing matches and this is a no-op.
  const { columns, sequenceDdl, ownershipDdl } = rewriteSerialDefaults(schema, sourceRelationId, snapshot.columns);

  const substitute = (ddl: string) => ddl.replace(/\{\{self\}\}/g, targetRelationId);

  for (const statement of sequenceDdl) {
    const createStatement = substitute(statement.replace('CREATE SEQUENCE ', 'CREATE SEQUENCE IF NOT EXISTS '));
    await tjdbQueryRunner.query(createStatement);

    // The sequence is created as the TJDB admin (this connection), never the twin table's new
    // owner - `ALTER SEQUENCE ... OWNED BY` below requires both to match, or Postgres
    // refuses with "sequence must have same owner as table it is linked to". Skipped, same as
    // the table, when the tenant role doesn't exist (pre-per-tenant-role workspace) - the twin
    // table's own transfer above already left it admin-owned in that case, so leaving the
    // sequence admin-owned too keeps them matching.
    if (!isSQLModeDisabled()) {
      const sequenceName = createStatement.replace('CREATE SEQUENCE IF NOT EXISTS ', '');
      await transferSequenceOwnershipToTenant(tjdbQueryRunner, schema, sequenceName, `user_${organizationId}`);
    }
  }
  for (let index = 0; index < columns.length; index++) {
    const rewritten = columns[index];
    if (rewritten.default === snapshot.columns[index].default) continue;
    await tjdbQueryRunner.query(
      `ALTER TABLE "${schema}"."${targetRelationId}" ALTER COLUMN "${rewritten.name}" SET DEFAULT ${substitute(
        rewritten.default
      )}`
    );
  }
  for (const statement of ownershipDdl) {
    await tjdbQueryRunner.query(substitute(statement));
  }
}

@Injectable()
export class TooljetDbEnvironmentAssignmentService {
  constructor(
    private readonly manager: EntityManager,
    @InjectEntityManager('tooljetDb')
    private readonly tooljetDbManager: EntityManager,
    private readonly migrationRecorderService: TooljetDbMigrationRecorderService,
    private readonly licenseTermsService: LicenseTermsService,
    private readonly migrationSqlCompilerService: TooljetDbMigrationSqlCompilerService,
    private readonly internalTableRepository: InternalTableRepository,
    private readonly appEnvironmentUtilService: AppEnvironmentUtilService
  ) {}

  /**
   * Re-attempts `synthesizeBaseline` for a table carrying `baseline_error`, never classifies
   * repairability up front — some reasons are stale state that's since been fixed, some (a missing
   * physical relation) never will be, and the only honest way to tell them apart is to try again.
   *
   * Targets whichever of the table's relations actually holds the data: the highest-priority one.
   * For a table created after the rollout there is exactly one relation (development, since
   * `create_table` always resolves with no environment named); for a table migration B repointed,
   * that's production — the empty `LIKE`-cloned development twin is a structural copy, never the
   * source of truth for "what does this table actually look like right now".
   *
   * Deliberately no licence gate — real logic in CE. An unlicensed workspace needs this most:
   * buying a licence later should not leave them with a table they still can't promote.
   */
  async repairBaseline(internalTableId: string, organizationId: string): Promise<RepairBaselineResult> {
    const internalTable = await this.manager.findOne(InternalTable, {
      where: { id: internalTableId, organizationId },
    });
    if (!internalTable) throw new NotFoundException('Table not found');

    // Branching is not shipped for TJDB yet, but scope to the default branch anyway rather than
    // reduce across every branch this table happens to have relations on — matches how promote's
    // own resolveSourceAndTarget pins branch_id before doing anything else.
    const defaultBranch = await this.manager.findOne(WorkspaceBranch, { where: { organizationId, isDefault: true } });
    if (!defaultBranch) throw new NotFoundException('Workspace has no default branch');

    const relations = await this.manager.find(InternalTableRelation, {
      where: { internalTableId, branchId: defaultBranch.id },
    });
    if (!relations.length) throw new NotFoundException('Table has no relation to repair');

    const environments = await this.manager.find(AppEnvironment, { where: { organizationId } });
    const priorityById = new Map(environments.map((environment) => [environment.id, Number(environment.priority)]));
    const dataRelation = relations.reduce((highest, current) =>
      (priorityById.get(current.environmentId) ?? -1) > (priorityById.get(highest.environmentId) ?? -1)
        ? current
        : highest
    );

    // Idempotent: nothing to repair if every relation's chain is already intact — checking only
    // dataRelation (the highest-priority one) would leave a lower-priority twin's baseline_error
    // stuck forever whenever that twin happens to be the broken one (listBaselineErrors reports per
    // relation, this repairs by table).
    if (relations.every((relation) => relation.baselineError === null)) {
      return { baseline_error: null, migrations_recorded: 0 };
    }

    // A table can pick up live structured/raw-SQL migrations after Migration A's rollout left it
    // baseline_error'd (nothing gates schema edits on baselineError) — repair here would synthesize
    // a baseline from the table's *current* shape and insert it at the reserved sequence 1, which
    // always sorts before those already-recorded migrations' epoch-ms sequences. Replaying the chain
    // from scratch would then re-apply changes the baseline already contains. Unsafe to auto-repair;
    // surface it instead of building an inconsistent chain.
    const existingMigrations = await this.manager.count(InternalTableMigration, { where: { internalTableId } });
    if (existingMigrations > 0) {
      throw new BadRequestException(
        `Table already has ${existingMigrations} recorded migration(s); repairing would insert a baseline ` +
          `that sorts ahead of them. This table needs manual reconciliation, not automatic repair.`
      );
    }

    const schema = findTenantSchema(organizationId);
    const queryRunner = this.manager.connection.createQueryRunner();
    const tjdbQueryRunner = this.tooljetDbManager.connection.createQueryRunner();
    await queryRunner.connect();
    await tjdbQueryRunner.connect();
    try {
      let migrations: BaselineMigration[];
      try {
        migrations = await synthesizeBaseline(
          queryRunner,
          tjdbQueryRunner,
          schema,
          dataRelation.id,
          dataRelation.configurations
        );
      } catch (error) {
        const baselineError = error instanceof Error ? error.message : String(error);
        // Every relation on this branch, not just the one synthesis was attempted against - same
        // reasoning as the success path below: a stale message on an untouched twin would show two
        // different reasons for one table in the baseline error report.
        await this.manager.update(
          InternalTableRelation,
          { internalTableId, branchId: dataRelation.branchId },
          { baselineError }
        );
        throw new BadRequestException(baselineError);
      }

      // Synthesized from dataRelation, but every sibling with a physical table is a structural clone of
      // it (migration B's twin), so the baseline describes them too. Left out, a twin's history is
      // empty and a promote from it has nothing to replay into a new environment.
      const relationsWithTable: InternalTableRelation[] = [];
      for (const relation of relations) {
        const [{ exists }] = await tjdbQueryRunner.query(`SELECT to_regclass($1) IS NOT NULL AS exists`, [
          `"${schema}"."${relation.id}"`,
        ]);
        if (exists) relationsWithTable.push(relation);
      }

      try {
        await this.manager.transaction(async (transactionManager) => {
          for (const migration of migrations) {
            const saved = await transactionManager.save(
              transactionManager.create(InternalTableMigration, {
                internalTableId,
                sequence: String(migration.sequence),
                branchId: dataRelation.branchId,
                kind: 'baseline',
                payload: migration.payload,
                resultingSchema: migration.resultingSchema,
                tooljetVersion: globalThis.TOOLJET_VERSION || null,
              })
            );
            for (const relation of relationsWithTable) {
              await this.migrationRecorderService.recordApplications([saved.id], relation, transactionManager);
              await this.migrationRecorderService.confirmApplications([saved.id], relation, transactionManager);
            }
          }
          // Every relation on this branch, not just the one just repaired — a baseline_error on the
          // migration-B twin (copied verbatim from the relation this just re-baselined) describes the
          // same table, and is equally stale now that the chain exists. Branch-scoped to match the
          // read at the top of this method: branching isn't shipped for TJDB yet, so today every
          // relation this table has lives on the default branch anyway, but a stale relation left
          // behind under a non-default branch (e.g. after a default-branch switch) must never have
          // its error cleared by a repair that never looked at it.
          await transactionManager.update(
            InternalTableRelation,
            { internalTableId, branchId: dataRelation.branchId },
            { baselineError: null }
          );
        });
      } catch (error) {
        // internal_table_migrations_baseline_sequence_uniq (migrations/…AddUniqueBaselineSequence…)
        // — a concurrent repair of the same table won this race; nothing was recorded twice, treat
        // it the same as the idempotent early-return above rather than surfacing a 500.
        if (error?.driverError?.code === '23505') {
          return { baseline_error: null, migrations_recorded: 0 };
        }
        throw error;
      }

      return { baseline_error: null, migrations_recorded: migrations.length };
    } finally {
      await queryRunner.release();
      await tjdbQueryRunner.release();
    }
  }

  /**
   * Every relation in the organization currently carrying a `baseline_error` — the un-actioned
   * counterpart to `repairBaseline`. Pure read: lists what needs repair, doesn't attempt it.
   *
   * Named/exported so a sibling read (e.g. gating raw SQL migrations on a clean baseline) can reuse
   * this same `baseline_error IS NOT NULL` predicate instead of re-deriving it.
   */
  async listBaselineErrors(organizationId: string): Promise<BaselineErrorRow[]> {
    return this.manager
      .createQueryBuilder(InternalTableRelation, 'relation')
      .innerJoin(InternalTable, 'table', 'table.id = relation.internal_table_id')
      .innerJoin(AppEnvironment, 'environment', 'environment.id = relation.environment_id')
      .where('table.organization_id = :organizationId', { organizationId })
      .andWhere('table.deleted_at IS NULL')
      .andWhere('relation.baseline_error IS NOT NULL')
      .select('table.id', 'tableId')
      .addSelect('table.table_name', 'tableName')
      .addSelect('environment.id', 'environmentId')
      .addSelect('environment.name', 'environmentName')
      .addSelect('relation.baseline_error', 'baselineError')
      .getRawMany();
  }

  /**
   * One table's full migration chain plus, per environment, which of those migrations are confirmed
   * applied there and whether that environment's relation carries a `baseline_error`.
   *
   * "Applied on environment X" is never re-derived here — `computeMissingMigrations` already answers
   * it: called with `targetRelation: null` it drops the anti-join and returns X's entire confirmed
   * set (see its own doc comment), which is exactly "applied so far", not a diff. An environment with
   * no relation yet (never promoted to) reports an empty applied set and no baseline error, the same
   * "nothing confirmed" meaning a null relation already carries there.
   *
   * The baseline-error reason reuses `listBaselineErrors`'s column/join shape, scoped to this table's
   * relations instead of the whole organization, rather than a second `baseline_error` query shape.
   */
  async getTableMigrations(internalTableId: string, organizationId: string): Promise<TableMigrationsResult> {
    const internalTable = await this.manager.findOne(InternalTable, {
      where: { id: internalTableId, organizationId },
    });
    if (!internalTable) throw new NotFoundException('Table not found');

    const migrations = await this.manager.find(InternalTableMigration, {
      where: { internalTableId },
      order: { sequence: 'ASC', id: 'ASC' },
    });

    // Same gate viewTables() uses: an unlicensed workspace lists only its effective environment.
    const { envs, licensed } = await this.appEnvironmentUtilService.getEffectiveSetup(organizationId, this.manager);
    const allEnvironments = await this.manager.find(AppEnvironment, { where: { organizationId } });
    const relations = await this.manager.find(InternalTableRelation, { where: { internalTableId } });
    const environments = licensed
      ? allEnvironments
      : allEnvironments.filter((environment) => envs.some((env) => env.id === environment.id && env.enabled));
    const relationByEnvironmentId = new Map(relations.map((relation) => [relation.environmentId, relation]));

    const environmentStates = await Promise.all(
      environments.map(async (environment): Promise<EnvironmentMigrationState> => {
        const relation = relationByEnvironmentId.get(environment.id);
        const appliedMigrations = relation
          ? await computeMissingMigrations(internalTableId, relation, null, this.manager)
          : [];
        return {
          environmentId: environment.id,
          environmentName: environment.name,
          appliedMigrationIds: appliedMigrations.map((migration) => migration.id),
          baselineError: relation?.baselineError ?? null,
        };
      })
    );

    const baselineContext = {
      tableName: internalTable.tableName,
      tableNameByRelationId: await this.resolveBaselineForeignKeyTableNames(migrations),
    };

    return {
      migrations: migrations.map((migration, index) => {
        const label = this.migrationSqlCompilerService.baselineLabel(migration, internalTable.tableName);
        return {
          id: migration.id,
          kind: migration.kind,
          name: migration.name ?? label?.name ?? null,
          description: migration.description ?? label?.description ?? null,
          sequence: migration.sequence,
          migrationNumber: index + 1,
          createdAt: migration.createdAt,
          createdBy: migration.createdBy,
          sql: this.migrationSqlCompilerService.compile(migration, baselineContext),
        };
      }),
      environments: environmentStates,
    };
  }

  /**
   * A baseline row's foreign keys name their target by physical relation id, which is meaningless in
   * display SQL. Resolved through the relation (not `internal_tables.id`): a repaired or twin
   * relation's id differs from its table's. `withDeleted`: a table dropped after the baseline was
   * recorded still appears in that older row's foreign keys.
   */
  private async resolveBaselineForeignKeyTableNames(
    migrations: InternalTableMigration[]
  ): Promise<Map<string, string>> {
    const relationIds = new Set<string>();
    for (const migration of migrations) {
      if (migration.kind !== 'baseline') continue;
      for (const fk of migration.resultingSchema?.foreign_keys ?? []) relationIds.add(fk.referenced_table);
    }
    if (!relationIds.size) return new Map();

    const rows: { relationId: string; tableName: string }[] = await this.manager
      .createQueryBuilder(InternalTableRelation, 'relation')
      .withDeleted()
      .innerJoin(InternalTable, 'internal_table', 'internal_table.id = relation.internalTableId')
      .select('relation.id', 'relationId')
      .addSelect('internal_table.tableName', 'tableName')
      .where('relation.id IN (:...relationIds)', { relationIds: [...relationIds] })
      .getRawMany();
    return new Map(rows.map((row) => [row.relationId, row.tableName]));
  }

  /**
   * Wraps `InternalTableRepository.findDependents` (app queries) and `.findForeignKeyDependents`
   * (inbound Postgres FKs from other TJDB tables) behind the same `internalTableId` →
   * `organizationId` NotFoundException guard every other table-scoped read in this service uses.
   * This is the one dependents check - `TooljetDbTableOperationsService.dropTable`'s blocker and
   * this route's soft warning both key off exactly this response, so they can never disagree.
   * `count` keeps its pre-existing meaning (number of dependent apps); `foreignKeyTables` is empty
   * when the table has no relation yet.
   */
  async getDependents(
    internalTableId: string,
    organizationId: string
  ): Promise<{ count: number; dependents: TableDependent[]; foreignKeyTables: ForeignKeyDependent[] }> {
    const internalTable = await this.manager.findOne(InternalTable, {
      where: { id: internalTableId, organizationId },
    });
    if (!internalTable) throw new NotFoundException('Table not found');

    const [{ count, dependents }, relationIds] = await Promise.all([
      this.internalTableRepository.findDependents(internalTableId, organizationId),
      this.internalTableRepository.findRelationIds(organizationId, internalTableId),
    ]);

    const foreignKeyTables = await this.internalTableRepository.findForeignKeyDependents(
      organizationId,
      relationIds,
      this.tooljetDbManager
    );

    return { count, dependents, foreignKeyTables };
  }

  /**
   * Re-points the migration-A relation (the row where `id === internal_table_id`) to the
   * workspace's highest-priority environment and materializes an empty development twin next to it.
   *
   * Idempotent by the `id === internal_table_id` predicate, never by environment: migration A's
   * rows satisfy the equality and nothing minted since does. Every step is a no-op on a re-run -
   * the repoint is skipped once the row is already at production, the twin insert is
   * `ON CONFLICT DO NOTHING`, and steps 5-7 are all guarded - so a run that crashed between the
   * committed relation writes and the physical `CREATE TABLE` is repaired by simply running again.
   *
   * Returns `null` only when there is nothing to do: no migration-A relation for this table, or the
   * workspace is not multi-environment.
   *
   * Runs entirely on the caller's `appManager` - no `this.manager`, no local transaction: this and
   * migration A are both data migrations under `migrationsTransactionMode: 'all'`, sharing A's
   * single uncommitted transaction. A second pool can't see A's rows and would deadlock on the
   * `internal_tables` lock A holds for its `DROP COLUMN`. Row isolation is the caller's `SAVEPOINT`
   * per table, mirroring migration A.
   *
   * The tenant-schema DDL (`CREATE TABLE ... LIKE`, serial rewrite) runs on `tjdbQueryRunner`, a
   * separate physical database - same non-transactional tradeoff, mitigated by `IF NOT EXISTS`
   * guards so a re-run after a crash is a clean no-op.
   */
  async assignExistingTableToEnvironments(
    internalTableId: string,
    organizationId: string,
    appManager: EntityManager,
    tjdbQueryRunner: QueryRunner
  ): Promise<AssignmentResult | null> {
    // 1. The migration-A relation for this table, if it still exists in A's shape.
    const [relation] = await appManager.query(
      `SELECT id, internal_table_id, environment_id, branch_id, configurations, baseline_error
       FROM internal_table_relations
       WHERE id = internal_table_id AND internal_table_id = $1`,
      [internalTableId]
    );
    if (!relation) return null;

    // 2. Resolve environments by id: production = highest priority, development = priority 1.
    const environments: Array<{ id: string; priority: number }> = await appManager.query(
      `SELECT id, priority FROM app_environments WHERE organization_id = $1 ORDER BY priority`,
      [organizationId]
    );
    const development = environments.find((environment) => Number(environment.priority) === 1);
    const production = environments.reduce(
      (highest, current) => (Number(current.priority) > Number(highest.priority) ? current : highest),
      environments[0]
    );
    if (!development || !production || production.id === development.id) return null;

    const schema = findTenantSchema(organizationId);
    const columnNames: Record<string, string> = relation.configurations?.columns?.column_names ?? {};
    const productionRelationId: string = relation.id;

    // 3. Repoint the existing relation to production (skipped if a prior run already did it).
    if (relation.environment_id === development.id) {
      await appManager.query(`UPDATE internal_table_relations SET environment_id = $1 WHERE id = $2`, [
        production.id,
        productionRelationId,
      ]);
    }

    const developmentRelationId = await this.materializeTwin(
      relation,
      development.id,
      schema,
      columnNames,
      organizationId,
      appManager,
      tjdbQueryRunner
    );
    if (!developmentRelationId) return null;

    return { productionRelationId, developmentRelationId };
  }

  /**
   * Gives every non-production environment of a migrated table an empty twin with the baseline
   * history applied, so Development, Staging and Production look the same from day one. Migration
   * B only ever made the development twin; this fills in the rest (and re-checks development).
   *
   * Keyed on the production relation (`id === internal_table_id` AND at the highest-priority
   * environment), the shape migration B leaves behind. Returns `null` when there is nothing to do:
   * single-environment workspace, or the table has not been moved to production yet (migration B
   * has not run for it, or the workspace is unlicensed and still sits in development).
   *
   * Idempotent like `assignExistingTableToEnvironments`: an environment that already has a relation
   * with its physical table is skipped untouched (rows and schema a Builder authored there are never
   * read or altered), and `materializeTwin` is itself a no-op on a re-run. Same transaction/SAVEPOINT
   * contract as that method.
   */
  async assignMissingEnvironmentTwins(
    internalTableId: string,
    organizationId: string,
    appManager: EntityManager,
    tjdbQueryRunner: QueryRunner
  ): Promise<{ twinRelationIds: string[] } | null> {
    const environments: Array<{ id: string; priority: number }> = await appManager.query(
      `SELECT id, priority FROM app_environments WHERE organization_id = $1 ORDER BY priority`,
      [organizationId]
    );
    if (environments.length < 2) return null;
    const production = environments[environments.length - 1];

    const [productionRelation] = await appManager.query(
      `SELECT id, internal_table_id, environment_id, branch_id, configurations, baseline_error
       FROM internal_table_relations
       WHERE id = internal_table_id AND internal_table_id = $1 AND environment_id = $2`,
      [internalTableId, production.id]
    );
    if (!productionRelation) return null;

    const schema = findTenantSchema(organizationId);
    const columnNames: Record<string, string> = productionRelation.configurations?.columns?.column_names ?? {};

    const twinRelationIds: string[] = [];
    for (const environment of environments.slice(0, -1)) {
      // An environment already holding a relation with its physical table (migration B's development
      // twin, or one a Builder promoted into since) is live: leave it entirely alone - no ownership
      // transfer, no default rewrite, no extra applications. Only a missing relation or a relation
      // whose table is gone (crash recovery) is built.
      const [existing] = await appManager.query(
        `SELECT id FROM internal_table_relations
         WHERE internal_table_id = $1 AND environment_id = $2 AND branch_id = $3`,
        [internalTableId, environment.id, productionRelation.branch_id]
      );
      if (existing) {
        const [{ exists }] = await tjdbQueryRunner.query(`SELECT to_regclass($1) IS NOT NULL AS exists`, [
          `"${schema}"."${existing.id}"`,
        ]);
        if (exists) {
          twinRelationIds.push(existing.id);
          continue;
        }
      }
      const twinRelationId = await this.materializeTwin(
        productionRelation,
        environment.id,
        schema,
        columnNames,
        organizationId,
        appManager,
        tjdbQueryRunner
      );
      if (twinRelationId) twinRelationIds.push(twinRelationId);
    }
    return { twinRelationIds };
  }

  /**
   * One environment's twin of a production relation: relation row, physical `LIKE` clone, tenant
   * ownership, fresh sequences, and the baseline create migration ticked as applied. Returns the
   * twin's relation id, or `null` if the row cannot be re-read after the insert.
   */
  private async materializeTwin(
    relation: {
      id: string;
      internal_table_id: string;
      branch_id: string;
      configurations: unknown;
      baseline_error: string | null;
    },
    environmentId: string,
    schema: string,
    columnNames: Record<string, string>,
    organizationId: string,
    appManager: EntityManager,
    tjdbQueryRunner: QueryRunner
  ): Promise<string | null> {
    const productionRelationId = relation.id;
    // 4. Insert the empty twin for this environment. Configurations + baseline_error copied verbatim - the
    // twin carries the same column identity, and a baseline_error table still gets a twin (it just
    // cannot be promoted until repairBaseline repairs it).
    await appManager.query(
      `INSERT INTO internal_table_relations
         (id, internal_table_id, environment_id, branch_id, configurations, baseline_error, created_at)
       VALUES ($1, $2, $3, $4, $5, $6, now())
       ON CONFLICT (internal_table_id, environment_id, branch_id) DO NOTHING`,
      [
        uuidv4(),
        relation.internal_table_id,
        environmentId,
        relation.branch_id,
        relation.configurations,
        relation.baseline_error,
      ]
    );

    const [twinRelation] = await appManager.query(
      `SELECT id FROM internal_table_relations
       WHERE internal_table_id = $1 AND environment_id = $2 AND branch_id = $3`,
      [relation.internal_table_id, environmentId, relation.branch_id]
    );
    if (!twinRelation) return null;
    // The uuid minted for the INSERT above loses to an existing twin via this re-read, by design -
    // the returned id and the minted uuid can differ on a re-run.
    const twinRelationId: string = twinRelation.id;

    // 5-6. Materialize the physical twin from the production table's shape. LIKE needs no portability
    // (same schema), so it is not gated on the portable baseline. IF NOT EXISTS: a prior run may
    // have created it before crashing. A crash between this CREATE TABLE and the caller's SAVEPOINT
    // release orphans a uuid-named physical table with no relation row - garbage to be swept, never
    // corruption; the relation writes are already committed and the re-run repairs from there.
    await materializeLikeClone(
      tjdbQueryRunner,
      schema,
      productionRelationId,
      twinRelationId,
      columnNames,
      organizationId
    );

    // 7. Tick the baseline create migration against the twin so a later dev->production promote sees
    // a non-empty confirmed set. Raw insert on `appManager` (not the recorder, which writes through
    // its own pool) - mirrors migration A's own application-row insert. A baseline_error table has
    // no baseline migration rows and is skipped.
    const [createMigration] = await appManager.query(
      `SELECT id FROM internal_table_migrations
       WHERE internal_table_id = $1 AND kind = 'baseline' AND sequence = 1`,
      [relation.internal_table_id]
    );
    if (createMigration) {
      await appManager.query(
        `INSERT INTO internal_table_migration_applications (migration_id, relation_id, applied_at)
         VALUES ($1, $2, now())
         ON CONFLICT (migration_id, relation_id) DO NOTHING`,
        [createMigration.id, twinRelationId]
      );
    }

    return twinRelationId;
  }
}
