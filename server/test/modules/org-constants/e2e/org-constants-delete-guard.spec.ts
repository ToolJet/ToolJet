import { INestApplication } from '@nestjs/common';
import * as request from 'supertest';
import { v4 as uuidv4 } from 'uuid';
import { AppVersion } from '@entities/app_version.entity';
import { OrganizationConstant } from '@entities/organization_constants.entity';
import { OrgEnvironmentConstantValue } from '@entities/org_environment_constant_values.entity';
import { WorkspaceBranch } from '@entities/workspace_branch.entity';
import {
  closeTestApp,
  createAdmin,
  createDataSourceOption,
  createUser,
  ensureAppEnvironments,
  findEntity,
  getDefaultDataSource,
  initTestApp,
  login,
  resolveOrSeedDefaultBranch,
  saveEntity,
  seedDashboardApp,
  seedDashboardDataSource,
  uniqueEmail,
  updateEntity,
} from 'test-helper';

const HEADERS = (cookie: string[], workspaceId: string) => ({ Cookie: cookie, 'tj-workspace-id': workspaceId });

type Route = 'v1' | 'bulk';

/** @group platform */
describe('Constants delete guard', () => {
  let nestApp: INestApplication;

  beforeAll(async () => {
    ({ app: nestApp } = await initTestApp());
  });

  afterAll(async () => {
    await closeTestApp(nestApp);
  }, 60_000);

  async function setup(prefix: string) {
    const admin = await createAdmin(nestApp, uniqueEmail(prefix));
    const organizationId = admin.workspace.id;
    const defaultBranch = await resolveOrSeedDefaultBranch(organizationId);
    const environments = await ensureAppEnvironments(nestApp, organizationId);
    const environmentIds = environments.map((e) => e.id);
    const development = environments.find((e) => e.name === 'development');
    const headers = HEADERS(admin.cookie, organizationId);

    const constant = async (name: string, type: 'Global' | 'Secret' = 'Global', envIds: string[] = environmentIds) =>
      (
        await request(nestApp.getHttpServer())
          .post('/api/organization-constants/')
          .set(headers)
          .send({ constant_name: name, value: 'v', type, environments: envIds })
          .expect(201)
      ).body.constant.id as string;

    const useInApp = async (
      name: string,
      ref: string,
      opts: { branchId?: string; type?: string; stub?: boolean } = {}
    ) => {
      const { version } = await seedDashboardApp(nestApp, { user: admin.user, name, ...opts });
      if (opts.stub) await updateEntity(AppVersion, version.id, { isStub: true });
      await getDefaultDataSource().query(
        `INSERT INTO components (name, type, page_id, properties)
         VALUES ('c', 'Text', (SELECT id FROM pages WHERE app_version_id = $1 LIMIT 1), $2::json)`,
        [version.id, JSON.stringify({ text: { value: ref } })]
      );
    };

    const featureBranch = (name: string) =>
      saveEntity(WorkspaceBranch, { organizationId, name, isDefault: false } as WorkspaceBranch);

    const remove = (route: Route, id: string, cookie = admin.cookie, workspaceId = organizationId) =>
      route === 'v1'
        ? request(nestApp.getHttpServer()).delete(`/api/organization-constants/${id}`).set(HEADERS(cookie, workspaceId))
        : request(nestApp.getHttpServer())
            .post('/api/v2/organization-constants/bulk-delete')
            .set(HEADERS(cookie, workspaceId))
            .send({ ids: [id] });

    const bulk = (ids: string[]) =>
      request(nestApp.getHttpServer()).post('/api/v2/organization-constants/bulk-delete').set(headers).send({ ids });

    const dependents = (id: string, query: Record<string, unknown> = { scope: 'all' }) =>
      request(nestApp.getHttpServer())
        .get(`/api/v2/organization-constants/${id}/dependents`)
        .query(query)
        .set(headers)
        .expect(200);

    return {
      admin,
      organizationId,
      defaultBranch,
      development,
      environmentIds,
      constant,
      useInApp,
      featureBranch,
      remove,
      bulk,
      dependents,
    };
  }

  const exists = async (id: string) => !!(await findEntity(OrganizationConstant, { id }));
  const valueCount = (id: string) =>
    getDefaultDataSource().getRepository(OrgEnvironmentConstantValue).countBy({ organizationConstantId: id });
  const isRefused = (route: Route, res: request.Response) => res.statusCode === 400;

  describe.each<Route>(['v1', 'bulk'])('through the %s route', (route) => {
    it('should delete a constant nothing references', async () => {
      const { constant, remove } = await setup(`cdg-unused-${route}`);
      const id = await constant('UNUSED');

      const res = await remove(route, id);

      expect(res.statusCode).toBe(200);
      expect(await exists(id)).toBe(false);
    });

    it('should refuse a constant an app on the default branch references and name the app', async () => {
      const { constant, useInApp, remove } = await setup(`cdg-used-${route}`);
      const id = await constant('API');
      await useInApp('Orders app', '{{constants.API}}');

      const res = await remove(route, id);

      expect(isRefused(route, res)).toBe(true);
      expect(res.body.message).toContain('Orders app');
      expect(await exists(id)).toBe(true);
      expect(await valueCount(id)).toBeGreaterThan(0);
    });

    it.each(['{{ constants . API }}', '{{ constants?.API }}', '{{ [{a:{b:1}}, {c: constants.API}] }}'])(
      'should refuse a constant an app reads as %s',
      async (ref) => {
        const { constant, useInApp, remove } = await setup(`cdg-spaced-${route}`);
        const id = await constant('API');
        await useInApp('Spaced reader', ref);

        const res = await remove(route, id);

        expect(res.statusCode).toBe(400);
        expect(res.body.message).toContain('Spaced reader');
        expect(await exists(id)).toBe(true);
      }
    );

    it('should refuse a constant only an app on a non-default branch references', async () => {
      const { constant, useInApp, featureBranch, remove } = await setup(`cdg-branch-${route}`);
      const id = await constant('API');
      const feature = await featureBranch('feature-guard');
      await useInApp('Feature app', '{{constants.API}}', { branchId: feature.id });

      const res = await remove(route, id);

      expect(res.statusCode).toBe(400);
      expect(res.body.message).toContain('Feature app');
      expect(await exists(id)).toBe(true);
    });

    it('should delete a constant only a git-sync stub references, which the dependents lookup reports as unhydrated', async () => {
      const { constant, useInApp, dependents, remove } = await setup(`cdg-stub-${route}`);
      const id = await constant('API');
      await useInApp('Not pulled yet', '{{constants.API}}', { stub: true });
      const found = (await dependents(id)).body;
      expect(found.summary).toMatchObject({ total: 0, unhydrated: 1 });

      const res = await remove(route, id);

      expect(res.statusCode).toBe(200);
      expect(await exists(id)).toBe(false);
    });

    it('should ignore a reference in another workspace to a constant of the same name', async () => {
      const { constant, remove } = await setup(`cdg-foreign-${route}`);
      const id = await constant('API');
      const other = await setup(`cdg-foreign-other-${route}`);
      await other.constant('API');
      await other.useInApp('Foreign app', '{{constants.API}}');

      const res = await remove(route, id);

      expect(res.statusCode).toBe(200);
      expect(await exists(id)).toBe(false);
    });

    it('should block a Global without blocking the Secret of the same name', async () => {
      const { constant, useInApp, remove } = await setup(`cdg-type-${route}`);
      const global = await constant('TOKEN', 'Global');
      const secret = await constant('TOKEN', 'Secret');
      await useInApp('Uses the global', '{{constants.TOKEN}}');

      const blocked = await remove(route, global);
      const allowed = await remove(route, secret);

      expect(blocked.statusCode).toBe(400);
      expect(allowed.statusCode).toBe(200);
      expect(await exists(global)).toBe(true);
      expect(await exists(secret)).toBe(false);
    });

    it('should refuse a constant a module, a workflow or a data source references and name each', async () => {
      const { admin, organizationId, development, constant, useInApp, remove } = await setup(`cdg-kinds-${route}`);
      const inModule = await constant('IN_MODULE');
      const inWorkflow = await constant('IN_WORKFLOW');
      const inSource = await constant('IN_SOURCE');
      await useInApp('A module', '{{constants.IN_MODULE}}', { type: 'module' });
      await useInApp('A workflow', '{{constants.IN_WORKFLOW}}', { type: 'workflow' });
      const { dataSource } = await seedDashboardDataSource(nestApp, {
        organizationId,
        name: 'Orders DB',
        createdBy: admin.user.id,
      });
      await createDataSourceOption(nestApp, {
        dataSource,
        environmentId: development.id,
        options: { host: { value: '{{constants.IN_SOURCE}}', encrypted: false } },
      });

      const results = await Promise.all([remove(route, inModule), remove(route, inWorkflow), remove(route, inSource)]);

      expect(results.map((r) => r.statusCode)).toEqual([400, 400, 400]);
      expect(results[0].body.message).toContain('A module');
      expect(results[1].body.message).toContain('A workflow');
      expect(results[2].body.message).toContain('Orders DB');
    });

    it('should refuse a constant renamed to a name create refuses while a data source option references it', async () => {
      const { admin, organizationId, development, environmentIds, constant, remove } = await setup(
        `cdg-renamed-${route}`
      );
      const id = await constant('API');
      await request(nestApp.getHttpServer())
        .patch(`/api/organization-constants/${id}`)
        .set(HEADERS(admin.cookie, organizationId))
        .send({ constant_name: 'API-HOST', value: 'v', environment_id: environmentIds[0] })
        .expect(200);
      const { dataSource } = await seedDashboardDataSource(nestApp, {
        organizationId,
        name: 'Renamed DB',
        createdBy: admin.user.id,
      });
      await createDataSourceOption(nestApp, {
        dataSource,
        environmentId: development.id,
        options: { host: { value: '{{constants.API-HOST}}', encrypted: false } },
      });

      const res = await remove(route, id);

      expect(res.statusCode).toBe(400);
      expect(res.body.message).toContain('Renamed DB');
      expect(await exists(id)).toBe(true);
    });

    it('should refuse a user without constant permission before any scan', async () => {
      const { admin, organizationId, constant, useInApp, remove } = await setup(`cdg-perm-${route}`);
      const id = await constant('API');
      await useInApp('Orders app', '{{constants.API}}');
      const viewer = await createUser(nestApp, {
        email: uniqueEmail(`cdg-viewer-${route}`),
        groups: ['viewer', 'all_users'],
        organization: admin.workspace,
      });
      const { tokenCookie } = await login(nestApp, viewer.user.email, 'password');

      const res = await remove(route, id, tokenCookie, organizationId);

      expect(res.statusCode).toBe(403);
      expect(await exists(id)).toBe(true);
    });
  });

  describe('DELETE /api/organization-constants/:id | message', () => {
    it('should list five dependents and count the rest', async () => {
      const { constant, useInApp, remove } = await setup('cdg-many');
      const id = await constant('API');
      for (let i = 1; i <= 7; i++) await useInApp(`App ${i}`, '{{constants.API}}');

      const res = await remove('v1', id);

      expect(res.statusCode).toBe(400);
      const [head, label, ...lines] = (res.body.message as string).split('\n');
      expect(head).toBe('Cannot delete this constant.');
      expect(label).toBe('Used by:');
      expect(lines).toHaveLength(6);
      expect(lines[5]).toBe('and 2 more');
      expect(new Set(lines.slice(0, 5)).size).toBe(5);
    });
  });

  describe('POST /api/v2/organization-constants/bulk-delete | all or nothing', () => {
    it('should refuse the whole batch with the blocked ids and delete nothing', async () => {
      const { constant, useInApp, bulk } = await setup('cdg-bulk-mixed');
      const used = await constant('USED');
      const free = await constant('FREE');
      await useInApp('Orders app', '{{constants.USED}}');

      const res = await bulk([free, used]);

      expect(res.statusCode).toBe(400);
      expect(res.body.blocked_ids).toEqual([used]);
      expect(res.body.message).toBe('Cannot delete these constants.\nUSED: Orders app');
      expect(await exists(used)).toBe(true);
      expect(await exists(free)).toBe(true);
    });

    it('should refuse a batch that mixes a used id with an id that does not exist', async () => {
      const { constant, useInApp, bulk } = await setup('cdg-bulk-missing');
      const used = await constant('USED');
      await useInApp('Orders app', '{{constants.USED}}');

      const res = await bulk([uuidv4(), used]);

      expect(res.statusCode).toBe(400);
      expect(res.body.blocked_ids).toEqual([used]);
      expect(await exists(used)).toBe(true);
    });

    it('should list every blocked id but name at most five constants', async () => {
      const { constant, useInApp, bulk } = await setup('cdg-bulk-many');
      const ids: string[] = [];
      for (let i = 1; i <= 7; i++) {
        ids.push(await constant(`C${i}`));
        await useInApp(`App ${i}`, `{{constants.C${i}}}`);
      }

      const res = await bulk(ids);

      expect(res.statusCode).toBe(400);
      expect([...res.body.blocked_ids].sort()).toEqual([...ids].sort());
      const lines = (res.body.message as string).split('\n');
      expect(lines).toHaveLength(1 + 5 + 1);
      expect(lines[6]).toBe('and 2 more');
    });

    it('should delete unused ids and skip env, unknown and malformed ids as before', async () => {
      const { constant, bulk } = await setup('cdg-bulk-ok');
      const a = await constant('A');
      const b = await constant('B');
      const envId = 'env:Global:FROM_ENV';
      const unknown = uuidv4();

      const res = await bulk([a, b, envId, unknown, 'not-a-uuid']);

      expect(res.statusCode).toBe(200);
      expect(res.body).toEqual({ deleted_ids: [a, b], skipped_ids: [envId, unknown, 'not-a-uuid'] });
    });
  });

  describe('parity with the dependents lookup at scope=all', () => {
    it('should refuse exactly the constants whose dependents total is above zero', async () => {
      const { admin, organizationId, development, constant, useInApp, featureBranch, dependents, bulk } =
        await setup('cdg-parity');
      const feature = await featureBranch('feature-parity');
      const cases: Record<string, string> = {};
      for (const name of ['ON_DEFAULT', 'ON_FEATURE', 'IN_WORKFLOW', 'IN_SOURCE', 'ONLY_STUB', 'PREFIX', 'NEVER']) {
        cases[name] = await constant(name);
      }
      await constant('PREFIX_LONGER');
      await useInApp('Default app', '{{constants.ON_DEFAULT}}');
      await useInApp('Feature app', '{{ constants.ON_FEATURE }}', { branchId: feature.id });
      await useInApp('Workflow', '{{constants.IN_WORKFLOW}}', { type: 'workflow' });
      await useInApp('Stub', '{{constants.ONLY_STUB}}', { stub: true });
      await useInApp('Longer name', '{{constants.PREFIX_LONGER}}');
      const { dataSource } = await seedDashboardDataSource(nestApp, {
        organizationId,
        name: 'Orders DB',
        createdBy: admin.user.id,
      });
      await createDataSourceOption(nestApp, {
        dataSource,
        environmentId: development.id,
        options: { host: { value: '{{constants.IN_SOURCE}}', encrypted: false } },
      });

      const expected: Record<string, boolean> = {};
      for (const [name, id] of Object.entries(cases)) {
        expected[name] = (await dependents(id)).body.summary.total > 0;
      }
      const res = await bulk(Object.values(cases));

      expect(expected).toMatchObject({
        ON_DEFAULT: true,
        ON_FEATURE: true,
        IN_WORKFLOW: true,
        IN_SOURCE: true,
        ONLY_STUB: false,
        PREFIX: false,
        NEVER: false,
      });
      const blockedNames = Object.keys(cases).filter((name) => res.body.blocked_ids?.includes(cases[name]));
      expect(blockedNames.sort()).toEqual(
        Object.keys(expected)
          .filter((name) => expected[name])
          .sort()
      );
    });
  });
});
