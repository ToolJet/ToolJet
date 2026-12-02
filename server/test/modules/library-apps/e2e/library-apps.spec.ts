import * as request from 'supertest';
import { INestApplication } from '@nestjs/common';
import { createUser, initTestApp, closeTestApp, login, saveEntity, resolveOrSeedDefaultBranch } from 'test-helper';
import { DataSource } from 'src/entities/data_source.entity';

/** Create the built-in static data sources that templates expect to exist. */
async function createDefaultDataSources(organizationId: string) {
  const kinds = ['restapi', 'runjs', 'runpy', 'tooljetdb', 'workflows'];
  for (const kind of kinds) {
    await saveEntity(DataSource, {
      name: `${kind}default`,
      kind,
      scope: 'global',
      organizationId,
      type: 'static',
      createdAt: new Date(),
      updatedAt: new Date(),
    } as any);
  }
}

/** @group platform */
describe('LibraryAppsController', () => {
  let app: INestApplication;

  beforeAll(async () => {
    ({ app } = await initTestApp());
  });

  afterEach(() => {
    jest.resetAllMocks();
  });

  afterAll(async () => {
    await closeTestApp(app);
  }, 60_000);

  describe('POST /api/library_apps | Create from template', () => {
    // QUARANTINE(library-apps): failing since main CI rehab — see #17262.
    // Every template in the library creates ToolJet DB tables (personal-task-list is the smallest, with one), and the
    // test setup never creates the workspace's `workspace_<orgId>` schema, so the import fails with
    // `schema "workspace_<orgId>" does not exist`. That aborts the suite transaction, and every later test in this
    // file then fails with QueryRunnerAlreadyReleasedError. To re-enable, create the schema before the import, as
    // ee/test/modules/tooljet-db/e2e/tooljetdb-limits.spec.ts does.
    it.skip('should be able to create app if user has app create permission or has instance user type', async () => {
      const adminUserData = await createUser(app, {
        email: 'admin@tooljet.io',
        groups: ['end-user', 'admin'],
      });

      const superAdminUserData = await createUser(app, {
        email: 'superadmin@tooljet.io',
        groups: ['end-user', 'admin'],
        userType: 'instance',
      });

      const organization = adminUserData.organization;
      const nonAdminUserData = await createUser(app, {
        email: 'developer@tooljet.io',
        groups: ['end-user'],
        organization,
      });

      let loggedUser = await login(app);
      adminUserData['tokenCookie'] = loggedUser.tokenCookie;

      loggedUser = await login(app, 'developer@tooljet.io');
      nonAdminUserData['tokenCookie'] = loggedUser.tokenCookie;

      loggedUser = await login(app, superAdminUserData.user.email, 'password', adminUserData.organization.id);
      superAdminUserData['tokenCookie'] = loggedUser.tokenCookie;

      // Templates expect built-in static data sources to exist in the organization
      await createDefaultDataSources(adminUserData.organization.id);

      // Use personal-task-list: the smallest template (one ToolJet DB table, no foreign keys, no jsonb)
      let response = await request(app.getHttpServer())
        .post('/api/library_apps')
        .send({ identifier: 'personal-task-list', appName: 'Personal Task List App', dependentPlugins: [] })
        .set('tj-workspace-id', nonAdminUserData.user.defaultOrganizationId)
        .set('Cookie', nonAdminUserData['tokenCookie']);

      expect(response.statusCode).toBe(403);

      response = await request(app.getHttpServer())
        .post('/api/library_apps')
        .send({ identifier: 'personal-task-list', appName: 'Personal Task List App', dependentPlugins: [] })
        .set('tj-workspace-id', adminUserData.user.defaultOrganizationId)
        .set('Cookie', adminUserData['tokenCookie']);

      expect(response.statusCode).toBe(201);
      expect(response.body.app[0].name).toContain('Personal Task List App');
    });

    it('should return error if template identifier is not found', async () => {
      const adminUserData = await createUser(app, {
        email: 'admin@tooljet.io',
        groups: ['end-user', 'admin'],
      });

      const loggedUser = await login(app);
      adminUserData['tokenCookie'] = loggedUser.tokenCookie;

      const response = await request(app.getHttpServer())
        .post('/api/library_apps')
        .send({ identifier: 'non-existent-template', appName: 'Non existent template' })
        .set('tj-workspace-id', adminUserData.user.defaultOrganizationId)
        .set('Cookie', adminUserData['tokenCookie']);

      expect(response.body).toMatchObject({
        message: 'App definition not found',
        path: '/api/library_apps',
        statusCode: 400,
      });
      expect(response.body.timestamp).toBeDefined();
    });

    it('should reject a body branchId from another workspace (400)', async () => {
      const attacker = await createUser(app, { email: 'attacker-tpl@tooljet.io', groups: ['end-user', 'admin'] });
      const victim = await createUser(app, { email: 'victim-tpl@tooljet.io', groups: ['end-user', 'admin'] });
      const victimBranch = await resolveOrSeedDefaultBranch(victim.organization.id);
      const { tokenCookie } = await login(app, 'attacker-tpl@tooljet.io');

      const response = await request(app.getHttpServer())
        .post('/api/library_apps')
        .send({
          identifier: 'personal-task-list',
          appName: 'tplsquat',
          dependentPlugins: [],
          branchId: victimBranch.id,
        })
        .set('tj-workspace-id', attacker.user.defaultOrganizationId)
        .set('Cookie', tokenCookie);

      expect(response.body).toMatchObject({ statusCode: 400, message: 'Branch not found in this workspace' });
    });
  });

  describe('GET /api/library_apps | List templates', () => {
    it('should be get app manifests', async () => {
      const adminUserData = await createUser(app, {
        email: 'admin@tooljet.io',
        groups: ['end-user', 'admin'],
      });

      const superAdminUserData = await createUser(app, {
        email: 'superadmin@tooljet.io',
        groups: ['end-user', 'admin'],
        userType: 'instance',
      });

      let loggedUser = await login(app);
      adminUserData['tokenCookie'] = loggedUser.tokenCookie;

      loggedUser = await login(app, superAdminUserData.user.email, 'password', adminUserData.organization.id);
      superAdminUserData['tokenCookie'] = loggedUser.tokenCookie;

      let response = await request(app.getHttpServer())
        .get('/api/library_apps')
        .set('tj-workspace-id', adminUserData.user.defaultOrganizationId)
        .set('Cookie', adminUserData['tokenCookie']);

      expect(response.statusCode).toBe(200);

      let templateAppIds = response.body['template_app_manifests'].map((manifest) => manifest.id);

      expect(new Set(templateAppIds)).toContain('major-incident-management');
      expect(new Set(templateAppIds)).toContain('status-page');

      response = await request(app.getHttpServer())
        .get('/api/library_apps')
        .set('tj-workspace-id', adminUserData.user.defaultOrganizationId)
        .set('Cookie', superAdminUserData['tokenCookie']);

      expect(response.statusCode).toBe(200);

      templateAppIds = response.body['template_app_manifests'].map((manifest) => manifest.id);

      expect(new Set(templateAppIds)).toContain('major-incident-management');
      expect(new Set(templateAppIds)).toContain('status-page');
    });
  });
});
