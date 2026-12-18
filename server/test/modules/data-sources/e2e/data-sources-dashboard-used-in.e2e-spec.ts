import { INestApplication } from '@nestjs/common';
import * as request from 'supertest';
import { PostgresQueryRunner } from 'typeorm/driver/postgres/PostgresQueryRunner';
import { App } from '@entities/app.entity';
import { AppVersion } from '@entities/app_version.entity';
import { DataSource } from '@entities/data_source.entity';
import { DataSourceVersion } from '@entities/data_source_version.entity';
import { User } from '@entities/user.entity';
import { WorkspaceBranch } from '@entities/workspace_branch.entity';
import { DATA_SOURCE_FOLDER_TYPE } from '@modules/folders/constants';
import {
  closeTestApp,
  createAdmin,
  createApplicationVersion,
  createDataQuery,
  createFolder,
  initTestApp,
  resolveOrSeedDefaultBranch,
  saveEntity,
  seedDashboardApp,
  seedDashboardDataSource,
  seedPin,
  uniqueEmail,
  updateEntity,
} from 'test-helper';

/** @group platform */
describe('DataSourcesDashboardController | used in', () => {
  let nestApp: INestApplication;

  beforeAll(async () => {
    ({ app: nestApp } = await initTestApp());
  });

  afterAll(async () => {
    await closeTestApp(nestApp);
  }, 60_000);

  type Admin = Awaited<ReturnType<typeof createAdmin>>;

  const list = (admin: Admin, query: Record<string, unknown> = {}) =>
    request(nestApp.getHttpServer())
      .get('/api/v2/data-sources')
      .query(query)
      .set({ Cookie: admin.cookie, 'tj-workspace-id': admin.workspace.id });

  const dependents = (admin: Admin, dataSourceId: string, query: Record<string, unknown> = {}) =>
    request(nestApp.getHttpServer())
      .get(`/api/v2/data-sources/${dataSourceId}/dependents`)
      .query(query)
      .set({ Cookie: admin.cookie, 'tj-workspace-id': admin.workspace.id });

  const names = (res: request.Response) => res.body.items.map((item: { name: string }) => item.name);

  async function setup(prefix: string) {
    const admin = await createAdmin(nestApp, uniqueEmail(prefix));
    const organizationId = admin.workspace.id;
    const defaultBranch = await resolveOrSeedDefaultBranch(organizationId);
    const source = (name: string, opts: { folder?: Awaited<ReturnType<typeof createFolder>> } = {}) =>
      seedDashboardDataSource(nestApp, { organizationId, name, ...opts }).then((r) => r.dataSource);
    return { admin, organizationId, defaultBranch, source };
  }

  /** An app, module or workflow with one version on `branchId` whose query uses `dataSource`. */
  async function seedUse(
    dataSource: DataSource,
    owner: User,
    opts: { name: string; type?: string; branchId?: string; stub?: boolean }
  ) {
    const { app, version } = await seedDashboardApp(nestApp, { user: owner, ...opts });
    if (opts.stub) await updateEntity(AppVersion, version.id, { isStub: true });
    await createDataQuery(nestApp, { name: `${opts.name} query`, dataSource, appVersion: version, options: {} });
    return { app, version };
  }

  describe('used_in_count', () => {
    it('should report 3, 1 and 0 for data sources used by 3, 1 and 0 resources, counting each app once', async () => {
      const { admin, source } = await setup('used-in-count');
      const heavy = await source('Heavy');
      const light = await source('Light');
      await source('Idle');
      await seedUse(heavy, admin.user, { name: 'An app' });
      await seedUse(heavy, admin.user, { name: 'A module', type: 'module' });
      await seedUse(heavy, admin.user, { name: 'A workflow', type: 'workflow' });
      // two versions and three queries, still one app
      const { app, version } = await seedUse(light, admin.user, { name: 'Many versions' });
      const second = await createApplicationVersion(nestApp, app as App & { organizationId: string });
      await createDataQuery(nestApp, { name: 'extra', dataSource: light, appVersion: second, options: {} });
      await createDataQuery(nestApp, { name: 'again', dataSource: light, appVersion: version, options: {} });

      const res = await list(admin);

      expect(res.statusCode).toBe(200);
      const counts = Object.fromEntries(
        res.body.items.map((i: { name: string; used_in_count: number }) => [i.name, i.used_in_count])
      );
      expect(counts).toEqual({ Heavy: 3, Light: 1, Idle: 0 });
    });

    it('should not count a git-sync stub version', async () => {
      const { admin, source } = await setup('used-in-stub');
      const stubbed = await source('Stubbed');
      await seedUse(stubbed, admin.user, { name: 'Not pulled yet', stub: true });

      const res = await list(admin);

      expect(res.body.items).toMatchObject([{ name: 'Stubbed', used_in_count: 0 }]);
    });

    it('should count only the caller branch and default to the default branch', async () => {
      const { admin, organizationId, source } = await setup('used-in-branch');
      const feature = await saveEntity(WorkspaceBranch, {
        organizationId,
        name: 'feature-used-in',
        isDefault: false,
      } as WorkspaceBranch);
      const featureOnly = await source('Feature only');
      const defaultOnly = await source('Default only');
      await seedUse(featureOnly, admin.user, { name: 'Feature app', branchId: feature.id });
      await seedUse(defaultOnly, admin.user, { name: 'Default app' });
      const countsOf = (res: request.Response) =>
        Object.fromEntries(
          res.body.items.map((i: { name: string; used_in_count: number }) => [i.name, i.used_in_count])
        );

      const onDefault = await list(admin);
      const onFeature = await list(admin, { branch_id: feature.id });

      expect(countsOf(onDefault)).toEqual({ 'Feature only': 0, 'Default only': 1 });
      // a data source with no row on the feature branch falls back to the default branch's row
      expect(countsOf(onFeature)).toMatchObject({ 'Feature only': 1 });
    });

    it('should not count an app of another workspace that holds a query on the data source', async () => {
      const { admin, defaultBranch, source } = await setup('used-in-crosslink');
      const shared = await source('Shared');
      await seedUse(shared, admin.user, { name: 'Own app' });
      const other = await createAdmin(nestApp, uniqueEmail('used-in-crosslink-other'));
      // an import or pull could leave a query pointing at another workspace's data source; put its
      // version on this branch so that only the workspace filter can exclude it
      const { version } = await seedUse(shared, other.user, { name: 'Foreign app' });
      await updateEntity(AppVersion, version.id, { branchId: defaultBranch.id });

      const res = await list(admin);

      expect(res.body.items).toMatchObject([{ name: 'Shared', used_in_count: 1 }]);
    });

    it('should omit it for folders and for the sample data source, which is listed even when used', async () => {
      const { admin, organizationId, defaultBranch, source } = await setup('used-in-omitted');
      const folder = await createFolder(nestApp, { name: 'A folder', type: DATA_SOURCE_FOLDER_TYPE, organizationId });
      await source('Inside', { folder });
      const sample = await saveEntity(DataSource, {
        name: 'Sample DB',
        kind: 'postgresql',
        type: 'sample',
        scope: 'global',
        organizationId,
      } as unknown as DataSource);
      await saveEntity(DataSourceVersion, {
        dataSourceId: sample.id,
        name: 'Sample DB',
        isActive: true,
        branchId: defaultBranch.id,
      } as DataSourceVersion);
      const statik = await saveEntity(DataSource, {
        name: 'REST default',
        kind: 'restapi',
        type: 'static',
        scope: 'global',
        organizationId,
      } as unknown as DataSource);
      await saveEntity(DataSourceVersion, {
        dataSourceId: statik.id,
        name: 'REST default',
        isActive: true,
        branchId: defaultBranch.id,
      } as DataSourceVersion);
      await seedUse(sample, admin.user, { name: 'Uses sample' });
      await seedUse(statik, admin.user, { name: 'Uses static' });

      const root = await list(admin, { sort: 'used_in_desc' });
      const inFolder = await list(admin, { folder_id: folder.id });

      const byName = Object.fromEntries(root.body.items.map((i: { name: string }) => [i.name, i]));
      expect(byName['A folder'].kind).toBe('folder');
      expect(byName['A folder']).not.toHaveProperty('used_in_count');
      expect(byName['Sample DB']).toBeDefined();
      expect(byName['Sample DB']).not.toHaveProperty('used_in_count');
      // static data sources are never listed
      expect(byName['REST default']).toBeUndefined();
      expect(inFolder.body.items[0]).toMatchObject({ name: 'Inside', used_in_count: 0 });
    });

    it('should agree with summary.total of the dependents endpoint on every branch scope', async () => {
      const { admin, organizationId, defaultBranch, source } = await setup('used-in-parity');
      const feature = await saveEntity(WorkspaceBranch, {
        organizationId,
        name: 'feature-parity',
        isDefault: false,
      } as WorkspaceBranch);
      const mixed = await source('Mixed');
      await seedUse(mixed, admin.user, { name: 'App' });
      await seedUse(mixed, admin.user, { name: 'Module', type: 'module' });
      await seedUse(mixed, admin.user, { name: 'Workflow', type: 'workflow' });
      await seedUse(mixed, admin.user, { name: 'Stub', stub: true });
      await seedUse(mixed, admin.user, { name: 'Feature app', branchId: feature.id });
      const other = await createAdmin(nestApp, uniqueEmail('used-in-parity-other'));
      const { version: foreign } = await seedUse(mixed, other.user, { name: 'Foreign' });
      await updateEntity(AppVersion, foreign.id, { branchId: defaultBranch.id });

      for (const query of [{}, { branch_id: feature.id }]) {
        const row = (await list(admin, query)).body.items.find((i: { name: string }) => i.name === 'Mixed');
        const total = (await dependents(admin, mixed.id, query)).body.summary.total;
        expect(row.used_in_count).toBe(total);
      }
      expect((await list(admin)).body.items[0].used_in_count).toBe(3);
    });

    it('should issue the same number of SQL statements for 5 and for 50 data sources', async () => {
      const countStatements = async (prefix: string, size: number) => {
        const { admin, source } = await setup(prefix);
        const { version } = await seedDashboardApp(nestApp, { user: admin.user, name: `${prefix} app` });
        for (let i = 0; i < size; i++) {
          const dataSource = await source(`${prefix} ${String(i).padStart(2, '0')}`);
          await createDataQuery(nestApp, { name: `q${i}`, dataSource, appVersion: version, options: {} });
        }
        const spy = jest.spyOn(PostgresQueryRunner.prototype, 'query');
        try {
          const res = await list(admin, { page_size: 50 });
          expect(res.body.items).toHaveLength(size);
          expect(res.body.items.every((i: { used_in_count: number }) => i.used_in_count === 1)).toBe(true);
          return spy.mock.calls.length;
        } finally {
          spy.mockRestore();
        }
      };

      const few = await countStatements('used-in-few', 5);
      const many = await countStatements('used-in-many', 50);

      expect(many).toBe(few);
    }, 120_000);
  });

  describe('used_in filter', () => {
    async function seedMixed(prefix: string) {
      const ctx = await setup(prefix);
      const folder = await createFolder(nestApp, {
        name: 'Mixed folder',
        type: DATA_SOURCE_FOLDER_TYPE,
        organizationId: ctx.organizationId,
      });
      const usedInFolder = await ctx.source('Used in folder', { folder });
      const unusedInFolder = await ctx.source('Unused in folder', { folder });
      const used = await ctx.source('Used loose');
      const unused = await ctx.source('Unused loose');
      await seedUse(usedInFolder, ctx.admin.user, { name: 'App one' });
      await seedUse(used, ctx.admin.user, { name: 'App two' });
      return { ...ctx, folder, usedInFolder, unusedInFolder, used, unused };
    }

    it('should return only data sources with no dependents for used_in=unused, with matching totals and counts', async () => {
      const { admin, folder } = await seedMixed('used-in-unused');

      const root = await list(admin, { used_in: 'unused' });
      const inFolder = await list(admin, { used_in: 'unused', folder_id: folder.id });

      expect(names(root)).toEqual(['Mixed folder', 'Unused loose']);
      expect(root.body.total).toBe(2);
      expect(root.body.counts).toMatchObject({ folders: 1, data_sources: 1 });
      // the folder count follows the filter
      expect(root.body.items[0]).toMatchObject({ name: 'Mixed folder', data_source_count: 1 });
      expect(names(inFolder)).toEqual(['Unused in folder']);
      expect(inFolder.body.total).toBe(1);
    });

    it('should return only data sources with dependents for used_in=used', async () => {
      const { admin } = await seedMixed('used-in-used');

      const res = await list(admin, { used_in: 'used' });

      expect(names(res)).toEqual(['Mixed folder', 'Used loose']);
      expect(res.body.total).toBe(2);
      expect(res.body.items[0]).toMatchObject({ name: 'Mixed folder', data_source_count: 1 });
    });

    it('should apply to search and to pinned data sources', async () => {
      const { admin, defaultBranch, used, unused } = await seedMixed('used-in-search');
      await seedPin(admin.user, { dataSourceId: used.id, branchId: defaultBranch.id, position: 1 });
      await seedPin(admin.user, { dataSourceId: unused.id, branchId: defaultBranch.id, position: 2 });

      const searched = await list(admin, { used_in: 'unused', search: 'loose' });
      const pinned = await list(admin, { used_in: 'unused' });

      expect(names(searched)).toEqual(['Unused loose']);
      expect(searched.body.total).toBe(1);
      expect(pinned.body.counts.pinned).toBe(1);
      expect(pinned.body.total).toBe(2);
    });

    it('should leave out the sample data source, which has no count', async () => {
      const { admin, organizationId, defaultBranch } = await setup('used-in-sample-filter');
      const sample = await saveEntity(DataSource, {
        name: 'Sample DB',
        kind: 'postgresql',
        type: 'sample',
        scope: 'global',
        organizationId,
      } as unknown as DataSource);
      await saveEntity(DataSourceVersion, {
        dataSourceId: sample.id,
        name: 'Sample DB',
        isActive: true,
        branchId: defaultBranch.id,
      } as DataSourceVersion);

      expect((await list(admin)).body.total).toBe(1);
      expect((await list(admin, { used_in: 'unused' })).body.total).toBe(0);
      expect((await list(admin, { used_in: 'used' })).body.total).toBe(0);
    });

    it('should reject an unknown used_in value', async () => {
      const { admin } = await setup('used-in-invalid');

      expect((await list(admin, { used_in: 'sometimes' })).statusCode).toBe(400);
    });
  });

  describe('used_in sort', () => {
    // Alpha and Beta tie on one use each, so the name tie-break is observable in both directions.
    async function seedCounts(prefix: string) {
      const ctx = await setup(prefix);
      const folder = await createFolder(nestApp, {
        name: 'Grouping',
        type: DATA_SOURCE_FOLDER_TYPE,
        organizationId: ctx.organizationId,
      });
      const plan: [string, number][] = [
        ['Sort Beta', 1],
        ['Sort Zeta', 2],
        ['Sort Mu', 0],
        ['Sort Alpha', 1],
      ];
      for (const [name, uses] of plan) {
        const dataSource = await ctx.source(name, { folder });
        for (let i = 0; i < uses; i++) await seedUse(dataSource, ctx.admin.user, { name: `${name} app ${i}` });
      }
      return { ...ctx, folder };
    }

    it('should order by count descending then name for used_in_desc', async () => {
      const { admin } = await seedCounts('used-in-sort-desc');

      const res = await list(admin, { sort: 'used_in_desc', search: 'Sort ' });

      expect(names(res)).toEqual(['Sort Zeta', 'Sort Alpha', 'Sort Beta', 'Sort Mu']);
    });

    it('should order by count ascending then name for used_in_asc', async () => {
      const { admin } = await seedCounts('used-in-sort-asc');

      const res = await list(admin, { sort: 'used_in_asc', search: 'Sort ' });

      expect(names(res)).toEqual(['Sort Mu', 'Sort Alpha', 'Sort Beta', 'Sort Zeta']);
    });

    it('should sort the contents of a folder', async () => {
      const { admin, folder } = await seedCounts('used-in-sort-folder');

      const inFolder = await list(admin, { sort: 'used_in_desc', folder_id: folder.id });
      const ascending = await list(admin, { sort: 'used_in_asc', folder_id: folder.id });

      expect(names(inFolder)).toEqual(['Sort Zeta', 'Sort Alpha', 'Sort Beta', 'Sort Mu']);
      expect(names(ascending)).toEqual(['Sort Mu', 'Sort Alpha', 'Sort Beta', 'Sort Zeta']);
    });

    it('should sort loose data sources at the root and still list folders first', async () => {
      const { admin, source } = await setup('used-in-sort-root');
      await createFolder(nestApp, {
        name: 'Root folder',
        type: DATA_SOURCE_FOLDER_TYPE,
        organizationId: admin.workspace.id,
      });
      for (const [name, uses] of [
        ['Root One', 1],
        ['Root Three', 3],
        ['Root Zero', 0],
      ] as [string, number][]) {
        const dataSource = await source(name);
        for (let i = 0; i < uses; i++) await seedUse(dataSource, admin.user, { name: `${name} app ${i}` });
      }

      const desc = await list(admin, { sort: 'used_in_desc' });
      const asc = await list(admin, { sort: 'used_in_asc' });

      expect(names(desc)).toEqual(['Root folder', 'Root Three', 'Root One', 'Root Zero']);
      expect(names(asc)).toEqual(['Root folder', 'Root Zero', 'Root One', 'Root Three']);
    });

    it('should reject an unknown sort value', async () => {
      const { admin } = await setup('used-in-sort-invalid');

      expect((await list(admin, { sort: 'used_in' })).statusCode).toBe(400);
    });
  });
});
