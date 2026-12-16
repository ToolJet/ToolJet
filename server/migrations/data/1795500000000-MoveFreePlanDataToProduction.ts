import { EntityManager, MigrationInterface, QueryRunner } from 'typeorm';
import { NestFactory } from '@nestjs/core'; // migration-import-allowed: boots the app context for the licence check
import { AppModule } from '@modules/app/module'; // migration-import-allowed: boots the app context for the licence check
import { getImportPath, TOOLJET_EDITIONS } from '@modules/app/constants';
import { LicenseInitService } from '@modules/licensing/interfaces/IService';
import { LICENSE_FIELD } from '@modules/licensing/constants';
import { getTooljetEdition } from '@helpers/utils.helper';
import { EncryptionService } from '@modules/encryption/service';
import { isTransientError } from '../../src/migration-helpers/migration-locks'; // migration-import-allowed: same retryable codes as the runner

const MIGRATION_NAME = 'MoveFreePlanDataToProduction1795500000000';
const NEST_BOOT_TIMEOUT_MS = 120_000;

type IsLicensed = (organizationId: string) => Promise<boolean>;
type Option = { value?: unknown; credential_id?: string; workspace_constant?: string; encrypted?: boolean };
type Options = Record<string, Option>;

/**
 * Workspaces without the multi-environment licence now run on Production only. Moves each one's
 * Development data to Production once and disables Development and Staging. Licensed workspaces are
 * skipped. Never overwrites a value Production already has, so a rerun changes nothing.
 */
export class MoveFreePlanDataToProduction1795500000000 implements MigrationInterface {
  public async up(queryRunner: QueryRunner): Promise<void> {
    const manager = queryRunner.manager;
    const edition = getTooljetEdition();
    if (edition === TOOLJET_EDITIONS.CE) {
      await MoveFreePlanDataToProduction1795500000000.run(manager, async () => false);
      return;
    }

    const nestApp = await MoveFreePlanDataToProduction1795500000000.withTimeout(
      NestFactory.createApplicationContext(await AppModule.register({ IS_GET_CONTEXT: true })),
      NEST_BOOT_TIMEOUT_MS,
      `${MIGRATION_NAME}: Nest boot exceeded ${NEST_BOOT_TIMEOUT_MS}ms; a provider on the boot path is likely blocked on a lock this run holds.`
    );
    try {
      const licenseInitService = nestApp.get(LicenseInitService, { strict: false });
      const { default: License } = await import(`${await getImportPath(true)}/licensing/configs/License`);
      let instanceLicensed: boolean | undefined;
      const isLicensed: IsLicensed = async (organizationId) => {
        if (edition === TOOLJET_EDITIONS.Cloud) {
          const organizationLicense = await licenseInitService.getLicenseInstanceForMigrationCloud(
            manager,
            organizationId
          );
          return !!licenseInitService.getLicenseFieldValue(LICENSE_FIELD.MULTI_ENVIRONMENT, organizationLicense);
        }
        if (instanceLicensed === undefined) {
          await licenseInitService.initForMigration(manager);
          instanceLicensed = !!licenseInitService.getLicenseFieldValue(
            LICENSE_FIELD.MULTI_ENVIRONMENT,
            License.Instance()
          );
        }
        return instanceLicensed;
      };
      await MoveFreePlanDataToProduction1795500000000.run(manager, isLicensed);
    } finally {
      await nestApp.close();
    }
  }

  public async down(): Promise<void> {
    // Not reversible: which rows sat in Development before the move is not recorded.
  }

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

  /** The workspace loop. Static so a spec can drive it with its own licence answer. */
  public static async run(manager: EntityManager, isLicensed: IsLicensed): Promise<void> {
    const organizations: Array<{ id: string }> = await manager.query(`SELECT id FROM organizations ORDER BY id`);
    const total = organizations.length;
    console.log(`${MIGRATION_NAME}: [START] Moving unlicensed workspaces to production: ${total}`);
    const encryption = new EncryptionService();

    for (const [index, { id: organizationId }] of organizations.entries()) {
      try {
        if (await isLicensed(organizationId)) continue;
        const environments: Array<{ id: string; priority: number; is_default: boolean }> = await manager.query(
          `SELECT id, priority, "default" AS is_default FROM app_environments WHERE organization_id = $1`,
          [organizationId]
        );
        const development = environments.filter((env) => env.priority === 1);
        const production = environments.filter((env) => env.is_default);
        const maxPriority = Math.max(...environments.map((env) => env.priority));
        if (
          development.length !== 1 ||
          production.length !== 1 ||
          production[0].priority !== maxPriority ||
          development[0].id === production[0].id
        ) {
          console.warn(`${MIGRATION_NAME}: [SKIP] workspace=${organizationId}: environments are ambiguous`);
          continue;
        }

        await manager.query(`SAVEPOINT move_free_plan_data`);
        try {
          await this.moveWorkspace(manager, encryption, organizationId, development[0].id, production[0].id);
          await manager.query(`RELEASE SAVEPOINT move_free_plan_data`);
        } catch (error) {
          if (isTransientError(error)) throw error;
          await manager.query(`ROLLBACK TO SAVEPOINT move_free_plan_data`);
          await manager.query(`RELEASE SAVEPOINT move_free_plan_data`);
          console.warn(`${MIGRATION_NAME}: workspace=${organizationId} skipped: ${(error as Error)?.message}`);
        }
      } finally {
        const done = index + 1;
        console.log(`${MIGRATION_NAME}: [PROGRESS] ${done}/${total} (${Math.round((done / total) * 100)}%)`);
      }
    }
    console.log(`${MIGRATION_NAME}: [SUCCESS] Moving unlicensed workspaces to production finished.`);
  }

  private static async moveWorkspace(
    manager: EntityManager,
    encryption: EncryptionService,
    organizationId: string,
    developmentId: string,
    productionId: string
  ): Promise<void> {
    const apps: Array<{ id: string; updated_at: string }> = await manager.query(
      `SELECT id, updated_at::text AS updated_at FROM apps WHERE organization_id = $1`,
      [organizationId]
    );
    const movedVersions = this.rows<{ id: string }>(
      await manager.query(
        `UPDATE app_versions v SET current_environment_id = $2
           FROM apps a WHERE a.id = v.app_id AND a.organization_id = $1 AND v.current_environment_id = $3
         RETURNING v.id`,
        [organizationId, productionId, developmentId]
      )
    );
    await manager.query(
      `UPDATE app_versions v SET promoted_from = NULL
         FROM apps a WHERE a.id = v.app_id AND a.organization_id = $1 AND v.promoted_from IS NOT NULL`,
      [organizationId]
    );
    if (apps.length) {
      await manager.query(
        `UPDATE apps a SET updated_at = s.updated_at
           FROM unnest($1::uuid[], $2::timestamp[]) AS s(id, updated_at)
          WHERE a.id = s.id AND a.updated_at IS DISTINCT FROM s.updated_at`,
        [apps.map((app) => app.id), apps.map((app) => app.updated_at)]
      );
    }

    await manager.query(
      `UPDATE workflow_schedules ws SET environment_id = $2
         FROM app_versions v JOIN apps a ON a.id = v.app_id
        WHERE v.id = ws.workflow_id AND a.organization_id = $1 AND ws.environment_id = $3`,
      [organizationId, productionId, developmentId]
    );
    await manager.query(
      `UPDATE workflow_approval_requests SET environment_id = $2
        WHERE organization_id = $1 AND status = 'pending' AND environment_id = $3`,
      [organizationId, productionId, developmentId]
    );

    await this.fillProductionOptions(manager, encryption, developmentId, productionId);

    await manager.query(
      `INSERT INTO datasource_user_token_data (user_id, data_source_version_option_id, auth_token, refresh_token, more_details)
       SELECT t.user_id, p.id, t.auth_token, t.refresh_token, t.more_details
         FROM datasource_user_token_data t
         JOIN data_source_version_options d ON d.id = t.data_source_version_option_id AND d.environment_id = $1
         JOIN data_source_version_options p ON p.data_source_version_id = d.data_source_version_id AND p.environment_id = $2
        WHERE NOT EXISTS (
          SELECT 1 FROM datasource_user_token_data x
           WHERE x.data_source_version_option_id = p.id AND x.user_id IS NOT DISTINCT FROM t.user_id)`,
      [developmentId, productionId]
    );

    await manager.query(
      `UPDATE internal_table_relations r SET environment_id = $2
         FROM internal_tables it
        WHERE it.id = r.internal_table_id AND it.organization_id = $1 AND r.environment_id = $3
          AND NOT EXISTS (
            SELECT 1 FROM internal_table_relations x
             WHERE x.internal_table_id = r.internal_table_id AND x.branch_id = r.branch_id AND x.environment_id = $2)`,
      [organizationId, productionId, developmentId]
    );

    await manager.query(
      `UPDATE app_environments SET enabled = false, updated_at = now()
        WHERE organization_id = $1 AND id <> $2 AND enabled = true`,
      [organizationId, productionId]
    );

    if (movedVersions.length) {
      console.log(
        `${MIGRATION_NAME}: [MOVED] workspace=${organizationId} versions=${movedVersions.map((v) => v.id).join(',')}`
      );
    }
  }

  /** Per key, fills Production only where it is blank; a missing Production row gets a copy. */
  private static async fillProductionOptions(
    manager: EntityManager,
    encryption: EncryptionService,
    developmentId: string,
    productionId: string
  ): Promise<void> {
    const rows: Array<{ id: string; data_source_version_id: string; environment_id: string; options: Options }> =
      await manager.query(
        `SELECT id, data_source_version_id, environment_id, options
           FROM data_source_version_options WHERE environment_id IN ($1, $2)`,
        [developmentId, productionId]
      );
    const isBlank = async (option: Option | undefined): Promise<boolean> => {
      if (!option) return true;
      if (option.credential_id && !option.workspace_constant) {
        const [credential] = await manager.query(`SELECT value_ciphertext FROM credentials WHERE id = $1`, [
          option.credential_id,
        ]);
        if (!credential) return true;
        try {
          return (await encryption.decryptColumnValue('credentials', 'value', credential.value_ciphertext)) === '';
        } catch {
          return false;
        }
      }
      if (option.encrypted) return false;
      return option.value === '' || option.value === null || option.value === undefined;
    };
    const copy = async (option: Option): Promise<Option> => {
      if (!option.credential_id) return { ...option };
      const [credential] = await manager.query(
        `INSERT INTO credentials (value_ciphertext, created_at, updated_at)
         SELECT value_ciphertext, now(), now() FROM credentials WHERE id = $1 RETURNING id`,
        [option.credential_id]
      );
      return { ...option, credential_id: credential?.id };
    };

    for (const development of rows.filter((row) => row.environment_id === developmentId)) {
      const production = rows.find(
        (row) =>
          row.environment_id === productionId && row.data_source_version_id === development.data_source_version_id
      );
      const options: Options = { ...(production?.options ?? {}) };
      let changed = false;
      for (const [key, option] of Object.entries(development.options ?? {})) {
        if (production && (!(await isBlank(options[key])) || (await isBlank(option)))) continue;
        options[key] = await copy(option);
        changed = true;
      }
      if (!production) {
        await manager.query(
          `INSERT INTO data_source_version_options (data_source_version_id, environment_id, options)
           VALUES ($1, $2, $3::jsonb)`,
          [development.data_source_version_id, productionId, JSON.stringify(options)]
        );
      } else if (changed) {
        await manager.query(
          `UPDATE data_source_version_options SET options = $2::jsonb, updated_at = now() WHERE id = $1`,
          [production.id, JSON.stringify(options)]
        );
      }
    }
  }

  private static rows<T>(result: unknown): T[] {
    return (Array.isArray(result) && Array.isArray(result[0]) ? result[0] : result) as T[];
  }
}
