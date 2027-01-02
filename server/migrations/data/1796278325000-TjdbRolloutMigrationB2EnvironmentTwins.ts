import { tooljetDbOrmconfig } from 'ormconfig'; // migration-import-allowed: opens the ToolJet Database connection
import { DataSource, EntityManager, MigrationInterface, QueryRunner } from 'typeorm';
import { DEFAULT_BRANCH, RequestContext } from '@modules/request-context/service'; // migration-import-allowed: the assignment services need a ToolJet Database branch scope
import { NestFactory } from '@nestjs/core'; // migration-import-allowed: boots the app context to reuse the assignment services
import { AppModule } from '@modules/app/module'; // migration-import-allowed: boots the app context to reuse the assignment services
import { getImportPath, TOOLJET_EDITIONS } from '@modules/app/constants'; // migration-import-allowed: resolves the edition-specific service classes
import { LicenseInitService } from '@modules/licensing/interfaces/IService'; // migration-import-allowed: multi-environment licence check
import { LICENSE_FIELD } from '@modules/licensing/constants'; // migration-import-allowed: multi-environment licence check
import { getTooljetEdition } from '@helpers/utils.helper'; // migration-import-allowed: multi-environment licence check
import { MigrationProgress } from '@helpers/migration.helper'; // migration-import-allowed: required progress logging
import { findTenantSchema } from '@helpers/tooljet_db.helper'; // migration-import-allowed: resolves the workspace's TJDB schema
import { InternalTableRelation } from '@entities/internal_table_relation.entity'; // migration-import-allowed: relation entity the replay reads
// Types only - the runtime services resolve via dynamic import so they match the edition-specific
// DI token (same approach as migration B).
import type { TooljetDbEnvironmentAssignmentService } from '@modules/tooljet-db/services/tooljet-db-environment-assignment.service'; // migration-import-allowed: type only
import type { TooljetDbTableOperationsService } from '@modules/tooljet-db/services/tooljet-db-table-operations.service'; // migration-import-allowed: type only
import type LicenseBase from '@modules/licensing/configs/LicenseBase'; // migration-import-allowed: type only

const MIGRATION_NAME = 'TjdbRolloutMigrationB2EnvironmentTwins1796278325000';

// Same wall-clock bound as migration B, for the same reason (see its class docblock).
const NEST_BOOT_TIMEOUT_MS = 120_000;

const describeTableFailure = (error: unknown): string => {
  const { message, code } = (error ?? {}) as { message?: string; code?: string };
  return code ? `${message} (${code})` : String(message ?? error);
};

/**
 * "Migration B2": gives every environment between development and production an empty twin of a
 * migrated table, with the baseline migration history applied, so all environments look the same
 * from the upgrade on. Migration B only made the development twin, which left Staging with no copy
 * of a table whose data sits in Production.
 *
 * Runs after migration B, in the same run for a workspace not yet upgraded (B moves the table to
 * production and clones development, B2 fills in the rest) and on its own for a workspace B already
 * ran for. Keyed on the shape B leaves behind - a relation with `id === internal_table_id` at the
 * highest-priority environment - so a workspace that is unlicensed, single-environment, or whose
 * table B skipped is left alone. Idempotent: a re-run keeps every existing twin and its data.
 *
 * Migration B is not edited: it shipped, and a workspace that already ran it never runs it again.
 * Boot-time deadlock and shared-transaction notes in migration B's class docblock apply here too -
 * all `internal_table*` work goes through `queryRunner.manager` with a SAVEPOINT per table.
 *
 * Revert order: this migration (down) before migration B (down).
 */
export class TjdbRolloutMigrationB2EnvironmentTwins1796278325000 implements MigrationInterface {
  public async up(queryRunner: QueryRunner): Promise<void> {
    const nestApp = await TjdbRolloutMigrationB2EnvironmentTwins1796278325000.withTimeout(
      NestFactory.createApplicationContext(await AppModule.register({ IS_GET_CONTEXT: true })),
      NEST_BOOT_TIMEOUT_MS,
      `${MIGRATION_NAME}: Nest boot exceeded ${NEST_BOOT_TIMEOUT_MS}ms. This almost always means an ` +
        `OnModuleInit/OnApplicationBootstrap somewhere in the AppModule graph is blocked waiting on a ` +
        `lock held earlier in this run on internal_tables - check for a provider newly reading ` +
        `internal_table* on boot.`
    );
    const tjdbConnection = new DataSource({ ...tooljetDbOrmconfig, name: `${MIGRATION_NAME}Tjdb` } as any);
    await tjdbConnection.initialize();
    const tjdbQueryRunner = tjdbConnection.createQueryRunner();
    await tjdbQueryRunner.connect();

    try {
      const importPath = await getImportPath(true);
      const { TooljetDbEnvironmentAssignmentService: EnvironmentAssignmentClass } = await import(
        `${importPath}/tooljet-db/services/tooljet-db-environment-assignment.service`
      );
      const { TooljetDbTableOperationsService: TableOperationsClass } = await import(
        `${importPath}/tooljet-db/services/tooljet-db-table-operations.service`
      );
      const { default: License } = await import(`${importPath}/licensing/configs/License`);

      await RequestContext.runWithTjdbBranch(DEFAULT_BRANCH, () =>
        TjdbRolloutMigrationB2EnvironmentTwins1796278325000.runMigrationB2({
          licenseInitService: nestApp.get(LicenseInitService, { strict: false }),
          License,
          environmentAssignmentService: nestApp.get(EnvironmentAssignmentClass, { strict: false }),
          tableOperationsService: nestApp.get(TableOperationsClass, { strict: false }),
          appManager: queryRunner.manager,
          tjdbQueryRunner,
        })
      );
    } finally {
      await tjdbQueryRunner.release();
      await tjdbConnection.destroy();
      await nestApp.close();
    }
  }

  /**
   * Drops every twin between development and production of a table in migration B's shape and
   * deletes its relation row (applications cascade). Development twins stay: they are migration B's
   * to remove.
   *
   * Destructive by nature: every staging-side relation of a table in migration B's shape is dropped
   * with its contents, including one a Builder promoted into before B2 ran - nothing tells that apart
   * from a twin B2 made. The shape filter (production relation with `id === internal_table_id`) only
   * keeps tables created after the rollout out of reach: their promoted relations are never in this
   * shape. The physical DROPs run last on a separate connection, like migration B's `down()`, so a
   * failed app-DB write drops nothing.
   */
  public async down(queryRunner: QueryRunner): Promise<void> {
    const tjdbConnection = new DataSource({ ...tooljetDbOrmconfig, name: `${MIGRATION_NAME}TjdbDown` } as any);
    await tjdbConnection.initialize();
    const tjdbQueryRunner = tjdbConnection.createQueryRunner();
    await tjdbQueryRunner.connect();

    try {
      const twins = await queryRunner.query(`
        SELECT twin.id AS twin_id, it.organization_id AS organization_id
        FROM internal_table_relations prod_relation
        JOIN internal_tables it ON it.id = prod_relation.internal_table_id
        JOIN app_environments prod ON prod.id = prod_relation.environment_id
        JOIN internal_table_relations twin ON twin.internal_table_id = prod_relation.internal_table_id
        JOIN app_environments twin_env ON twin_env.id = twin.environment_id
        WHERE prod_relation.id = prod_relation.internal_table_id
          AND prod.priority = (SELECT MAX(priority) FROM app_environments WHERE organization_id = it.organization_id)
          AND prod.priority <> 1
          AND twin.id <> twin.internal_table_id
          AND twin_env.priority > 1
          AND twin_env.priority < prod.priority
      `);

      for (const twin of twins) {
        await queryRunner.query(`DELETE FROM internal_table_relations WHERE id = $1`, [twin.twin_id]);
      }

      for (const twin of twins) {
        const schema = findTenantSchema(twin.organization_id);
        await tjdbQueryRunner.query(`DROP TABLE IF EXISTS "${schema}"."${twin.twin_id}" CASCADE`);
      }
    } finally {
      await tjdbQueryRunner.release();
      await tjdbConnection.destroy();
    }
  }

  /** Races `promise` against `ms`; a static method for the same loader reason as migration B's. */
  public static withTimeout<T>(promise: Promise<T>, ms: number, message: string): Promise<T> {
    return new Promise((resolve, reject) => {
      const timer = setTimeout(() => reject(new Error(message)), ms);
      promise.then(
        (value) => {
          clearTimeout(timer);
          resolve(value);
        },
        (error) => {
          clearTimeout(timer);
          reject(error);
        }
      );
    });
  }

  /** Same licence read as migration B: through `queryRunner.manager`, never a second connection or HTTP. */
  private static async isMultiEnvironmentLicensed(
    organizationId: string,
    deps: Pick<MigrationB2Deps, 'licenseInitService' | 'License' | 'appManager'>
  ): Promise<boolean> {
    const { licenseInitService, License, appManager } = deps;
    if (getTooljetEdition() === TOOLJET_EDITIONS.Cloud) {
      const organizationLicense = await licenseInitService.getLicenseInstanceForMigrationCloud(
        appManager,
        organizationId
      );
      return licenseInitService.getLicenseFieldValue(LICENSE_FIELD.MULTI_ENVIRONMENT, organizationLicense);
    }
    await licenseInitService.initForMigration(appManager);
    return licenseInitService.getLicenseFieldValue(LICENSE_FIELD.MULTI_ENVIRONMENT, License.Instance());
  }

  /**
   * The workspace loop. A static method so the e2e suite can drive it with a real QueryRunner's
   * manager instead of booting a second Nest context inside Jest (see migration B).
   */
  public static async runMigrationB2(deps: MigrationB2Deps): Promise<void> {
    const {
      licenseInitService,
      License,
      environmentAssignmentService,
      tableOperationsService,
      appManager,
      tjdbQueryRunner,
    } = deps;

    const organizations: Array<{ id: string }> = await appManager.query(`SELECT id FROM organizations`);
    console.log(
      `${MIGRATION_NAME}: [START] Creating a baseline twin in every environment: ${organizations.length} workspace(s).`
    );
    const progress = new MigrationProgress(MIGRATION_NAME, organizations.length || 1);
    let skippedTables = 0;

    for (const { id: organizationId } of organizations) {
      try {
        const licensed = await TjdbRolloutMigrationB2EnvironmentTwins1796278325000.isMultiEnvironmentLicensed(
          organizationId,
          { licenseInitService, License, appManager }
        );
        if (!licensed) continue;

        const tables: Array<{ id: string }> = await appManager.query(
          `SELECT id FROM internal_tables WHERE organization_id = $1 AND deleted_at IS NULL`,
          [organizationId]
        );

        // Pass 1: every twin exists before any foreign key replays, since a baseline FK resolves its
        // referenced table in the twin's own environment. SAVEPOINT per table - one bad row cannot
        // poison the shared transaction.
        for (const { id: internalTableId } of tables) {
          await appManager.query(`SAVEPOINT tjdb_env_twins`);
          try {
            await environmentAssignmentService.assignMissingEnvironmentTwins(
              internalTableId,
              organizationId,
              appManager,
              tjdbQueryRunner
            );
            await appManager.query(`RELEASE SAVEPOINT tjdb_env_twins`);
          } catch (error) {
            await appManager.query(`ROLLBACK TO SAVEPOINT tjdb_env_twins`);
            await appManager.query(`RELEASE SAVEPOINT tjdb_env_twins`);
            skippedTables++;
            console.warn(
              `${MIGRATION_NAME}: workspace=${organizationId} table=${internalTableId} twin creation skipped: ${describeTableFailure(
                error
              )}`
            );
          }
        }

        // Pass 2: replay the baseline foreign-key migration onto each twin that lacks it.
        for (const { id: internalTableId } of tables) {
          await appManager.query(`SAVEPOINT tjdb_env_twins_fk`);
          try {
            await replayForeignKeyBaselineOnTwins(appManager, tableOperationsService, tjdbQueryRunner, internalTableId);
            await appManager.query(`RELEASE SAVEPOINT tjdb_env_twins_fk`);
          } catch (error) {
            await appManager.query(`ROLLBACK TO SAVEPOINT tjdb_env_twins_fk`);
            await appManager.query(`RELEASE SAVEPOINT tjdb_env_twins_fk`);
            console.warn(
              `${MIGRATION_NAME}: workspace=${organizationId} table=${internalTableId} foreign-key replay skipped: ${describeTableFailure(
                error
              )}`
            );
          }
        }
      } catch (error) {
        console.error(`${MIGRATION_NAME}: workspace=${organizationId} failed; continuing.`, error);
      } finally {
        progress.show();
      }
    }

    console.log(
      `${MIGRATION_NAME}: [SUCCESS] Baseline twins finished.` +
        (skippedTables ? ` ${skippedTables} table(s) skipped, listed above.` : '')
    );
  }
}

interface MigrationB2Deps {
  licenseInitService: LicenseInitService;
  License: { Instance(): LicenseBase };
  environmentAssignmentService: TooljetDbEnvironmentAssignmentService;
  tableOperationsService: TooljetDbTableOperationsService;
  appManager: EntityManager;
  tjdbQueryRunner: QueryRunner;
}

/** Every twin of the table (relation with its own minted id, any environment) that has not confirmed
 *  the baseline foreign-key migration (sequence 2) gets it replayed. */
async function replayForeignKeyBaselineOnTwins(
  appManager: EntityManager,
  tableOperationsService: TooljetDbTableOperationsService,
  tjdbQueryRunner: QueryRunner,
  internalTableId: string
): Promise<void> {
  const [fkMigration] = await appManager.query(
    `SELECT id FROM internal_table_migrations
     WHERE internal_table_id = $1 AND kind = 'baseline' AND sequence = 2`,
    [internalTableId]
  );
  if (!fkMigration) return;

  const twins = await appManager.query(
    `SELECT r.id, r.internal_table_id, r.environment_id, r.branch_id, r.configurations
     FROM internal_table_relations r
     WHERE r.internal_table_id = $1 AND r.id <> r.internal_table_id`,
    [internalTableId]
  );

  for (const twin of twins) {
    // Re-run safety: the FK is already on the twin and applyMigrations' catch would delete the
    // confirmed application row on the "constraint already exists" error.
    const [alreadyApplied] = await appManager.query(
      `SELECT 1 FROM internal_table_migration_applications
       WHERE migration_id = $1 AND relation_id = $2 AND applied_at IS NOT NULL`,
      [fkMigration.id, twin.id]
    );
    if (alreadyApplied) continue;

    const twinRelation = appManager.getRepository(InternalTableRelation).create({
      id: twin.id,
      internalTableId: twin.internal_table_id,
      environmentId: twin.environment_id,
      branchId: twin.branch_id,
      configurations: twin.configurations,
    });
    // `.connection.manager` (no bound query runner): applyMigrations creates and releases its own
    // TJDB runner per call, so it never releases this migration's long-lived one.
    await tableOperationsService.applyMigrations([fkMigration.id], twinRelation, {
      appManager,
      tjdbManager: tjdbQueryRunner.connection.manager,
    });
  }
}
