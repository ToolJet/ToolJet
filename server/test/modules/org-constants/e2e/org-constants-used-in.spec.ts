import { INestApplication } from '@nestjs/common';
import * as request from 'supertest';
import { WorkspaceBranch } from '@entities/workspace_branch.entity';
import {
  closeTestApp,
  createAdmin,
  createDataSourceOption,
  ensureAppEnvironments,
  getDefaultDataSource,
  initTestApp,
  resolveOrSeedDefaultBranch,
  saveEntity,
  seedDashboardApp,
  seedDashboardDataSource,
  uniqueEmail,
} from 'test-helper';

const HEADERS = (cookie: string[], workspaceId: string) => ({ Cookie: cookie, 'tj-workspace-id': workspaceId });

type Row = { id: string; name: string; used_in_count: number | null };

/** @group platform */
describe('OrgConstantsControllerV2 | Used in', () => {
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
    await resolveOrSeedDefaultBranch(organizationId);
    const environments = await ensureAppEnvironments(nestApp, organizationId);
    const environmentIds = environments.map((e) => e.id);
    const development = environments.find((e) => e.name === 'development');

    const constant = async (name: string, type: 'Global' | 'Secret' = 'Global') =>
      (
        await request(nestApp.getHttpServer())
          .post('/api/organization-constants/')
          .set(HEADERS(admin.cookie, organizationId))
          .send({ constant_name: name, value: 'v', type, environments: environmentIds })
          .expect(201)
      ).body.constant.id as string;

    const list = (query: Record<string, unknown> = {}, workspaceId = organizationId, cookie = admin.cookie) =>
      request(nestApp.getHttpServer())
        .get('/api/v2/organization-constants')
        .query({ environment_id: development.id, type: 'Global', ...query })
        .set(HEADERS(cookie, workspaceId));

    const dependentsTotal = async (id: string, query: Record<string, unknown> = {}) =>
      (
        await request(nestApp.getHttpServer())
          .get(`/api/v2/organization-constants/${id}/dependents`)
          .query(query)
          .set(HEADERS(admin.cookie, organizationId))
          .expect(200)
      ).body.summary.total as number;

    const useInApp = async (name: string, ref: string, opts: { branchId?: string; type?: string } = {}) => {
      const { version } = await seedDashboardApp(nestApp, { user: admin.user, name, ...opts });
      await getDefaultDataSource().query(
        `INSERT INTO components (name, type, page_id, properties)
         VALUES ('c', 'Text', (SELECT id FROM pages WHERE app_version_id = $1 LIMIT 1), $2::json)`,
        [version.id, JSON.stringify({ text: { value: ref } })]
      );
    };

    return { admin, organizationId, development, constant, list, dependentsTotal, useInApp };
  }

  const names = (res: request.Response) => (res.body.items as Row[]).map((r) => r.name);
  const countsByName = (res: request.Response) =>
    Object.fromEntries((res.body.items as Row[]).map((r) => [r.name, r.used_in_count]));

  describe('GET /api/v2/organization-constants | used_in_count', () => {
    it('should return the dependents total on each row, zero for an unused constant', async () => {
      const { constant, list, useInApp } = await setup('cused-count');
      await constant('USED_TWICE');
      await constant('USED_ONCE');
      await constant('UNUSED');
      await useInApp('App one', '{{constants.USED_TWICE}} {{constants.USED_ONCE}}');
      await useInApp('App two', '{{ constants.USED_TWICE }}');

      const res = await list();

      expect(res.statusCode).toBe(200);
      expect(countsByName(res)).toEqual({ USED_TWICE: 2, USED_ONCE: 1, UNUSED: 0 });
    });

    it('should equal the dependents summary total for every constant, across apps, workflows and data sources', async () => {
      const { admin, organizationId, development, constant, list, dependentsTotal, useInApp } =
        await setup('cused-parity');
      await constant('API');
      await constant('API_URL');
      await constant('TOKEN', 'Global');
      await constant('TOKEN', 'Secret');
      await useInApp('Uses API', '{{constants.API}}');
      await useInApp('Uses API_URL', '{{constants.API_URL}}');
      await useInApp('Workflow', '{{constants.API}}', { type: 'workflow' });
      await useInApp('Module', '{{secrets.TOKEN}}', { type: 'module' });
      const { dataSource } = await seedDashboardDataSource(nestApp, {
        organizationId,
        name: 'Orders DB',
        createdBy: admin.user.id,
      });
      await createDataSourceOption(nestApp, {
        dataSource,
        environmentId: development.id,
        options: { host: { value: '{{constants.API}}', encrypted: false } },
      });

      const globals = await list({ type: 'Global' });
      const secrets = await list({ type: 'Secret' });

      for (const res of [globals, secrets]) {
        for (const row of res.body.items as Row[]) {
          expect({ name: row.name, count: row.used_in_count }).toEqual({
            name: row.name,
            count: await dependentsTotal(row.id),
          });
        }
      }
      expect(countsByName(globals)).toEqual({ API: 3, API_URL: 1, TOKEN: 0 });
      expect(countsByName(secrets)).toEqual({ TOKEN: 1 });
    });

    it('should not count uses in another workspace', async () => {
      const { constant, list, useInApp } = await setup('cused-scope');
      await constant('API');
      const other = await setup('cused-scope-other');
      await other.constant('API');
      await other.useInApp('Foreign app', '{{constants.API}}');
      await useInApp('Own app', '{{constants.API}}');

      const res = await list();

      expect(countsByName(res)).toEqual({ API: 1 });
    });

    it('should count every branch by default and follow an explicit branch_id', async () => {
      const { organizationId, constant, list, useInApp, dependentsTotal } = await setup('cused-branch');
      const apiId = await constant('API');
      const defaultBranch = await resolveOrSeedDefaultBranch(organizationId);
      const feature = await saveEntity(WorkspaceBranch, {
        organizationId,
        name: 'feature-used-in',
        isDefault: false,
      } as WorkspaceBranch);
      await useInApp('Feature app', '{{constants.API}}', { branchId: feature.id });

      const byDefault = await list();
      const onDefaultBranch = await list({ branch_id: defaultBranch.id });
      const onFeature = await list({ branch_id: feature.id });

      expect(countsByName(byDefault)).toEqual({ API: 1 });
      expect(countsByName(byDefault)).toEqual({ API: await dependentsTotal(apiId, { scope: 'all' }) });
      expect(countsByName(onDefaultBranch)).toEqual({ API: 0 });
      expect(countsByName(onFeature)).toEqual({ API: 1 });
      expect((await list({ used_in: 'used' })).body.items).toHaveLength(1);
      expect((await list({ used_in: 'unused' })).body.items).toHaveLength(0);
    });

    it('should answer 400 for a branch of another workspace', async () => {
      const { list } = await setup('cused-foreign-branch');
      const other = await setup('cused-foreign-branch-other');
      const branch = await resolveOrSeedDefaultBranch(other.organizationId);

      const res = await list({ branch_id: branch.id });

      expect(res.statusCode).toBe(400);
    });
  });

  describe('GET /api/v2/organization-constants | used_in filter', () => {
    async function seeded(prefix: string) {
      const ctx = await setup(prefix);
      await ctx.constant('ALPHA');
      await ctx.constant('BRAVO');
      await ctx.constant('CHARLIE');
      await ctx.useInApp('One', '{{constants.BRAVO}}');
      await ctx.useInApp('Two', '{{constants.BRAVO}} {{constants.CHARLIE}}');
      await ctx.useInApp('Three', '{{constants.BRAVO}}');
      return ctx;
    }

    it('should return only constants with at least one dependent for used_in=used', async () => {
      const { list } = await seeded('cused-filter-used');

      const res = await list({ used_in: 'used', sort: 'name_asc' });

      expect(names(res)).toEqual(['BRAVO', 'CHARLIE']);
      expect(res.body).toMatchObject({ total: 2, counts: { globals: 2 } });
    });

    it('should return only constants with zero dependents, each with used_in_count 0, for used_in=unused', async () => {
      const { list } = await seeded('cused-filter-unused');

      const res = await list({ used_in: 'unused' });

      expect(res.body.items).toMatchObject([{ name: 'ALPHA', used_in_count: 0 }]);
      expect(res.body.total).toBe(1);
    });

    it('should answer 400 for an unknown used_in value', async () => {
      const { list } = await seeded('cused-filter-bad');

      expect((await list({ used_in: 'maybe' })).statusCode).toBe(400);
    });
  });

  describe('GET /api/v2/organization-constants | used_in sorts', () => {
    it('should order by count then name for used_in_desc and used_in_asc', async () => {
      const { constant, list, useInApp } = await setup('cused-sort');
      await constant('ALPHA');
      await constant('BRAVO');
      await constant('CHARLIE');
      await constant('DELTA');
      await useInApp('One', '{{constants.BRAVO}} {{constants.CHARLIE}}');
      await useInApp('Two', '{{constants.BRAVO}}');

      const desc = await list({ sort: 'used_in_desc' });
      const asc = await list({ sort: 'used_in_asc' });

      expect(names(desc)).toEqual(['BRAVO', 'CHARLIE', 'ALPHA', 'DELTA']);
      expect(names(asc)).toEqual(['ALPHA', 'DELTA', 'CHARLIE', 'BRAVO']);
    });

    it('should keep paging stable across pages under a used_in sort', async () => {
      const { constant, list, useInApp } = await setup('cused-sort-page');
      for (const name of ['A1', 'A2', 'A3']) await constant(name);
      await useInApp('One', '{{constants.A2}}');

      const first = await list({ sort: 'used_in_desc', per_page: 2, page: 1 });
      const second = await list({ sort: 'used_in_desc', per_page: 2, page: 2 });

      expect([...names(first), ...names(second)]).toEqual(['A2', 'A1', 'A3']);
    });
  });
});
