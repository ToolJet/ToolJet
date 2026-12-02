/** @group platform */
import { INestApplication } from '@nestjs/common';
import { randomUUID } from 'crypto';
import { EntityManager } from 'typeorm';
import {
  closeTestApp,
  createApplication,
  createApplicationVersion,
  createDataSource,
  createUser,
  ensureAppEnvironments,
  getAllEnvironments,
  getDefaultDataSource,
  initTestApp,
  resolveOrSeedDefaultBranch,
} from 'test-helper';
import { EncryptionService } from '@modules/encryption/service';
import { MoveFreePlanDataToProduction1795500000000 as Migration } from '@migrations/data/1795500000000-MoveFreePlanDataToProduction';

describe('MoveFreePlanDataToProduction1795500000000', () => {
  let app: INestApplication;
  const encryption = new EncryptionService();
  const query = (sql: string, params?: unknown[]) => getDefaultDataSource().query(sql, params);

  const credential = async (value: string): Promise<string> => {
    const ciphertext = await encryption.encryptColumnValue('credentials', 'value', value);
    const [row] = await query(`INSERT INTO credentials (value_ciphertext) VALUES ($1) RETURNING id`, [ciphertext]);
    return row.id;
  };
  const secretOf = async (credentialId: string): Promise<string> => {
    const [row] = await query(`SELECT value_ciphertext FROM credentials WHERE id = $1`, [credentialId]);
    return encryption.decryptColumnValue('credentials', 'value', row.value_ciphertext);
  };
  const optionsOf = async (dataSourceId: string, environmentId: string) => {
    const [row] = await query(
      `SELECT o.id, o.options FROM data_source_version_options o
         JOIN data_source_versions v ON v.id = o.data_source_version_id
        WHERE v.data_source_id = $1 AND o.environment_id = $2`,
      [dataSourceId, environmentId]
    );
    return row;
  };
  const insertOptions = async (dataSourceId: string, environmentId: string, options: object) => {
    const [row] = await query(
      `INSERT INTO data_source_version_options (data_source_version_id, environment_id, options)
       SELECT id, $2, $3::jsonb FROM data_source_versions WHERE data_source_id = $1 RETURNING id`,
      [dataSourceId, environmentId, JSON.stringify(options)]
    );
    return row.id;
  };

  async function seedWorkspace(email: string) {
    const { user } = await createUser(app, { email, groups: ['admin', 'end-user'] });
    await ensureAppEnvironments(app, user.organizationId);
    const [development, staging, production] = await getAllEnvironments(app, user.organizationId);
    const application = await createApplication(app, { name: `app-${email}`, user });
    const version = await createApplicationVersion(app, application, { currentEnvironmentId: development.id });
    return { user, development, staging, production, application, version };
  }

  let free: Awaited<ReturnType<typeof seedWorkspace>>;
  let licensed: Awaited<ReturnType<typeof seedWorkspace>>;
  let filledDataSourceId: string;
  let developmentOnlyDataSourceId: string;
  let tableId: string;
  let scheduleId: string;
  let appUpdatedAt: string;

  beforeAll(async () => {
    ({ app } = await initTestApp());
    free = await seedWorkspace('free-plan@tooljet.io');
    licensed = await seedWorkspace('licensed-plan@tooljet.io');

    const releasedVersion = await createApplicationVersion(app, free.application, {
      name: 'released',
      currentEnvironmentId: free.production.id,
    });
    await query(`UPDATE app_versions SET promoted_from = $2 WHERE id = $1`, [releasedVersion.id, free.development.id]);

    const filled = await createDataSource(app, { application: free.application, name: 'pg', kind: 'postgresql' });
    filledDataSourceId = filled.id;
    const developmentOptionId = await insertOptions(filled.id, free.development.id, {
      host: { value: 'dev-host', encrypted: false },
      password: { credential_id: await credential('dev-password'), encrypted: true },
      api_key: { credential_id: await credential('dev-key'), encrypted: true },
    });
    await insertOptions(filled.id, free.production.id, {
      host: { value: '', encrypted: false },
      password: { credential_id: await credential(''), encrypted: true },
      api_key: { credential_id: await credential('prod-key'), encrypted: true },
    });
    await query(
      `INSERT INTO datasource_user_token_data (user_id, data_source_version_option_id, auth_token) VALUES ($1, $2, 'token')`,
      [free.user.id, developmentOptionId]
    );

    const developmentOnly = await createDataSource(app, {
      application: free.application,
      name: 'rest',
      kind: 'restapi',
    });
    developmentOnlyDataSourceId = developmentOnly.id;
    await insertOptions(developmentOnly.id, free.development.id, { url: { value: 'https://dev', encrypted: false } });

    tableId = randomUUID();
    await query(`INSERT INTO internal_tables (id, organization_id, table_name) VALUES ($1, $2, 'orders')`, [
      tableId,
      free.user.organizationId,
    ]);
    const branch = await resolveOrSeedDefaultBranch(free.user.organizationId);
    await query(
      `INSERT INTO internal_table_relations (id, internal_table_id, environment_id, branch_id) VALUES ($1, $1, $2, $3)`,
      [tableId, free.development.id, branch.id]
    );

    const workflow = await createApplication(app, { name: 'flow', user: free.user, type: 'workflow' });
    const workflowVersion = await createApplicationVersion(app, workflow, {
      currentEnvironmentId: free.development.id,
    });
    [{ id: scheduleId }] = await query(
      `INSERT INTO workflow_schedules (workflow_id, app_id, environment_id, timezone) VALUES ($1, $2, $3, 'UTC') RETURNING id`,
      [workflowVersion.id, workflow.id, free.development.id]
    );

    await query(`UPDATE apps SET updated_at = '2020-01-01 00:00:00' WHERE id = $1`, [free.application.id]);
    appUpdatedAt = '2020-01-01 00:00:00';

    await Migration.run(getDefaultDataSource().manager, async (id) => id === licensed.user.organizationId);
  });

  afterAll(async () => {
    await closeTestApp(app);
  });

  it('moves development versions to production and clears promoted_from, keeping apps.updated_at', async () => {
    const versions = await query(`SELECT current_environment_id, promoted_from FROM app_versions WHERE app_id = $1`, [
      free.application.id,
    ]);
    expect(versions).toHaveLength(2);
    expect(versions).toEqual(versions.map(() => ({ current_environment_id: free.production.id, promoted_from: null })));
    const [{ updated_at }] = await query(`SELECT updated_at::text AS updated_at FROM apps WHERE id = $1`, [
      free.application.id,
    ]);
    expect(updated_at).toBe(appUpdatedAt);
  });

  it('fills blank production options from development and never overwrites a set one', async () => {
    const { options } = await optionsOf(filledDataSourceId, free.production.id);
    expect(options.host).toEqual({ value: 'dev-host', encrypted: false });
    expect(await secretOf(options.password.credential_id)).toBe('dev-password');
    expect(await secretOf(options.api_key.credential_id)).toBe('prod-key');
  });

  it('copies options into production when production has no row', async () => {
    const { options } = await optionsOf(developmentOnlyDataSourceId, free.production.id);
    expect(options).toEqual({ url: { value: 'https://dev', encrypted: false } });
  });

  it('copies user tokens into production', async () => {
    const { id } = await optionsOf(filledDataSourceId, free.production.id);
    const tokens = await query(
      `SELECT user_id, auth_token FROM datasource_user_token_data WHERE data_source_version_option_id = $1`,
      [id]
    );
    expect(tokens).toEqual([{ user_id: free.user.id, auth_token: 'token' }]);
  });

  it('re-points ToolJet database relations and workflow schedules to production', async () => {
    const [relation] = await query(`SELECT environment_id FROM internal_table_relations WHERE id = $1`, [tableId]);
    expect(relation.environment_id).toBe(free.production.id);
    const [schedule] = await query(`SELECT environment_id FROM workflow_schedules WHERE id = $1`, [scheduleId]);
    expect(schedule.environment_id).toBe(free.production.id);
  });

  it('disables development and staging', async () => {
    const environments = await query(`SELECT id, enabled FROM app_environments WHERE organization_id = $1`, [
      free.user.organizationId,
    ]);
    expect(environments).toEqual(
      expect.arrayContaining([
        { id: free.development.id, enabled: false },
        { id: free.staging.id, enabled: false },
        { id: free.production.id, enabled: true },
      ])
    );
  });

  it('leaves a licensed workspace untouched', async () => {
    const [version] = await query(`SELECT current_environment_id FROM app_versions WHERE id = $1`, [
      licensed.version.id,
    ]);
    expect(version.current_environment_id).toBe(licensed.development.id);
    const environments = await query(`SELECT enabled FROM app_environments WHERE organization_id = $1`, [
      licensed.user.organizationId,
    ]);
    expect(environments).toEqual([{ enabled: true }, { enabled: true }, { enabled: true }]);
  });

  it('changes nothing on a rerun', async () => {
    const snapshot = () =>
      Promise.all([
        query(`SELECT id, current_environment_id, updated_at FROM app_versions ORDER BY id`),
        query(`SELECT id, options, updated_at FROM data_source_version_options ORDER BY id`),
        query(`SELECT id FROM datasource_user_token_data ORDER BY id`),
        query(`SELECT id, environment_id FROM internal_table_relations ORDER BY id`),
        query(`SELECT id, enabled, updated_at FROM app_environments ORDER BY id`),
        query(`SELECT count(*) FROM credentials`),
      ]);
    const before = await snapshot();
    await Migration.run(getDefaultDataSource().manager, async (id) => id === licensed.user.organizationId);
    expect(await snapshot()).toEqual(before);
  });

  it.each(['40P01', '40001', '55P03'])('rethrows %s so the runner retries, and skips on other errors', async (code) => {
    const failWith = (errorCode: string) =>
      ({
        query: async (sql: string) => {
          if (sql.includes('FROM organizations')) return [{ id: 'org' }];
          if (sql.includes('FROM app_environments'))
            return [
              { id: 'development', priority: 1, is_default: false },
              { id: 'production', priority: 3, is_default: true },
            ];
          if (sql.includes('UPDATE app_versions')) throw Object.assign(new Error('failed'), { code: errorCode });
          return [];
        },
      }) as unknown as EntityManager;
    await expect(Migration.run(failWith(code), async () => false)).rejects.toMatchObject({ code });
    await expect(Migration.run(failWith('23503'), async () => false)).resolves.toBeUndefined();
  });
});
