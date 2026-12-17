import * as request from 'supertest';
import { INestApplication } from '@nestjs/common';
import {
  createUser,
  initTestApp,
  closeTestApp,
  ensureAppEnvironments,
  getAllEnvironments,
  createAppWithDependencies,
  createApplication,
  createApplicationVersion,
  createDataSource,
  login,
  updateEntity,
  getDefaultDataSource,
} from 'test-helper';
import { encode } from 'js-base64';
import { DataSource } from 'src/entities/data_source.entity';
import { File } from 'src/entities/file.entity';
import { Plugin } from 'src/entities/plugin.entity';
import { CredentialsService } from '@modules/encryption/services/credentials.service';
import { User } from '@entities/user.entity';
import { DataQuery } from '@entities/data_query.entity';
import { WorkspaceBranch } from '@entities/workspace_branch.entity';
import { GitSyncConfigsUtilService } from '@modules/git-sync-configs/util.service';
import { AppImportExportService } from '@modules/apps/services/app-import-export.service';
import { NormalizePluginDataSourceOptions1797360691000 } from '@migrations/data/1797360691000-NormalizePluginDataSourceOptions';

type StoredOption = { value?: unknown; encrypted?: boolean; credential_id?: string };

async function storedOptions(dataSourceId: string, environmentId: string): Promise<Record<string, StoredOption>> {
  const [row] = await getDefaultDataSource().query(
    `SELECT dsvo.options FROM data_source_version_options dsvo
       JOIN data_source_versions dsv ON dsv.id = dsvo.data_source_version_id
      WHERE dsv.data_source_id = $1 AND dsvo.environment_id = $2`,
    [dataSourceId, environmentId]
  );
  return row.options;
}

async function seedPlugin(manifest: object): Promise<Plugin> {
  const manager = getDefaultDataSource().manager;
  const file = (data: string) => manager.save(manager.create(File, { filename: 'file', data: Buffer.from(data) }));
  const [index, operations, icon, manifestFile] = await Promise.all([
    file(''),
    file(encode('{}')),
    file(''),
    file(encode(JSON.stringify(manifest))),
  ]);
  return manager.save(
    manager.create(Plugin, {
      pluginId: 'manifest-test-plugin',
      name: 'Manifest test plugin',
      repo: '',
      version: '1.0.0',
      description: '',
      indexFileId: index.id,
      operationsFileId: operations.id,
      iconFileId: icon.id,
      manifestFileId: manifestFile.id,
    })
  );
}

/** @group platform */
describe('DataSourcesController', () => {
  let nestApp: INestApplication;

  beforeAll(async () => {
    ({ app: nestApp } = await initTestApp());
  });

  afterEach(() => {
    jest.resetAllMocks();
  });

  afterAll(async () => {
    await closeTestApp(nestApp);
  }, 60_000);

  describe('POST /api/data-sources | Create data source', () => {
    it('should allow admin to create a data source', async () => {
      const adminUserData = await createUser(nestApp, {
        email: 'admin@tooljet.io',
        groups: ['all_users', 'admin'],
      });
      await ensureAppEnvironments(nestApp, adminUserData.organization.id);

      const loggedUser = await login(nestApp, adminUserData.user.email);

      const response = await request(nestApp.getHttpServer())
        .post('/api/data-sources')
        .set('tj-workspace-id', adminUserData.user.defaultOrganizationId)
        .set('Cookie', loggedUser.tokenCookie)
        .send({ name: 'test_data_source', kind: 'restapi', options: [] });

      expect(response.statusCode).toBe(201);
      expect(response.body).toMatchObject({
        name: 'test_data_source',
        kind: 'restapi',
        organizationId: adminUserData.organization.id,
      });
    });

    it('should not allow unauthenticated users to create data sources', async () => {
      const response = await request(nestApp.getHttpServer())
        .post('/api/data-sources')
        .send({ name: 'test_data_source', kind: 'restapi', options: [] });

      expect(response.statusCode).toBe(401);
    });
  });

  describe('GET /api/data-sources/:organizationId | List data sources', () => {
    it('should allow admin to list data sources', async () => {
      const adminUserData = await createUser(nestApp, {
        email: 'admin@tooljet.io',
        groups: ['all_users', 'admin'],
      });
      await ensureAppEnvironments(nestApp, adminUserData.organization.id);

      const loggedUser = await login(nestApp, adminUserData.user.email);

      // Create a data source via the API so it has the correct organizationId
      await request(nestApp.getHttpServer())
        .post('/api/data-sources')
        .set('tj-workspace-id', adminUserData.user.defaultOrganizationId)
        .set('Cookie', loggedUser.tokenCookie)
        .send({ name: 'list_test_data_source', kind: 'restapi', options: [] });

      const response = await request(nestApp.getHttpServer())
        .get(`/api/data-sources/${adminUserData.organization.id}`)
        .set('tj-workspace-id', adminUserData.user.defaultOrganizationId)
        .set('Cookie', loggedUser.tokenCookie);

      expect(response.statusCode).toBe(200);
      expect(response.body.data_sources).toBeDefined();
      expect(Array.isArray(response.body.data_sources)).toBe(true);

      const found = response.body.data_sources.find((ds: any) => ds.name === 'list_test_data_source');
      expect(found).toBeDefined();
    });

    it('should not allow user from another org to list data sources', async () => {
      const adminUserData = await createUser(nestApp, {
        email: 'admin@tooljet.io',
        groups: ['all_users', 'admin'],
      });
      const anotherOrgAdminUserData = await createUser(nestApp, {
        email: 'another@tooljet.io',
        groups: ['all_users', 'admin'],
      });

      const loggedAnotherUser = await login(nestApp, anotherOrgAdminUserData.user.email);

      // Try to list data sources for admin's org using another org's user
      const response = await request(nestApp.getHttpServer())
        .get(`/api/data-sources/${adminUserData.organization.id}`)
        .set('tj-workspace-id', anotherOrgAdminUserData.user.defaultOrganizationId)
        .set('Cookie', loggedAnotherUser.tokenCookie);

      // OrganizationValidateGuard rejects cross-org access
      expect(response.statusCode).toBe(403);
    });
  });

  describe('PUT /api/data-sources/:id | Update data source', () => {
    it('should allow admin to update a data source', async () => {
      const adminUserData = await createUser(nestApp, {
        email: 'admin@tooljet.io',
        groups: ['all_users', 'admin'],
      });
      await ensureAppEnvironments(nestApp, adminUserData.organization.id);

      const loggedUser = await login(nestApp, adminUserData.user.email);

      // Create a data source via the API
      const createResponse = await request(nestApp.getHttpServer())
        .post('/api/data-sources')
        .set('tj-workspace-id', adminUserData.user.defaultOrganizationId)
        .set('Cookie', loggedUser.tokenCookie)
        .send({ name: 'update_test_data_source', kind: 'restapi', options: [] });

      const dataSourceId = createResponse.body.id;

      // Get default environment for environment_id query param
      const environments = await getAllEnvironments(nestApp, adminUserData.organization.id);
      const defaultEnv = environments.find((e: any) => e.isDefault) || environments[0];

      const response = await request(nestApp.getHttpServer())
        .put(`/api/data-sources/${dataSourceId}?environment_id=${defaultEnv.id}`)
        .set('tj-workspace-id', adminUserData.user.defaultOrganizationId)
        .set('Cookie', loggedUser.tokenCookie)
        .send({ name: 'updated_data_source_name', options: [] });

      expect(response.statusCode).toBe(200);
    });

    it('should not allow user from another org to update', async () => {
      const adminUserData = await createUser(nestApp, {
        email: 'admin@tooljet.io',
        groups: ['all_users', 'admin'],
      });
      // Note: createAppWithDependencies below creates app which seeds environments
      const anotherOrgAdminUserData = await createUser(nestApp, {
        email: 'another@tooljet.io',
        groups: ['all_users', 'admin'],
      });

      // Create data source using createAppWithDependencies, then set organizationId
      const { dataSource } = await createAppWithDependencies(nestApp, adminUserData.user, {
        isQueryNeeded: false,
      });
      await updateEntity(DataSource, dataSource.id, {
        organizationId: adminUserData.organization.id,
      });

      const loggedAnotherUser = await login(nestApp, anotherOrgAdminUserData.user.email);

      const response = await request(nestApp.getHttpServer())
        .put(`/api/data-sources/${dataSource.id}`)
        .set('tj-workspace-id', anotherOrgAdminUserData.user.defaultOrganizationId)
        .set('Cookie', loggedAnotherUser.tokenCookie)
        .send({ name: 'hacked_name' });

      // Cross-org access is rejected with a clean 404 (data source not found for
      // this org) — previously an uncaught EntityNotFoundError crashed with a 500.
      expect(response.statusCode).toBe(404);
    });
  });

  describe('Encrypted flag of stored options', () => {
    async function adminSession(email: string) {
      const adminUserData = await createUser(nestApp, { email, groups: ['all_users', 'admin'] });
      await ensureAppEnvironments(nestApp, adminUserData.organization.id);
      const loggedUser = await login(nestApp, adminUserData.user.email);
      const environments = await getAllEnvironments(nestApp, adminUserData.organization.id);
      const defaultEnv = environments.find((e: any) => e.isDefault) || environments[0];
      const send = (method: 'post' | 'put', url: string, body: object) =>
        request(nestApp.getHttpServer())
          [method](url)
          .set('tj-workspace-id', adminUserData.user.defaultOrganizationId)
          .set('Cookie', loggedUser.tokenCookie)
          .send(body);
      return { send, environmentId: defaultEnv.id, organizationId: adminUserData.organization.id };
    }

    const credentialValue = (option: StoredOption) =>
      nestApp.get(CredentialsService).getValue(option.credential_id as string);

    // A manifest that describes the option only by its form field type.
    const passwordFieldManifest = {
      source: { options: {} },
      properties: {
        region: { label: 'Region', key: 'region', type: 'text' },
        auth: { type: 'dropdown', basic: { token: { label: 'Token', key: 'apiKey', type: 'password' } } },
      },
    };

    async function seedBranch(organizationId: string, isDefault: boolean): Promise<WorkspaceBranch> {
      const repository = getDefaultDataSource().getRepository(WorkspaceBranch);
      const existing = await repository.findOne({ where: { organizationId, isDefault } });
      return (
        existing ??
        repository.save(repository.create({ organizationId, name: isDefault ? 'main' : 'feature', isDefault }))
      );
    }

    async function createPluginSource(
      { send, environmentId }: Awaited<ReturnType<typeof adminSession>>,
      options: object[],
      branchId?: string
    ) {
      const plugin = await seedPlugin(passwordFieldManifest);
      return send('post', `/api/data-sources${branchId ? `?branch_id=${branchId}` : ''}`, {
        name: 'password_field_source',
        kind: 'manifest-test-plugin',
        plugin_id: plugin.id,
        environment_id: environmentId,
        options,
      });
    }

    it('should apply the manifest field type to a nested form field on create', async () => {
      const session = await adminSession('manifest-password@tooljet.io');
      const response = await createPluginSource(session, [
        { key: 'apiKey', value: 'plugin-api-key' },
        { key: 'region', value: 'eu' },
      ]);
      expect(response.statusCode).toBe(201);

      const options = await storedOptions(response.body.id, session.environmentId);
      expect(options.apiKey).toEqual({ credential_id: expect.any(String), encrypted: true });
      expect(options.region).toEqual({ value: 'eu', encrypted: false });
      await expect(credentialValue(options.apiKey)).resolves.toBe('plugin-api-key');
    });

    it('should apply the manifest flag when creating on a branch', async () => {
      const session = await adminSession('manifest-branch@tooljet.io');
      const branch = await seedBranch(session.organizationId, false);
      const response = await createPluginSource(
        session,
        [{ key: 'apiKey', value: 'plugin-api-key', encrypted: false }],
        branch.id
      );
      expect(response.statusCode).toBe(201);

      const [version] = await getDefaultDataSource().query(
        `SELECT branch_id FROM data_source_versions WHERE data_source_id = $1`,
        [response.body.id]
      );
      expect(version.branch_id).toBe(branch.id);
      const options = await storedOptions(response.body.id, session.environmentId);
      expect(options.apiKey).toEqual({ credential_id: expect.any(String), encrypted: true });
    });

    it('should store a non-string value of an encrypted option as JSON', async () => {
      const session = await adminSession('manifest-json@tooljet.io');
      const response = await createPluginSource(session, [{ key: 'apiKey', value: [['x-key', 'abc']] }]);
      expect(response.statusCode).toBe(201);

      const options = await storedOptions(response.body.id, session.environmentId);
      await expect(credentialValue(options.apiKey)).resolves.toBe('[["x-key","abc"]]');
    });

    it('should validate constants on the default branch with the manifest flag', async () => {
      const session = await adminSession('manifest-constant@tooljet.io');
      const branch = await seedBranch(session.organizationId, true);
      const gitDetails = jest
        .spyOn(nestApp.get(GitSyncConfigsUtilService, { strict: false }), 'getDetails')
        .mockResolvedValue({ isMultiBranchingEnabled: true } as Awaited<
          ReturnType<GitSyncConfigsUtilService['getDetails']>
        >);
      const option = { key: 'apiKey', value: '{{constants.apiKey}}', encrypted: false };

      const created = await createPluginSource(session, [option], branch.id);

      const plain = await session.send('post', `/api/data-sources?branch_id=${branch.id}`, {
        name: 'constant_update_source',
        kind: 'manifest-test-plugin',
        plugin_id: (await getDefaultDataSource().getRepository(Plugin).findOneByOrFail({})).id,
        environment_id: session.environmentId,
        options: [{ key: 'region', value: 'eu' }],
      });
      expect(plain.statusCode).toBe(201);
      const updated = await session.send(
        'put',
        `/api/data-sources/${plain.body.id}?environment_id=${session.environmentId}&branch_id=${branch.id}`,
        { options: [option] }
      );
      gitDetails.mockRestore();
      expect(created.statusCode).toBe(400);
      expect(updated.statusCode).toBe(400);
    });

    it('should apply the manifest flag on import and keep constants', async () => {
      const session = await adminSession('manifest-import@tooljet.io');
      const { body } = await createPluginSource(session, []);
      const manager = getDefaultDataSource().manager;
      const source = await manager.findOneByOrFail(DataSource, { id: body.id });
      const importOption = async (value: string) => {
        await manager.query(
          `DELETE FROM data_source_version_options WHERE data_source_version_id IN
             (SELECT id FROM data_source_versions WHERE data_source_id = $1)`,
          [source.id]
        );
        await nestApp
          .get(AppImportExportService, { strict: false })
          .createDatasourceOption(manager, { apiKey: { value, encrypted: false } }, session.environmentId, source);
        return (await storedOptions(source.id, session.environmentId)).apiKey;
      };

      const imported = await importOption('plugin-api-key');
      expect(imported).toEqual({ credential_id: expect.any(String), encrypted: true });
      await expect(credentialValue(imported)).resolves.toBe('');

      const constant = await importOption('{{constants.apiKey}}');
      expect(constant.encrypted).toBe(true);
      await expect(credentialValue(constant)).resolves.toBe('{{constants.apiKey}}');
    });

    it('should apply the manifest flag when a whole app is imported', async () => {
      const session = await adminSession('manifest-app-import@tooljet.io');
      const importer = await createUser(nestApp, {
        email: 'manifest-app-importer@tooljet.io',
        groups: ['all_users', 'admin'],
      });
      await ensureAppEnvironments(nestApp, importer.organization.id);
      const { body } = await createPluginSource(session, [{ key: 'region', value: 'eu' }]);
      const manager = getDefaultDataSource().manager;
      const source = await manager.findOneByOrFail(DataSource, { id: body.id });
      const owner = await manager.findOneByOrFail(User, { email: 'manifest-app-import@tooljet.io' });
      const exporter = Object.assign(owner, { organizationId: session.organizationId });
      const app = await createApplication(nestApp, { name: 'manifest app', user: exporter });
      const version = await createApplicationVersion(nestApp, app);
      await manager.save(
        manager.create(DataQuery, {
          name: 'q',
          options: {},
          dataSourceId: source.id,
          appVersionId: version.id,
        })
      );
      const service = nestApp.get(AppImportExportService, { strict: false });
      const { appV2 } = await service.export(exporter, app.id);
      expect(appV2.dataSourceOptions.length).toBeGreaterThan(0);
      for (const row of appV2.dataSourceOptions) {
        row.options = { apiKey: { value: 'plugin-api-key', encrypted: false } };
      }

      const importingUser = Object.assign(await manager.findOneByOrFail(User, { id: importer.user.id }), {
        organizationId: importer.organization.id,
      });
      await service.import(importingUser, appV2, 'imported manifest app');

      const imported = await manager.findOneByOrFail(DataSource, {
        organizationId: importer.organization.id,
        kind: 'manifest-test-plugin',
      });
      const rows: { options: Record<string, StoredOption> }[] = await manager.query(
        `SELECT dsvo.options FROM data_source_version_options dsvo
           JOIN data_source_versions dsv ON dsv.id = dsvo.data_source_version_id
          WHERE dsv.data_source_id = $1 AND dsvo.options::text <> '{}'`,
        [imported.id]
      );
      expect(rows.length).toBeGreaterThan(0);
      for (const { options } of rows) {
        expect(options.apiKey).toEqual({ credential_id: expect.any(String), encrypted: true });
      }
    });

    it('should normalize existing options once in the migration and leave the rest unchanged', async () => {
      const session = await adminSession('manifest-migration@tooljet.io');
      const { body } = await createPluginSource(session, []);
      const before = {
        apiKey: { value: 'plugin-api-key', encrypted: false },
        region: { value: 'eu', encrypted: false },
      };
      await getDefaultDataSource().query(
        `UPDATE data_source_version_options SET options = $1 WHERE data_source_version_id IN
           (SELECT id FROM data_source_versions WHERE data_source_id = $2)`,
        [JSON.stringify(before), body.id]
      );

      const runner = getDefaultDataSource().createQueryRunner();
      const migration = new NormalizePluginDataSourceOptions1797360691000();
      await migration.up(runner);
      const options = await storedOptions(body.id, session.environmentId);
      expect(options.apiKey).toEqual({ credential_id: expect.any(String), encrypted: true });
      expect(options.region).toEqual(before.region);
      await expect(credentialValue(options.apiKey)).resolves.toBe('plugin-api-key');

      await migration.up(runner);
      expect(await storedOptions(body.id, session.environmentId)).toEqual(options);
    });

    it('should store an option the plugin manifest marks as encrypted with the manifest flag on create', async () => {
      const { send, environmentId } = await adminSession('manifest-create@tooljet.io');
      const plugin = await seedPlugin({ 'tj:encrypted': ['apiKey'] });

      const response = await send('post', '/api/data-sources', {
        name: 'manifest_plugin_source',
        kind: 'manifest-test-plugin',
        plugin_id: plugin.id,
        environment_id: environmentId,
        options: [
          { key: 'apiKey', value: 'plugin-api-key', encrypted: false },
          { key: 'region', value: 'eu', encrypted: false },
        ],
      });
      expect(response.statusCode).toBe(201);

      const options = await storedOptions(response.body.id, environmentId);
      expect(options.apiKey).toEqual({ credential_id: expect.any(String), encrypted: true });
      expect(options.region).toEqual({ value: 'eu', encrypted: false });
      await expect(nestApp.get(CredentialsService).getValue(options.apiKey.credential_id)).resolves.toBe(
        'plugin-api-key'
      );
    });

    it('should store an option the plugin manifest marks as encrypted with the manifest flag on update', async () => {
      const { send, environmentId } = await adminSession('manifest-update@tooljet.io');
      const plugin = await seedPlugin({ 'tj:encrypted': ['apiKey'] });

      const created = await send('post', '/api/data-sources', {
        name: 'manifest_plugin_update_source',
        kind: 'manifest-test-plugin',
        plugin_id: plugin.id,
        environment_id: environmentId,
        options: [{ key: 'region', value: 'eu', encrypted: false }],
      });
      expect(created.statusCode).toBe(201);

      const updated = await send('put', `/api/data-sources/${created.body.id}?environment_id=${environmentId}`, {
        options: [{ key: 'apiKey', value: 'plugin-api-key', encrypted: false }],
      });
      expect(updated.statusCode).toBe(200);

      const options = await storedOptions(created.body.id, environmentId);
      expect(options.apiKey).toEqual({ credential_id: expect.any(String), encrypted: true });
      await expect(nestApp.get(CredentialsService).getValue(options.apiKey.credential_id)).resolves.toBe(
        'plugin-api-key'
      );
    });

    it('should keep the stored encrypted flag when an update omits it', async () => {
      const { send, environmentId } = await adminSession('stored-flag@tooljet.io');

      const created = await send('post', '/api/data-sources', {
        name: 'postgres_flag_source',
        kind: 'postgresql',
        environment_id: environmentId,
        options: [{ key: 'password', value: 'first-password', encrypted: true }],
      });
      expect(created.statusCode).toBe(201);

      const updated = await send('put', `/api/data-sources/${created.body.id}?environment_id=${environmentId}`, {
        options: [{ key: 'password', value: 'second-password', encrypted: false }],
      });
      expect(updated.statusCode).toBe(200);

      const options = await storedOptions(created.body.id, environmentId);
      expect(options.password).toEqual({ credential_id: expect.any(String), encrypted: true });
      await expect(nestApp.get(CredentialsService).getValue(options.password.credential_id)).resolves.toBe(
        'second-password'
      );
    });
  });

  describe('DELETE /api/data-sources/:id | Delete data source', () => {
    it('should allow admin to delete a data source', async () => {
      const adminUserData = await createUser(nestApp, {
        email: 'admin@tooljet.io',
        groups: ['all_users', 'admin'],
      });
      await ensureAppEnvironments(nestApp, adminUserData.organization.id);

      const loggedUser = await login(nestApp, adminUserData.user.email);

      // Create a data source via the API
      const createResponse = await request(nestApp.getHttpServer())
        .post('/api/data-sources')
        .set('tj-workspace-id', adminUserData.user.defaultOrganizationId)
        .set('Cookie', loggedUser.tokenCookie)
        .send({ name: 'delete_test_data_source', kind: 'restapi', options: [] });

      const dataSourceId = createResponse.body.id;

      const response = await request(nestApp.getHttpServer())
        .delete(`/api/data-sources/${dataSourceId}`)
        .set('tj-workspace-id', adminUserData.user.defaultOrganizationId)
        .set('Cookie', loggedUser.tokenCookie);

      expect(response.statusCode).toBe(200);
    });

    it('should not allow user from another org to delete', async () => {
      const adminUserData = await createUser(nestApp, {
        email: 'admin@tooljet.io',
        groups: ['all_users', 'admin'],
      });
      // Note: createAppWithDependencies below creates app which seeds environments
      const anotherOrgAdminUserData = await createUser(nestApp, {
        email: 'another@tooljet.io',
        groups: ['all_users', 'admin'],
      });

      const { dataSource } = await createAppWithDependencies(nestApp, adminUserData.user, {
        isQueryNeeded: false,
      });
      await updateEntity(DataSource, dataSource.id, {
        organizationId: adminUserData.organization.id,
      });

      const loggedAnotherUser = await login(nestApp, anotherOrgAdminUserData.user.email);

      const response = await request(nestApp.getHttpServer())
        .delete(`/api/data-sources/${dataSource.id}`)
        .set('tj-workspace-id', anotherOrgAdminUserData.user.defaultOrganizationId)
        .set('Cookie', loggedAnotherUser.tokenCookie);

      // Cross-org access is rejected with a clean 404 (data source not found for
      // this org) — previously an uncaught EntityNotFoundError crashed with a 500.
      expect(response.statusCode).toBe(404);
    });
  });

  describe('GET /api/data-sources/dependent-queries/:id | Dependent query count', () => {
    it('should return the dependent query count for a data source in the same workspace', async () => {
      const adminUserData = await createUser(nestApp, {
        email: 'admin@tooljet.io',
        groups: ['all_users', 'admin'],
      });
      const { dataSource } = await createAppWithDependencies(nestApp, adminUserData.user, {
        isQueryNeeded: true,
      });
      await updateEntity(DataSource, dataSource.id, {
        organizationId: adminUserData.organization.id,
      });

      const loggedUser = await login(nestApp, adminUserData.user.email);

      const response = await request(nestApp.getHttpServer())
        .get(`/api/data-sources/dependent-queries/${dataSource.id}`)
        .set('tj-workspace-id', adminUserData.user.defaultOrganizationId)
        .set('Cookie', loggedUser.tokenCookie);

      expect(response.statusCode).toBe(200);
      expect(response.body).toMatchObject({ datasources: 1, dependent_queries: expect.any(Number) });
    });

    it('should not reveal a data source from another workspace', async () => {
      const adminUserData = await createUser(nestApp, {
        email: 'admin@tooljet.io',
        groups: ['all_users', 'admin'],
      });
      const anotherOrgAdminUserData = await createUser(nestApp, {
        email: 'another@tooljet.io',
        groups: ['all_users', 'admin'],
      });
      const { dataSource } = await createAppWithDependencies(nestApp, adminUserData.user, {
        isQueryNeeded: true,
      });
      await updateEntity(DataSource, dataSource.id, {
        organizationId: adminUserData.organization.id,
      });

      const loggedAnotherUser = await login(nestApp, anotherOrgAdminUserData.user.email);

      // A data source id from another workspace must not be resolvable: the route
      // is guarded by ValidateDataSourceGuard, which 404s when the source does not
      // belong to the caller's workspace. Previously this returned 200 with the
      // existence flag and dependent-query count, leaking cross-tenant metadata.
      const response = await request(nestApp.getHttpServer())
        .get(`/api/data-sources/dependent-queries/${dataSource.id}`)
        .set('tj-workspace-id', anotherOrgAdminUserData.user.defaultOrganizationId)
        .set('Cookie', loggedAnotherUser.tokenCookie);

      expect(response.statusCode).toBe(404);
      expect(response.body).not.toHaveProperty('dependent_queries');
    });
  });

  describe('POST /api/data-sources/:id/authorize_oauth2 | OAuth2 authorization', () => {
    it('should not be able to authorize OAuth code for a REST API source if user of another organization', async () => {
      const adminUserData = await createUser(nestApp, {
        email: 'admin@tooljet.io',
        groups: ['all_users', 'admin'],
      });
      const anotherOrgAdminUserData = await createUser(nestApp, {
        email: 'another@tooljet.io',
        groups: ['all_users', 'admin'],
      });
      const { dataSource } = await createAppWithDependencies(nestApp, adminUserData.user, {
        isQueryNeeded: false,
      });

      // Set organizationId on data source so ValidateDataSourceGuard can find it
      await updateEntity(DataSource, dataSource.id, {
        organizationId: adminUserData.organization.id,
      });

      const loggedUser = await login(nestApp, anotherOrgAdminUserData.user.email);

      // Should not update if user of another org
      const response = await request(nestApp.getHttpServer())
        .post(`/api/data-sources/${dataSource.id}/authorize_oauth2`)
        .set('tj-workspace-id', anotherOrgAdminUserData.user.defaultOrganizationId)
        .set('Cookie', loggedUser.tokenCookie)
        .send({
          code: 'oauth-auth-code',
        });

      // Cross-org access is rejected with a clean 404 (data source not found for
      // this org) — previously an uncaught EntityNotFoundError crashed with a 500.
      expect(response.statusCode).toBe(404);
    });
  });

  describe('POST /api/data-sources/fetch-oauth2-base-url | OAuth2 URL with workspace constants', () => {
    const MARKER = 'synthetic-victim-marker-7f3a';

    const seedVictimConstant = async () => {
      const victim = await createUser(nestApp, { email: 'victim@tooljet.io', groups: ['all_users', 'admin'] });
      const attacker = await createUser(nestApp, { email: 'attacker@tooljet.io', groups: ['all_users', 'admin'] });
      const victimEnvs = await ensureAppEnvironments(nestApp, victim.organization.id);
      const victimSession = await login(nestApp, victim.user.email);

      await request(nestApp.getHttpServer())
        .post('/api/organization-constants/')
        .set('tj-workspace-id', victim.organization.id)
        .set('Cookie', victimSession.tokenCookie)
        .send({ constant_name: 'OAUTH_MARKER', value: MARKER, type: 'Global', environments: [victimEnvs[0].id] })
        .expect(201);

      return { victim, attacker, victimSession, victimEnvironmentId: victimEnvs[0].id };
    };

    const fetchOauthUrl = (workspaceId: string, cookie: string[], body: Record<string, unknown>) =>
      request(nestApp.getHttpServer())
        .post('/api/data-sources/fetch-oauth2-base-url')
        .set('tj-workspace-id', workspaceId)
        .set('Cookie', cookie)
        .send({
          provider: 'restapi',
          source_options: {
            auth_url: 'https://idp.example/auth',
            client_id: '{{constants.OAUTH_MARKER}}',
            scopes: 'read',
          },
          ...body,
        });

    it('should resolve constants of the caller own workspace', async () => {
      const { victim, victimSession, victimEnvironmentId } = await seedVictimConstant();

      const response = await fetchOauthUrl(victim.organization.id, victimSession.tokenCookie, {
        organization_id: victim.organization.id,
        environment_id: victimEnvironmentId,
      });

      expect(response.statusCode).toBe(201);
      expect(response.body).toMatchObject({ url: expect.stringContaining(MARKER) });
    });

    it('should reject with 403 when organization_id names another workspace', async () => {
      const { victim, attacker, victimEnvironmentId } = await seedVictimConstant();
      const attackerSession = await login(nestApp, attacker.user.email);

      const response = await fetchOauthUrl(attacker.organization.id, attackerSession.tokenCookie, {
        organization_id: victim.organization.id,
        environment_id: victimEnvironmentId,
      });

      expect(response.statusCode).toBe(403);
      expect(JSON.stringify(response.body)).not.toContain(MARKER);
    });

    it('should reject with 404 when environment_id belongs to another workspace', async () => {
      const { attacker, victimEnvironmentId } = await seedVictimConstant();
      const attackerSession = await login(nestApp, attacker.user.email);

      const withOwnOrg = await fetchOauthUrl(attacker.organization.id, attackerSession.tokenCookie, {
        organization_id: attacker.organization.id,
        environment_id: victimEnvironmentId,
      });
      const withoutOrg = await fetchOauthUrl(attacker.organization.id, attackerSession.tokenCookie, {
        environment_id: victimEnvironmentId,
      });

      expect(withOwnOrg.statusCode).toBe(404);
      expect(withoutOrg.statusCode).toBe(404);
      expect(JSON.stringify([withOwnOrg.body, withoutOrg.body])).not.toContain(MARKER);
    });
  });

  describe('GET /api/data-sources/:org/environments/:env/versions/:v | App builder data source list', () => {
    it('should not list the library data source', async () => {
      const adminUserData = await createUser(nestApp, {
        email: 'admin@tooljet.io',
        groups: ['all_users', 'admin'],
      });
      const application = await createApplication(nestApp, { name: 'App', user: adminUserData.user });
      const version = await createApplicationVersion(nestApp, application);
      // Workspaces get the row with options in every environment (migration, workspace setup).
      await createDataSource(nestApp, {
        name: 'librarydefault',
        kind: 'library',
        type: 'static',
        application,
        environmentId: version.currentEnvironmentId,
      });
      const loggedUser = await login(nestApp, adminUserData.user.email);

      const response = await request(nestApp.getHttpServer())
        .get(
          `/api/data-sources/${adminUserData.organization.id}/environments/${version.currentEnvironmentId}/versions/${version.id}`
        )
        .set('tj-workspace-id', adminUserData.user.defaultOrganizationId)
        .set('Cookie', loggedUser.tokenCookie);

      expect(response.statusCode).toBe(200);
      expect(response.body.data_sources.some((source: { kind: string }) => source.kind === 'library')).toBe(false);
    });
  });
});
