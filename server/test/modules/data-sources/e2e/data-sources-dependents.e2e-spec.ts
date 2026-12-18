import { INestApplication } from '@nestjs/common';
import * as request from 'supertest';
import { randomUUID } from 'crypto';
import { App } from '@entities/app.entity';
import { FolderApp } from '@entities/folder_app.entity';
import { Folder } from '@entities/folder.entity';
import { AppVersion } from '@entities/app_version.entity';
import { DataSource } from '@entities/data_source.entity';
import { Organization } from '@entities/organization.entity';
import { User } from '@entities/user.entity';
import { WorkspaceBranch } from '@entities/workspace_branch.entity';
import { ResourceType } from '@modules/group-permissions/constants';
import {
  addAppToFolder,
  closeTestApp,
  createAdmin,
  createApplicationVersion,
  createBuilder,
  createDataQuery,
  createEndUser,
  createFolder,
  createGroupPermission,
  createUser,
  getDefaultDataSource,
  grantAppPermission,
  grantFolderPermission,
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

/** @group platform */
describe('DataSourcesDashboardController', () => {
  let nestApp: INestApplication;

  beforeAll(async () => {
    ({ app: nestApp } = await initTestApp());
  });

  afterAll(async () => {
    await closeTestApp(nestApp);
  }, 60_000);

  const dependents = (
    cookie: string[],
    workspaceId: string,
    dataSourceId: string,
    query: Record<string, unknown> = {}
  ) =>
    request(nestApp.getHttpServer())
      .get(`/api/v2/data-sources/${dataSourceId}/dependents`)
      .query(query)
      .set(HEADERS(cookie, workspaceId));

  const deleteDataSource = (cookie: string[], workspaceId: string, dataSourceId: string, branchId?: string) =>
    request(nestApp.getHttpServer())
      .delete(`/api/data-sources/${dataSourceId}`)
      .query(branchId ? { branch_id: branchId } : {})
      .set(HEADERS(cookie, workspaceId));

  async function setup(prefix: string) {
    const admin = await createAdmin(nestApp, uniqueEmail(prefix));
    const organizationId = admin.workspace.id;
    const defaultBranch = await resolveOrSeedDefaultBranch(organizationId);
    const { dataSource } = await seedDashboardDataSource(nestApp, {
      organizationId,
      name: 'Orders DB',
      createdBy: admin.user.id,
    });
    return { admin, organizationId, defaultBranch, dataSource };
  }

  /** An app, module or workflow with one version on `branchId` whose query uses `dataSource`. */
  async function seedUse(
    dataSource: DataSource,
    owner: User,
    opts: { name: string; type?: string; released?: boolean; branchId?: string; stub?: boolean }
  ) {
    const { app, version } = await seedDashboardApp(nestApp, { user: owner, ...opts });
    if (opts.stub) await updateEntity(AppVersion, version.id, { isStub: true });
    await createDataQuery(nestApp, { name: `${opts.name} query`, dataSource, appVersion: version, options: {} });
    return { app, version };
  }

  /** A workspace member with only the data source delete permission, so every app grant is explicit. */
  async function restrictedMember(workspace: Organization) {
    const group = await createGroupPermission(nestApp, {
      name: `deleters-${randomUUID()}`,
      organizationId: workspace.id,
      dataSourceDelete: true,
    });
    const email = uniqueEmail('restricted');
    const { user } = await createUser(nestApp, { email, groups: ['end-user', group.name], organization: workspace });
    const { tokenCookie } = await login(nestApp, email, 'password');
    return { user, group, cookie: tokenCookie };
  }

  describe('GET /api/v2/data-sources/:id/dependents | Shape and listing', () => {
    it('should list one app, one module and one workflow using the data source', async () => {
      const { admin, organizationId, defaultBranch, dataSource } = await setup('dependents-shape');
      await seedUse(dataSource, admin.user, { name: 'Orders app' });
      await seedUse(dataSource, admin.user, { name: 'Orders module', type: 'module' });
      await seedUse(dataSource, admin.user, { name: 'Orders workflow', type: 'workflow' });

      const res = await dependents(admin.cookie, organizationId, dataSource.id);

      expect(res.statusCode).toBe(200);
      expect(res.body).toMatchObject({
        resource: { id: dataSource.id, name: 'Orders DB' },
        summary: { total: 3 },
        page: 1,
        page_size: 50,
        items: [
          {
            id: expect.any(String),
            slug: expect.any(String),
            name: 'Orders app',
            type: 'app',
            branch_id: defaultBranch.id,
            owner: { id: admin.user.id, name: expect.any(String) },
            has_access: true,
            in_released_version: false,
          },
          { name: 'Orders module', type: 'module', has_access: true },
          { name: 'Orders workflow', type: 'workflow', has_access: true },
        ],
      });
      expect(res.body.summary).not.toHaveProperty('versions');
      expect(res.body).not.toHaveProperty('version_options');
      expect(res.body.items[0]).not.toHaveProperty('uses_version');
    });

    it('should list an app once when several versions have queries on the data source', async () => {
      const { admin, organizationId, dataSource } = await setup('dependents-once');
      const { app, version } = await seedUse(dataSource, admin.user, { name: 'Many versions' });
      for (let i = 0; i < 2; i++) {
        const extra = await createApplicationVersion(nestApp, app as App & { organizationId: string });
        await createDataQuery(nestApp, { name: `extra ${i}`, dataSource, appVersion: extra, options: {} });
      }
      await createDataQuery(nestApp, { name: 'second query', dataSource, appVersion: version, options: {} });

      const res = await dependents(admin.cookie, organizationId, dataSource.id);

      expect(res.statusCode).toBe(200);
      expect(res.body.summary.total).toBe(1);
      expect(res.body.items).toHaveLength(1);
    });

    it('should return only workflows when type=workflow', async () => {
      const { admin, organizationId, dataSource } = await setup('dependents-type');
      await seedUse(dataSource, admin.user, { name: 'An app' });
      await seedUse(dataSource, admin.user, { name: 'A workflow', type: 'workflow' });

      const res = await dependents(admin.cookie, organizationId, dataSource.id, { type: 'workflow' });

      expect(res.statusCode).toBe(200);
      expect(res.body).toMatchObject({ summary: { total: 1 }, items: [{ name: 'A workflow', type: 'workflow' }] });
    });

    it('should filter by search text', async () => {
      const { admin, organizationId, dataSource } = await setup('dependents-search');
      await seedUse(dataSource, admin.user, { name: 'Billing portal' });
      await seedUse(dataSource, admin.user, { name: 'Inventory' });

      const res = await dependents(admin.cookie, organizationId, dataSource.id, { search: 'bill' });

      expect(res.body).toMatchObject({ summary: { total: 1 }, items: [{ name: 'Billing portal' }] });
    });

    it('should ignore a stub version', async () => {
      const { admin, organizationId, dataSource } = await setup('dependents-stub');
      await seedUse(dataSource, admin.user, { name: 'Not pulled yet', stub: true });

      const res = await dependents(admin.cookie, organizationId, dataSource.id);

      expect(res.statusCode).toBe(200);
      expect(res.body).toMatchObject({ summary: { total: 0 }, items: [] });
    });

    it('should count a git-sync stub app as unhydrated without listing it, and count none as 0', async () => {
      const { admin, organizationId, dataSource } = await setup('dependents-unhydrated');
      await seedUse(dataSource, admin.user, { name: 'Hydrated app' });
      const before = await dependents(admin.cookie, organizationId, dataSource.id);
      // a stub has no queries, so it never matches the data source; it still counts for the branch
      const { version: stub } = await seedDashboardApp(nestApp, { user: admin.user, name: 'Not pulled yet' });
      await updateEntity(AppVersion, stub.id, { isStub: true });

      const after = await dependents(admin.cookie, organizationId, dataSource.id);

      expect(before.body.summary).toEqual({ total: 1, unhydrated: 0 });
      expect(after.body).toMatchObject({ summary: { total: 1, unhydrated: 1 }, items: [{ name: 'Hydrated app' }] });
    });

    it('should count unhydrated apps once per app and only within the branch scope and workspace', async () => {
      const { admin, organizationId, dataSource } = await setup('dependents-unhydrated-scope');
      const feature = await saveEntity(WorkspaceBranch, {
        organizationId,
        name: 'feature-stubs',
        isDefault: false,
      } as WorkspaceBranch);
      const { app: twice, version } = await seedDashboardApp(nestApp, { user: admin.user, name: 'Two stubs' });
      await updateEntity(AppVersion, version.id, { isStub: true });
      const second = await createApplicationVersion(nestApp, twice as App & { organizationId: string });
      await updateEntity(AppVersion, second.id, { isStub: true });
      const { version: onFeature } = await seedDashboardApp(nestApp, {
        user: admin.user,
        name: 'Feature stub',
        branchId: feature.id,
      });
      await updateEntity(AppVersion, onFeature.id, { isStub: true });
      const other = await createAdmin(nestApp, uniqueEmail('dependents-unhydrated-other'));
      const { version: foreign } = await seedDashboardApp(nestApp, { user: other.user, name: 'Foreign stub' });
      await updateEntity(AppVersion, foreign.id, { isStub: true });

      const onDefault = await dependents(admin.cookie, organizationId, dataSource.id);
      const onFeatureRes = await dependents(admin.cookie, organizationId, dataSource.id, { branch_id: feature.id });
      const everywhere = await dependents(admin.cookie, organizationId, dataSource.id, { scope: 'all' });

      expect(onDefault.body.summary.unhydrated).toBe(1);
      expect(onFeatureRes.body.summary.unhydrated).toBe(1);
      expect(everywhere.body.summary.unhydrated).toBe(2);
    });

    it('should return an empty list for an unused data source', async () => {
      const { admin, organizationId, dataSource } = await setup('dependents-unused');

      const res = await dependents(admin.cookie, organizationId, dataSource.id);

      expect(res.statusCode).toBe(200);
      expect(res.body).toMatchObject({
        resource: { id: dataSource.id, name: 'Orders DB' },
        summary: { total: 0, unhydrated: 0 },
        items: [],
        page: 1,
        page_size: 50,
      });
    });

    it('should return page 2 of 60 dependents sorted by name with the full total', async () => {
      const { admin, organizationId, dataSource } = await setup('dependents-paging');
      for (let i = 0; i < 60; i++) {
        await seedUse(dataSource, admin.user, { name: `app-${String(i).padStart(2, '0')}` });
      }

      const res = await dependents(admin.cookie, organizationId, dataSource.id, { page: 2, page_size: 50 });

      expect(res.statusCode).toBe(200);
      expect(res.body).toMatchObject({ summary: { total: 60 }, page: 2, page_size: 50 });
      expect(res.body.items.map((i: { name: string }) => i.name)).toEqual(
        Array.from({ length: 10 }, (_, i) => `app-${50 + i}`)
      );
    });

    it('should never list an app of another workspace that holds a query on this data source', async () => {
      const { admin, organizationId, dataSource } = await setup('dependents-crosslink');
      await seedUse(dataSource, admin.user, { name: 'Shared name' });
      const other = await createAdmin(nestApp, uniqueEmail('dependents-crosslink-other'));
      // an import or pull could leave a query pointing at another workspace's data source
      await seedUse(dataSource, other.user, { name: 'Shared name' });

      // a branch filter alone would hide it; scope=all is where only the workspace filter can
      const res = await dependents(admin.cookie, organizationId, dataSource.id, { scope: 'all' });

      expect(res.body).toMatchObject({ summary: { total: 1 }, items: [{ owner: { id: admin.user.id } }] });
      expect(res.body.items).toHaveLength(1);
    });

    it('should order dependents with the same name by id', async () => {
      const { admin, organizationId, dataSource, defaultBranch } = await setup('dependents-tiebreak');
      // a name is unique per branch, so equal names only meet across branches (scope=all)
      const branchIds = [defaultBranch.id];
      for (let i = 0; i < 5; i++) {
        const branch = await saveEntity(WorkspaceBranch, {
          organizationId,
          name: `feature-twin-${i}`,
          isDefault: false,
        } as WorkspaceBranch);
        branchIds.push(branch.id);
      }
      const ids: string[] = [];
      for (const [i, branchId] of branchIds.entries()) {
        const { app, version } = await seedUse(dataSource, admin.user, { name: `Twin ${i}`, branchId });
        await updateEntity(AppVersion, version.id, { appName: 'Twin' });
        ids.push(app.id);
      }

      const res = await dependents(admin.cookie, organizationId, dataSource.id, { scope: 'all' });

      expect(res.body.items.map((i: { id: string }) => i.id)).toEqual([...ids].sort());
    });

    describe('search text', () => {
      const names = ['a%b', 'a_b', 'axb', "o'brien"];
      async function seedNamed() {
        const ctx = await setup('dependents-search-chars');
        for (const name of names) await seedUse(ctx.dataSource, ctx.admin.user, { name });
        return ctx;
      }
      const found = (res: request.Response) => res.body.items.map((i: { name: string }) => i.name);

      it('should match a percent sign literally', async () => {
        const { admin, organizationId, dataSource } = await seedNamed();
        const res = await dependents(admin.cookie, organizationId, dataSource.id, { search: '%' });
        expect(found(res)).toEqual(['a%b']);
      });

      it('should match an underscore literally', async () => {
        const { admin, organizationId, dataSource } = await seedNamed();
        const res = await dependents(admin.cookie, organizationId, dataSource.id, { search: 'a_b' });
        expect(found(res)).toEqual(['a_b']);
      });

      it('should match a single quote without failing', async () => {
        const { admin, organizationId, dataSource } = await seedNamed();
        const res = await dependents(admin.cookie, organizationId, dataSource.id, { search: "'" });
        expect(res.statusCode).toBe(200);
        expect(found(res)).toEqual(["o'brien"]);
      });
    });

    it("should return the version's name when it differs from the app's own name", async () => {
      const { admin, organizationId, dataSource } = await setup('dependents-name');
      const { app, version } = await seedUse(dataSource, admin.user, { name: 'Stored on the app' });
      await updateEntity(AppVersion, version.id, { appName: 'Renamed in the version' });

      const res = await dependents(admin.cookie, organizationId, dataSource.id);

      expect(app.name).toBe('Stored on the app');
      expect(res.body.items).toMatchObject([{ name: 'Renamed in the version' }]);
    });

    it('should return a null owner when the owner user no longer exists', async () => {
      const { admin, organizationId, dataSource } = await setup('dependents-owner');
      const { app } = await seedUse(dataSource, admin.user, { name: 'Orphaned app' });
      // apps.user_id has no foreign key, so a removed user leaves a dangling id behind
      await updateEntity(App, app.id, { userId: randomUUID() });

      const res = await dependents(admin.cookie, organizationId, dataSource.id);

      expect(res.statusCode).toBe(200);
      expect(res.body.items).toMatchObject([{ name: 'Orphaned app', owner: null }]);
    });

    it('should still answer when an unrelated app holds a component with an escaped NUL', async () => {
      const { admin, organizationId, dataSource } = await setup('dependents-poison');
      await seedUse(dataSource, admin.user, { name: 'Healthy app' });
      const { version: unrelated } = await seedDashboardApp(nestApp, { user: admin.user, name: 'Unrelated app' });
      // a json column keeps the escape as text, so one component can poison every ::jsonb read of its app
      await getDefaultDataSource().query(
        `INSERT INTO components (name, type, page_id, properties)
         VALUES ('poison', 'Text', (SELECT id FROM pages WHERE app_version_id = $1), $2::json)`,
        [unrelated.id, '{"text":{"value":"a\\u0000b"}}']
      );

      const res = await dependents(admin.cookie, organizationId, dataSource.id);

      expect(res.statusCode).toBe(200);
      expect(res.body).toMatchObject({ summary: { total: 1 }, items: [{ name: 'Healthy app' }] });
    });
  });

  describe('GET /api/v2/data-sources/:id/dependents | Access flag', () => {
    it.each(['explicit grant', 'all folders grant', 'folder ownership'])(
      'should use %s on the branch of each dependent',
      async (grant) => {
        const { admin, organizationId, defaultBranch, dataSource } = await setup('dependents-branch-folder');
        const member = await restrictedMember(admin.workspace);
        const feature = await saveEntity(WorkspaceBranch, { organizationId, name: 'feature-access', isDefault: false });
        const { app: openable } = await seedUse(dataSource, admin.user, { name: 'Openable', branchId: feature.id });
        const { app: locked } = await seedUse(dataSource, admin.user, { name: 'Locked', branchId: feature.id });
        const folder = await createFolder(nestApp, { name: 'Shared', organizationId });
        await saveEntity(FolderApp, { appId: openable.id, folderId: folder.id, branchId: feature.id });
        await saveEntity(FolderApp, { appId: locked.id, folderId: folder.id, branchId: defaultBranch.id });
        if (grant === 'folder ownership') {
          await updateEntity(Folder, folder.id, { createdBy: member.user.id });
        } else {
          await grantFolderPermission(nestApp, member.group.id, ResourceType.FOLDER, {
            ...(grant === 'explicit grant' && { folderId: folder.id }),
            canEditApps: true,
          });
        }

        const res = await dependents(member.cookie, organizationId, dataSource.id, { scope: 'all' });
        expect(res.statusCode).toBe(200);
        expect(res.body).toMatchObject({
          summary: { total: 2 },
          items: [
            { name: 'Locked', branch_id: feature.id, has_access: false },
            { name: 'Openable', branch_id: feature.id, has_access: true },
          ],
        });
      }
    );

    it('should return a row the caller cannot open with its name, owner, type and has_access=false', async () => {
      const { admin, organizationId, dataSource } = await setup('dependents-noaccess');
      const member = await restrictedMember(admin.workspace);
      const { app: granted } = await seedUse(dataSource, admin.user, { name: 'A granted app' });
      await seedUse(dataSource, admin.user, { name: 'B hidden app' });
      const defaultGroupGrant = member.group.id;
      await grantAppPermission(nestApp, granted, defaultGroupGrant, { update: true, read: true });

      const res = await dependents(member.cookie, organizationId, dataSource.id);

      expect(res.statusCode).toBe(200);
      expect(res.body).toMatchObject({
        summary: { total: 2 },
        items: [
          { name: 'A granted app', has_access: true },
          {
            name: 'B hidden app',
            type: 'app',
            has_access: false,
            owner: { id: admin.user.id, name: expect.any(String) },
          },
        ],
      });
    });

    it('should set has_access=true for an app the caller can edit only through a folder grant', async () => {
      const { admin, organizationId, dataSource } = await setup('dependents-folder');
      const member = await restrictedMember(admin.workspace);
      const { app } = await seedUse(dataSource, admin.user, { name: 'Foldered app' });
      const folder = await createFolder(nestApp, { name: 'Shared', organizationId });
      await addAppToFolder(nestApp, app, folder);
      await grantFolderPermission(nestApp, member.group.id, ResourceType.FOLDER, {
        folderId: folder.id,
        canEditApps: true,
      });

      const res = await dependents(member.cookie, organizationId, dataSource.id);

      expect(res.statusCode).toBe(200);
      expect(res.body.items).toMatchObject([{ name: 'Foldered app', has_access: true }]);
    });
  });

  describe('GET /api/v2/data-sources/:id/dependents | Branch and release scope', () => {
    it('should list a feature-branch-only use only for that branch', async () => {
      const { admin, organizationId, dataSource } = await setup('dependents-branch');
      const feature = await saveEntity(WorkspaceBranch, {
        organizationId,
        name: 'feature-x',
        isDefault: false,
      } as WorkspaceBranch);
      await seedUse(dataSource, admin.user, { name: 'Feature only', branchId: feature.id });

      const onDefault = await dependents(admin.cookie, organizationId, dataSource.id);
      const onFeature = await dependents(admin.cookie, organizationId, dataSource.id, { branch_id: feature.id });

      expect(onDefault.body).toMatchObject({ summary: { total: 0 }, items: [] });
      expect(onFeature.body).toMatchObject({
        summary: { total: 1 },
        items: [{ name: 'Feature only', branch_id: feature.id, in_released_version: false }],
      });
    });

    it('should report the feature branch id under scope=all when the use exists only there', async () => {
      const { admin, organizationId, dataSource } = await setup('dependents-all-branch');
      const feature = await saveEntity(WorkspaceBranch, {
        organizationId,
        name: 'feature-all',
        isDefault: false,
      } as WorkspaceBranch);
      await seedUse(dataSource, admin.user, { name: 'Feature only', branchId: feature.id });

      const res = await dependents(admin.cookie, organizationId, dataSource.id, { scope: 'all' });

      expect(res.body.items).toMatchObject([{ name: 'Feature only', branch_id: feature.id }]);
    });

    it('should report the default branch id under scope=all when the use exists on both branches', async () => {
      const { admin, organizationId, dataSource, defaultBranch } = await setup('dependents-all-both');
      const feature = await saveEntity(WorkspaceBranch, {
        organizationId,
        name: 'feature-both',
        isDefault: false,
      } as WorkspaceBranch);
      const { app } = await seedUse(dataSource, admin.user, { name: 'On both' });
      const onFeature = await createApplicationVersion(nestApp, app as App & { organizationId: string });
      await updateEntity(AppVersion, onFeature.id, { branchId: feature.id });
      await createDataQuery(nestApp, { name: 'feature query', dataSource, appVersion: onFeature, options: {} });

      const res = await dependents(admin.cookie, organizationId, dataSource.id, { scope: 'all' });

      expect(res.body.items).toMatchObject([{ name: 'On both', branch_id: defaultBranch.id }]);
    });

    it('should flag in_released_version only for the app whose current version uses the data source', async () => {
      const { admin, organizationId, dataSource } = await setup('dependents-released');
      await seedUse(dataSource, admin.user, { name: 'A released use', released: true });
      await seedUse(dataSource, admin.user, { name: 'B draft use' });
      const { app: released } = await seedDashboardApp(nestApp, {
        user: admin.user,
        name: 'C released without use',
        released: true,
      });
      const draft = await createApplicationVersion(nestApp, released as App & { organizationId: string });
      await createDataQuery(nestApp, { name: 'draft query', dataSource, appVersion: draft, options: {} });

      const res = await dependents(admin.cookie, organizationId, dataSource.id);

      expect(res.body.items).toMatchObject([
        { name: 'A released use', in_released_version: true },
        { name: 'B draft use', in_released_version: false },
        { name: 'C released without use', in_released_version: false },
      ]);
    });
  });

  describe('GET /api/v2/data-sources/:id/dependents | in_released_version', () => {
    it('should be false when the released version uses a different data source and only another version uses this one', async () => {
      const { admin, organizationId, dataSource } = await setup('dependents-released-other');
      const { dataSource: other } = await seedDashboardDataSource(nestApp, { organizationId, name: 'Other DB' });
      const { app, version: released } = await seedDashboardApp(nestApp, {
        user: admin.user,
        name: 'Released elsewhere',
        released: true,
      });
      await createDataQuery(nestApp, { name: 'released query', dataSource: other, appVersion: released, options: {} });
      const draft = await createApplicationVersion(nestApp, app as App & { organizationId: string });
      await createDataQuery(nestApp, { name: 'draft query', dataSource, appVersion: draft, options: {} });

      const res = await dependents(admin.cookie, organizationId, dataSource.id);

      expect(res.body.items).toMatchObject([{ name: 'Released elsewhere', in_released_version: false }]);
    });

    it('should always be false for a feature branch, even when the app has a current version using the data source', async () => {
      const { admin, organizationId, dataSource } = await setup('dependents-released-feature');
      const feature = await saveEntity(WorkspaceBranch, {
        organizationId,
        name: 'feature-released',
        isDefault: false,
      } as WorkspaceBranch);
      await seedUse(dataSource, admin.user, { name: 'Released on feature', released: true, branchId: feature.id });

      const res = await dependents(admin.cookie, organizationId, dataSource.id, { branch_id: feature.id });

      expect(res.body.items).toMatchObject([{ name: 'Released on feature', in_released_version: false }]);
    });

    it('should be true when the current version on the default branch uses the data source', async () => {
      const { admin, organizationId, dataSource } = await setup('dependents-released-true');
      await seedUse(dataSource, admin.user, { name: 'Released use', released: true });

      const res = await dependents(admin.cookie, organizationId, dataSource.id);

      expect(res.body.items).toMatchObject([{ name: 'Released use', in_released_version: true }]);
    });
  });

  describe('GET /api/v2/data-sources/:id/dependents | Authorization and scoping', () => {
    it('should answer 404 for a data source of another workspace', async () => {
      const { dataSource } = await setup('dependents-tenant-owner');
      const other = await createAdmin(nestApp, uniqueEmail('dependents-tenant-other'));

      const res = await dependents(other.cookie, other.workspace.id, dataSource.id);

      expect(res.statusCode).toBe(404);
    });

    it('should answer 400 without SQL text for a malformed data source id', async () => {
      const { admin, organizationId } = await setup('dependents-bad-id');

      const res = await dependents(admin.cookie, organizationId, 'not-a-uuid');

      expect(res.statusCode).toBe(400);
      expect(res.body.message).not.toMatch(/uuid|select|22P02|syntax/i);
    });

    it('should answer 400 for a branch id of another workspace', async () => {
      const { admin, organizationId, dataSource } = await setup('dependents-foreign-branch');
      const other = await createAdmin(nestApp, uniqueEmail('dependents-foreign-branch-other'));
      const foreign = await resolveOrSeedDefaultBranch(other.workspace.id);

      const res = await dependents(admin.cookie, organizationId, dataSource.id, { branch_id: foreign.id });

      // the session strategy rejects a foreign branch before any route code runs
      expect(res.statusCode).toBe(400);
    });

    it('should answer 403 for an end user, including one in a group without data source delete', async () => {
      const { admin, organizationId, dataSource } = await setup('dependents-403');
      const endUser = await createEndUser(nestApp, uniqueEmail('dependents-enduser'), { workspace: admin.workspace });
      const group = await createGroupPermission(nestApp, {
        name: `viewers-${randomUUID()}`,
        organizationId,
        dataSourceDelete: false,
      });
      const groupEmail = uniqueEmail('dependents-grouped');
      await createUser(nestApp, { email: groupEmail, groups: ['end-user', group.name], organization: admin.workspace });
      const grouped = await login(nestApp, groupEmail, 'password');

      const asEndUser = await dependents(endUser.cookie, organizationId, dataSource.id);
      const asGrouped = await dependents(grouped.tokenCookie, organizationId, dataSource.id);

      expect(asEndUser.statusCode).toBe(403);
      expect(asGrouped.statusCode).toBe(403);
    });

    it('should answer 200 for a builder, who holds data source delete by default', async () => {
      const { admin, organizationId, dataSource } = await setup('dependents-builder');
      const builder = await createBuilder(nestApp, uniqueEmail('dependents-builder'), { workspace: admin.workspace });

      const res = await dependents(builder.cookie, organizationId, dataSource.id);

      expect(res.statusCode).toBe(200);
    });

    it('should answer 404 for a branch id that is not a branch', async () => {
      const { admin, organizationId, dataSource } = await setup('dependents-unknown-branch');

      const res = await dependents(admin.cookie, organizationId, dataSource.id, { branch_id: randomUUID() });

      expect(res.statusCode).toBe(404);
    });

    it('should answer 400 for a page above 100000', async () => {
      const { admin, organizationId, dataSource } = await setup('dependents-page-cap');

      const res = await dependents(admin.cookie, organizationId, dataSource.id, { page: '99999999999999999999' });

      expect(res.statusCode).toBe(400);
    });

    it('should answer 401 without a session', async () => {
      const { dataSource } = await setup('dependents-401');

      const res = await request(nestApp.getHttpServer()).get(`/api/v2/data-sources/${dataSource.id}/dependents`);

      expect(res.statusCode).toBe(401);
    });

    it('should answer 400 for an unknown type or a page_size above 50', async () => {
      const { admin, organizationId, dataSource } = await setup('dependents-400');

      for (const query of [{ type: 'dashboard' }, { page_size: 51 }]) {
        const res = await dependents(admin.cookie, organizationId, dataSource.id, query);
        expect(res.statusCode).toBe(400);
      }
    });
  });

  describe('GET /api/v2/data-sources/:id/dependents | Parity with DELETE /api/data-sources/:id', () => {
    async function featureBranchUse(prefix: string) {
      const ctx = await setup(prefix);
      const feature = await saveEntity(WorkspaceBranch, {
        organizationId: ctx.organizationId,
        name: 'feature-parity',
        isDefault: false,
      } as WorkspaceBranch);
      await seedUse(ctx.dataSource, ctx.admin.user, { name: 'Feature use', branchId: feature.id });
      return { ...ctx, feature };
    }

    it('should block a delete on the feature branch exactly when dependents on that branch are not empty', async () => {
      const { admin, organizationId, dataSource, feature } = await featureBranchUse('parity-feature');

      const listed = await dependents(admin.cookie, organizationId, dataSource.id, { branch_id: feature.id });
      const deleted = await deleteDataSource(admin.cookie, organizationId, dataSource.id, feature.id);

      expect(listed.body.summary.total).toBe(1);
      expect(deleted.statusCode).toBe(400);
      expect(deleted.body).toMatchObject({ message: "Datasource can't be deleted, queries are in use" });
    });

    it('should allow a delete on the default branch exactly when dependents on that branch are empty', async () => {
      const { admin, organizationId, dataSource, defaultBranch } = await featureBranchUse('parity-default');

      const listed = await dependents(admin.cookie, organizationId, dataSource.id, { branch_id: defaultBranch.id });
      const deleted = await deleteDataSource(admin.cookie, organizationId, dataSource.id, defaultBranch.id);

      expect(listed.body.summary.total).toBe(0);
      expect(deleted.statusCode).toBe(200);
    });

    it('should block a delete without a branch exactly when dependents with scope=all are not empty', async () => {
      const { admin, organizationId, dataSource } = await featureBranchUse('parity-all-used');

      const listed = await dependents(admin.cookie, organizationId, dataSource.id, { scope: 'all' });
      const deleted = await deleteDataSource(admin.cookie, organizationId, dataSource.id);

      expect(listed.body.summary.total).toBe(1);
      expect(deleted.statusCode).toBe(400);
      expect(deleted.body).toMatchObject({ message: "Datasource can't be deleted, queries are in use" });
    });

    it('should allow a delete without a branch when dependents with scope=all are empty', async () => {
      const { admin, organizationId, dataSource } = await setup('parity-all-unused');

      const listed = await dependents(admin.cookie, organizationId, dataSource.id, { scope: 'all' });
      const deleted = await deleteDataSource(admin.cookie, organizationId, dataSource.id);

      expect(listed.body.summary.total).toBe(0);
      expect(deleted.statusCode).toBe(200);
    });
  });
});
