import { INestApplication } from '@nestjs/common';
import * as request from 'supertest';
import { PostgresQueryRunner } from 'typeorm/driver/postgres/PostgresQueryRunner';
import { App } from '@entities/app.entity';
import { AppVersion, AppVersionStatus, AppVersionType } from '@entities/app_version.entity';
import { WorkspaceBranch } from '@entities/workspace_branch.entity';
import { WorkspaceBanList } from '@entities/workspace_ban_list.entity';
import { AbilityService } from '@modules/ability/interfaces/IService';
import { MODULES } from '@modules/app/constants/modules';
import { APP_TYPES } from '@modules/apps/constants';
import { GitSyncConfigsUtilService } from '@modules/git-sync-configs/util.service';
import {
  initTestApp,
  closeTestApp,
  createAdmin,
  createBuilder,
  createEndUser,
  createFolder,
  findEntityOrFail,
  resolveOrSeedDefaultBranch,
  saveEntity,
  seedActivity,
  seedDashboardApp,
  seedPin,
  updateEntity,
} from 'test-helper';

const list = (nestApp: INestApplication, cookie: string[], workspaceId: string, query: Record<string, unknown>) =>
  request(nestApp.getHttpServer())
    .get('/api/v2/apps')
    .query(query)
    .set('Cookie', cookie)
    .set('tj-workspace-id', workspaceId);

/** @group platform */
describe('DashboardAppsController', () => {
  let nestApp: INestApplication;

  beforeAll(async () => {
    ({ app: nestApp } = await initTestApp());
  });

  afterAll(async () => {
    await closeTestApp(nestApp);
  }, 60_000);

  describe('GET /api/v2/apps | Root list', () => {
    it('should reject unauthenticated requests', async () => {
      await request(nestApp.getHttpServer()).get('/api/v2/apps').query({ type: 'front-end' }).expect(401);
    });

    it('should reject invalid page, type and filters with 400', async () => {
      const admin = await createAdmin(nestApp, 'dash-list-400@tooljet.io');
      for (const query of [
        { type: 'front-end', page: 0 },
        { type: 'front-end', page_size: 51 },
        {},
        { type: 'unknown' },
        { type: ['front-end', 'module'] },
        { type: 'front-end', filter: 'bad' },
        { type: 'workflow', filter: 'public' },
      ]) {
        expect((await list(nestApp, admin.cookie, admin.workspace.id, query)).statusCode).toBe(400);
      }
    });

    it.each([
      [APP_TYPES.FRONT_END, MODULES.APP, MODULES.FOLDER],
      [APP_TYPES.MODULE, MODULES.MODULES, MODULES.MODULE_FOLDER],
      [APP_TYPES.WORKFLOW, MODULES.WORKFLOWS, MODULES.WORKFLOW_FOLDER],
    ])('should resolve the matching permission pair once per %s request', async (type, appResource, folderResource) => {
      const admin = await createAdmin(nestApp, `dash-permission-${type}@tooljet.io`);
      const builder = await createBuilder(nestApp, `dash-permission-builder-${type}@tooljet.io`, {
        workspace: admin.workspace,
      });
      const folder = await createFolder(nestApp, { name: 'Report folder', type, organizationId: admin.workspace.id });
      const adminApp = await seedDashboardApp(nestApp, { user: admin.user, name: 'Admin Report', type, folder });
      const builderApp = await seedDashboardApp(nestApp, { user: builder.user, name: 'Builder Report', type, folder });
      const { app: otherType } = await seedDashboardApp(nestApp, {
        user: admin.user,
        name: 'Other Report',
        type: type === APP_TYPES.FRONT_END ? APP_TYPES.MODULE : APP_TYPES.FRONT_END,
      });
      const spy = jest.spyOn(nestApp.get(AbilityService), 'resourceActionsPermission');
      try {
        for (const [caller, ownApp] of [
          [admin, adminApp.app],
          [builder, builderApp.app],
        ] as const) {
          spy.mockClear();
          const result = await list(nestApp, caller.cookie, admin.workspace.id, { type, search: 'Report' }).expect(200);
          if (type === APP_TYPES.WORKFLOW) {
            expect(result.body).toMatchObject({ items: [], total: 0 });
          } else {
            expect(result.body.items).toEqual(expect.arrayContaining([expect.objectContaining({ id: ownApp.id })]));
            expect(result.body.items).not.toEqual(
              expect.arrayContaining([expect.objectContaining({ id: otherType.id })])
            );
          }
          expect(spy).toHaveBeenCalledTimes(1);
          expect(spy).toHaveBeenCalledWith(expect.objectContaining({ id: caller.user.id }), {
            organizationId: admin.workspace.id,
            resources: [{ resource: appResource }, { resource: folderResource }],
          });
        }
      } finally {
        spy.mockRestore();
      }
    });

    it('should hide workflow folders and pins when the edition has no workflow permissions', async () => {
      const admin = await createAdmin(nestApp, 'dash-workflow-permissions@tooljet.io');
      const folder = await createFolder(nestApp, {
        name: 'Hidden',
        type: APP_TYPES.WORKFLOW,
        organizationId: admin.workspace.id,
      });
      const branch = await resolveOrSeedDefaultBranch(admin.workspace.id);
      const { app } = await seedDashboardApp(nestApp, {
        user: admin.user,
        name: 'Hidden',
        type: APP_TYPES.WORKFLOW,
        folder,
      });
      await seedPin(admin.user, { appId: app.id, branchId: branch.id, position: 0 });
      await seedPin(admin.user, { folderId: folder.id, branchId: branch.id, position: 1 });
      const result = await list(nestApp, admin.cookie, admin.workspace.id, { type: APP_TYPES.WORKFLOW }).expect(200);
      expect(result.body).toMatchObject({ items: [], total: 0, counts: { pinned: 0, folders: 0, apps: 0 } });
      await list(nestApp, admin.cookie, admin.workspace.id, { type: APP_TYPES.WORKFLOW, folder_id: folder.id }).expect(
        404
      );
    });

    it('should preserve the workspace ban check for the dashboard list', async () => {
      const admin = await createAdmin(nestApp, 'dash-workspace-ban@tooljet.io');
      await saveEntity(WorkspaceBanList, { organizationId: admin.workspace.id } as WorkspaceBanList);
      await list(nestApp, admin.cookie, admin.workspace.id, { type: APP_TYPES.FRONT_END }).expect(403);
    });

    it('should fetch rows and totals together with a fixed number of enrichment reads', async () => {
      const admin = await createAdmin(nestApp, 'dash-list-query-count@tooljet.io');
      for (let i = 0; i < 10; i++) {
        await seedDashboardApp(nestApp, { user: admin.user, name: `Batch ${i}`, released: true });
      }
      const executions = jest.spyOn(PostgresQueryRunner.prototype, 'query');
      try {
        const measure = async (pageSize: number) => {
          executions.mockClear();
          const res = await list(nestApp, admin.cookie, admin.workspace.id, {
            type: 'front-end',
            page_size: pageSize,
          }).expect(200);
          expect(res.body.items).toHaveLength(pageSize);
          expect(res.body.total).toBe(10);
          const sql = executions.mock.calls.map(([query]) => query);
          // Ownership and visibility only need IDs. Sorting or hydrating these workspace-wide reads is expensive.
          const idReads = sql.filter((query) => /^SELECT .* FROM "apps" /i.test(query));
          expect(idReads).toHaveLength(2);
          for (const query of idReads) {
            expect(query).toMatch(/^SELECT "[^"]+"\."id" AS "id" FROM/i);
            expect(query).not.toMatch(/ORDER BY/i);
          }
          // Both listing and counting need the version and membership tables. They must share a single statement.
          expect(sql.filter((query) => /\bapp_versions\b/i.test(query) && /\bfolder_apps\b/i.test(query))).toHaveLength(
            1
          );
          return sql.filter((query) => /FROM "?(app_versions|users|folders)"? /i.test(query)).length;
        };
        const one = await measure(1);
        expect(await measure(10)).toBe(one);
      } finally {
        executions.mockRestore();
      }
    });

    it('should return folders first, then stray apps, in the documented shape for a builder', async () => {
      const admin = await createAdmin(nestApp, 'dash-list-shape@tooljet.io');
      const folder = await createFolder(nestApp, { name: 'Sales', organizationId: admin.workspace.id });
      const { app: inFolder } = await seedDashboardApp(nestApp, { user: admin.user, name: 'In folder', folder });
      const { app: stray } = await seedDashboardApp(nestApp, { user: admin.user, name: 'Stray', released: true });

      const res = await list(nestApp, admin.cookie, admin.workspace.id, { type: 'front-end' });

      expect(res.statusCode).toBe(200);
      expect(res.body).not.toHaveProperty('pinned');
      expect(res.body).toMatchObject({
        page: 1,
        page_size: 50,
        total: 2,
        counts: { pinned: 0, folders: 1, apps: 1 },
        folder: null,
        items: [
          {
            kind: 'folder',
            id: folder.id,
            name: 'Sales',
            app_count: 1,
            last_modified_at: expect.any(String),
            modified_by: null,
            owner: null, // createFolder leaves created_by unset
            pinned: false,
            actions: { rename: true, delete: true, pin: true },
          },
          {
            kind: 'app',
            id: stray.id,
            name: 'Stray',
            slug: expect.any(String),
            folder: null,
            released_version: expect.any(String),
            last_modified_at: expect.any(String),
            modified_by: null,
            owner: { id: admin.user.id, name: expect.any(String) },
            pinned: false,
            actions: { launch: { enabled: true, reason: null }, edit: true, delete: true, pin: true },
            created_at: expect.any(String),
            git: null,
          },
        ],
      });
      expect(res.body.items.map((i: { id: string }) => i.id)).not.toContain(inFolder.id);
      expect(res.body.items[1]).not.toHaveProperty('is_public');
      expect(res.body.items[0]).not.toHaveProperty('git');
    });

    it('should return git-sync state per app when git-sync is on, and no Launch for a stub', async () => {
      const admin = await createAdmin(nestApp, 'dash-list-git@tooljet.io');
      const branch = await resolveOrSeedDefaultBranch(admin.workspace.id);
      const { app: synced } = await seedDashboardApp(nestApp, { user: admin.user, name: 'Synced' });
      const { app: stub } = await seedDashboardApp(nestApp, { user: admin.user, name: 'Stub' });
      const syncedVersion = await findEntityOrFail(AppVersion, { appId: synced.id });
      await updateEntity(AppVersion, syncedVersion.id, {
        isSynced: true,
        status: AppVersionStatus.DRAFT,
        versionType: AppVersionType.VERSION,
      });
      const stubVersion = await findEntityOrFail(AppVersion, { appId: stub.id });
      await updateEntity(AppVersion, stubVersion.id, { isStub: true, isSynced: false });
      const { app: mixed } = await seedDashboardApp(nestApp, { user: admin.user, name: 'Real name' });
      const realVersion = await findEntityOrFail(AppVersion, { appId: mixed.id });
      const newerStub = await saveEntity(AppVersion, {
        ...realVersion,
        id: undefined,
        name: 'stub-row',
        slug: `${realVersion.slug}-stub`,
        appName: 'Stub name',
        isStub: true,
      } as AppVersion);
      await updateEntity(AppVersion, newerStub.id, { updatedAt: new Date(Date.now() + 60_000) });
      const spy = jest.spyOn(GitSyncConfigsUtilService.prototype, 'getDetails').mockResolvedValue({
        isEnabled: true,
        isMultiBranchingEnabled: false,
        options: { type: null, defaultBranch: { id: branch.id, name: branch.name }, isBranchingEnabled: false },
        orgGit: null,
      } as any);
      try {
        const res = await list(nestApp, admin.cookie, admin.workspace.id, { type: 'front-end' });
        // Supplying a manager keeps the branch read out of a separate transaction.
        expect(spy).toHaveBeenCalledWith(admin.workspace.id, undefined, { manager: expect.anything() });
        const byId = new Map(res.body.items.map((i: { id: string }) => [i.id, i]));
        expect(byId.get(synced.id)).toMatchObject({
          git: { synced: true, version_synced: true, stub: false, push_version_id: syncedVersion.id },
        });
        expect(byId.get(stub.id)).toMatchObject({
          git: { synced: false, version_synced: false, stub: true },
          actions: { launch: null },
        });
        expect(byId.get(mixed.id)).toMatchObject({ name: 'Real name', git: { stub: false } });
      } finally {
        spy.mockRestore();
      }
    });

    it('should order a builder’s rows by their own last view, untouched rows last by name', async () => {
      const admin = await createAdmin(nestApp, 'dash-list-order@tooljet.io');
      const branch = await resolveOrSeedDefaultBranch(admin.workspace.id);
      const { app: a } = await seedDashboardApp(nestApp, { user: admin.user, name: 'A untouched' });
      const { app: b } = await seedDashboardApp(nestApp, { user: admin.user, name: 'B old edit' });
      const { app: c } = await seedDashboardApp(nestApp, { user: admin.user, name: 'C new edit' });
      await seedActivity(admin.user.id, b.id, branch.id, {
        lastViewedAt: new Date('2026-09-01'),
        lastEditedAt: new Date('2026-01-01'),
      });
      await seedActivity(admin.user.id, c.id, branch.id, {
        lastViewedAt: new Date('2026-07-01'),
        lastEditedAt: new Date('2026-06-01'),
      });

      const res = await list(nestApp, admin.cookie, admin.workspace.id, { type: 'front-end' });

      expect(res.body.items.map((i: { id: string }) => i.id)).toEqual([b.id, c.id, a.id]);
      expect(res.body.items[0]).toMatchObject({ modified_by: { id: admin.user.id } });
      expect(res.body.items[2]).toMatchObject({ modified_by: null });
    });

    it('end user gets no modules', async () => {
      const admin = await createAdmin(nestApp, 'dash-list-eu-mod-admin@tooljet.io');
      const endUser = await createEndUser(nestApp, 'dash-list-eu-mod@tooljet.io', { workspace: admin.workspace });
      await seedDashboardApp(nestApp, { user: admin.user, name: 'Mod', type: APP_TYPES.MODULE, released: true });

      const res = await list(nestApp, endUser.cookie, admin.workspace.id, { type: 'module' });

      expect(res.body).toMatchObject({ items: [], total: 0 });
    });

    it('should put pins first in items by position, flat with folder refs, counted only in counts.pinned', async () => {
      const admin = await createAdmin(nestApp, 'dash-list-pins@tooljet.io');
      const branch = await resolveOrSeedDefaultBranch(admin.workspace.id);
      const folder = await createFolder(nestApp, { name: 'Pinned folder', organizationId: admin.workspace.id });
      const { app: nested } = await seedDashboardApp(nestApp, { user: admin.user, name: 'Nested pinned', folder });
      const { app: strayPinned } = await seedDashboardApp(nestApp, { user: admin.user, name: 'Stray pinned' });
      await seedDashboardApp(nestApp, { user: admin.user, name: 'Unpinned' });
      await seedPin(admin.user, { appId: strayPinned.id, branchId: branch.id, position: 0 });
      await seedPin(admin.user, { folderId: folder.id, branchId: branch.id, position: 1 });
      await seedPin(admin.user, { appId: nested.id, branchId: branch.id, position: 2 });

      const page1 = await list(nestApp, admin.cookie, admin.workspace.id, { type: 'front-end' });
      const page2 = await list(nestApp, admin.cookie, admin.workspace.id, { type: 'front-end', page: 2 });

      expect(page1.body).not.toHaveProperty('pinned');
      expect(page1.body).toMatchObject({
        total: 4,
        counts: { pinned: 3, folders: 0, apps: 1 },
        items: [
          { kind: 'app', id: strayPinned.id, folder: null, pinned: true },
          { kind: 'folder', id: folder.id, pinned: true },
          { kind: 'app', id: nested.id, folder: { id: folder.id, name: 'Pinned folder' }, pinned: true },
          { kind: 'app', name: 'Unpinned', pinned: false },
        ],
      });
      expect(page1.body.items).toHaveLength(4);
      expect(page2.body).toMatchObject({ items: [], total: 4, page: 2, counts: { pinned: 3, folders: 0, apps: 1 } });
    });

    it('should page pins and unpinned rows as one list without gap or overlap', async () => {
      const admin = await createAdmin(nestApp, 'dash-list-paging@tooljet.io');
      const branch = await resolveOrSeedDefaultBranch(admin.workspace.id);
      const apps: App[] = [];
      for (let i = 0; i < 6; i++) apps.push((await seedDashboardApp(nestApp, { user: admin.user, name: `P${i}` })).app);
      await seedPin(admin.user, { appId: apps[5].id, branchId: branch.id, position: 0 });

      const ids = async (page: number) =>
        (
          await list(nestApp, admin.cookie, admin.workspace.id, { type: 'front-end', page, page_size: 3 })
        ).body.items.map((i: { id: string }) => i.id);
      const [p1, p2, p3] = [await ids(1), await ids(2), await ids(3)];

      expect(p1).toEqual([apps[5].id, apps[0].id, apps[1].id]);
      expect(p2).toEqual([apps[2].id, apps[3].id, apps[4].id]);
      expect(p3).toEqual([]);
    });

    it('should spill pins past page_size onto page 2, ahead of unpinned rows', async () => {
      const admin = await createAdmin(nestApp, 'dash-list-pin-spill@tooljet.io');
      const branch = await resolveOrSeedDefaultBranch(admin.workspace.id);
      const apps: App[] = [];
      for (let i = 0; i < 6; i++) apps.push((await seedDashboardApp(nestApp, { user: admin.user, name: `S${i}` })).app);
      for (const [position, i] of [3, 2, 1, 0].entries()) {
        await seedPin(admin.user, { appId: apps[i].id, branchId: branch.id, position });
      }

      const page = (n: number) =>
        list(nestApp, admin.cookie, admin.workspace.id, { type: 'front-end', page: n, page_size: 3 });
      const [p1, p2] = [await page(1), await page(2)];
      const ids = (res: { body: { items: { id: string }[] } }) => res.body.items.map((i) => i.id);

      expect(ids(p1)).toEqual([apps[3].id, apps[2].id, apps[1].id]);
      expect(p1.body.items.every((i: { pinned: boolean }) => i.pinned)).toBe(true);
      expect(ids(p2)).toEqual([apps[0].id, apps[4].id, apps[5].id]);
      expect(p2.body.items.map((i: { pinned: boolean }) => i.pinned)).toEqual([true, false, false]);
      expect(p2.body).toMatchObject({ total: 6, counts: { pinned: 4, folders: 0, apps: 2 } });
    });

    it('should continue from the last folder to the first app across a page break', async () => {
      const admin = await createAdmin(nestApp, 'dash-list-folder-break@tooljet.io');
      const fa = await createFolder(nestApp, { name: 'FA', organizationId: admin.workspace.id });
      const fb = await createFolder(nestApp, { name: 'FB', organizationId: admin.workspace.id });
      await seedDashboardApp(nestApp, { user: admin.user, name: 'In FA', folder: fa });
      await seedDashboardApp(nestApp, { user: admin.user, name: 'In FB', folder: fb });
      const { app: a } = await seedDashboardApp(nestApp, { user: admin.user, name: 'A stray' });
      const { app: b } = await seedDashboardApp(nestApp, { user: admin.user, name: 'B stray' });

      const page = (n: number) =>
        list(nestApp, admin.cookie, admin.workspace.id, { type: 'front-end', page: n, page_size: 3 });
      const [p1, p2] = [await page(1), await page(2)];
      const ids = (res: { body: { items: { id: string }[] } }) => res.body.items.map((i) => i.id);

      expect(ids(p1)).toEqual([fa.id, fb.id, a.id]);
      expect(ids(p2)).toEqual([b.id]);
      expect(p2.body).toMatchObject({ total: 4, counts: { pinned: 0, folders: 2, apps: 2 } });
    });

    it('should hide apps with no version row on the requested branch, including their pins', async () => {
      const admin = await createAdmin(nestApp, 'dash-list-branch@tooljet.io');
      const main = await resolveOrSeedDefaultBranch(admin.workspace.id);
      const feature = await saveEntity(WorkspaceBranch, {
        organizationId: admin.workspace.id,
        name: 'feature-x',
      } as WorkspaceBranch);
      const { app: featureOnly } = await seedDashboardApp(nestApp, {
        user: admin.user,
        name: 'Feature only',
        branchId: feature.id,
      });
      await seedPin(admin.user, { appId: featureOnly.id, branchId: main.id, position: 0 });

      const onMain = await list(nestApp, admin.cookie, admin.workspace.id, { type: 'front-end' });
      const onFeature = await list(nestApp, admin.cookie, admin.workspace.id, {
        type: 'front-end',
        branch_id: feature.id,
      });

      expect(onMain.body).toMatchObject({ items: [], total: 0, counts: { pinned: 0, folders: 0, apps: 0 } });
      expect(onFeature.body.items.map((i: { id: string }) => i.id)).toEqual([featureOnly.id]);
    });

    it('should flag unreleased and maintenance apps in actions.launch', async () => {
      const admin = await createAdmin(nestApp, 'dash-list-launch@tooljet.io');
      const { app: draft } = await seedDashboardApp(nestApp, { user: admin.user, name: 'L draft' });
      const { app: down } = await seedDashboardApp(nestApp, { user: admin.user, name: 'L maint', released: true });
      await updateEntity(App, down.id, { isMaintenanceOn: true });

      const res = await list(nestApp, admin.cookie, admin.workspace.id, { type: 'front-end' });
      const byId = new Map(res.body.items.map((i: { id: string }) => [i.id, i]));

      expect(byId.get(draft.id)).toMatchObject({ actions: { launch: { enabled: false, reason: 'not_released' } } });
      expect(byId.get(down.id)).toMatchObject({ actions: { launch: { enabled: false, reason: 'maintenance' } } });
    });
  });

  describe('GET /api/v2/apps?folder_id | Folder contents', () => {
    it('should page a folder’s visible apps with offset pages and return the folder ref', async () => {
      const admin = await createAdmin(nestApp, 'dash-folder-page@tooljet.io');
      const folder = await createFolder(nestApp, { name: 'HR', organizationId: admin.workspace.id });
      for (let i = 0; i < 3; i++) await seedDashboardApp(nestApp, { user: admin.user, name: `HR${i}`, folder });
      await seedDashboardApp(nestApp, { user: admin.user, name: 'Outside' });

      const p1 = await list(nestApp, admin.cookie, admin.workspace.id, {
        type: 'front-end',
        folder_id: folder.id,
        page_size: 2,
      });
      const p2 = await list(nestApp, admin.cookie, admin.workspace.id, {
        type: 'front-end',
        folder_id: folder.id,
        page_size: 2,
        page: 2,
      });

      expect(p1.body).toMatchObject({
        total: 3,
        counts: { pinned: 0, folders: 0, apps: 3 },
        folder: { id: folder.id, name: 'HR' },
        items: [
          { kind: 'app', folder: { id: folder.id, name: 'HR' } },
          { kind: 'app', folder: { id: folder.id, name: 'HR' } },
        ],
      });
      expect(p2.body.items).toHaveLength(1);
      const pastEnd = await list(nestApp, admin.cookie, admin.workspace.id, {
        type: 'front-end',
        folder_id: folder.id,
        page_size: 2,
        page: 3,
      });
      expect(pastEnd.body).toMatchObject({
        items: [],
        folder: { id: folder.id, name: 'HR' },
        total: 3,
        counts: p1.body.counts,
      });
    });

    it('should put the folder’s pinned apps first by position, counted only in counts.pinned', async () => {
      const admin = await createAdmin(nestApp, 'dash-folder-pins@tooljet.io');
      const branch = await resolveOrSeedDefaultBranch(admin.workspace.id);
      const folder = await createFolder(nestApp, { name: 'Ops', organizationId: admin.workspace.id });
      const apps: App[] = [];
      for (let i = 0; i < 3; i++)
        apps.push((await seedDashboardApp(nestApp, { user: admin.user, name: `Ops${i}`, folder })).app);
      await seedPin(admin.user, { appId: apps[2].id, branchId: branch.id, position: 0 });
      await seedPin(admin.user, { appId: apps[1].id, branchId: branch.id, position: 1 });

      const p1 = await list(nestApp, admin.cookie, admin.workspace.id, {
        type: 'front-end',
        folder_id: folder.id,
        page_size: 2,
      });
      const p2 = await list(nestApp, admin.cookie, admin.workspace.id, {
        type: 'front-end',
        folder_id: folder.id,
        page_size: 2,
        page: 2,
      });

      expect(p1.body).toMatchObject({
        total: 3,
        counts: { pinned: 2, folders: 0, apps: 1 },
        items: [
          { id: apps[2].id, pinned: true },
          { id: apps[1].id, pinned: true },
        ],
      });
      expect(p2.body.items).toMatchObject([{ id: apps[0].id, pinned: false }]);
    });

    it('should 404 for a folder the user cannot see', async () => {
      const admin = await createAdmin(nestApp, 'dash-folder-404-admin@tooljet.io');
      const endUser = await createEndUser(nestApp, 'dash-folder-404@tooljet.io', { workspace: admin.workspace });
      const folder = await createFolder(nestApp, { name: 'Drafts', organizationId: admin.workspace.id });
      await seedDashboardApp(nestApp, { user: admin.user, name: 'Draft', folder });

      const res = await list(nestApp, endUser.cookie, admin.workspace.id, {
        type: 'front-end',
        folder_id: folder.id,
      });

      expect(res.statusCode).toBe(404);
    });

    it('should 404 for another workspace’s folder', async () => {
      const owner = await createAdmin(nestApp, 'dash-folder-xws-owner@tooljet.io');
      const outsider = await createAdmin(nestApp, 'dash-folder-xws-outsider@tooljet.io');
      const folder = await createFolder(nestApp, { name: 'Private', organizationId: owner.workspace.id });
      await seedDashboardApp(nestApp, { user: owner.user, name: 'Secret', folder });

      const res = await list(nestApp, outsider.cookie, outsider.workspace.id, {
        type: 'front-end',
        folder_id: folder.id,
      });

      expect(res.statusCode).toBe(404);
    });
  });

  describe('GET /api/v2/apps?search | Search', () => {
    it('should return pinned matches first, then name-matched folders, then matched apps grouped by folder, strays last', async () => {
      const admin = await createAdmin(nestApp, 'dash-search@tooljet.io');
      const branch = await resolveOrSeedDefaultBranch(admin.workspace.id);
      const matchFolder = await createFolder(nestApp, { name: 'Report hub', organizationId: admin.workspace.id });
      const other = await createFolder(nestApp, { name: 'Misc', organizationId: admin.workspace.id });
      const { app: inOther } = await seedDashboardApp(nestApp, { user: admin.user, name: 'Report A', folder: other });
      const { app: stray } = await seedDashboardApp(nestApp, { user: admin.user, name: 'report stray' });
      await seedDashboardApp(nestApp, { user: admin.user, name: 'Unrelated' });
      await seedPin(admin.user, { appId: stray.id, branchId: branch.id, position: 0 });

      const res = await list(nestApp, admin.cookie, admin.workspace.id, { type: 'front-end', search: '  report ' });

      expect(res.body).not.toHaveProperty('pinned');
      expect(res.body).toMatchObject({
        total: 3,
        counts: { pinned: 1, folders: 1, apps: 1 },
        items: [
          { kind: 'app', id: stray.id, folder: null, pinned: true },
          { kind: 'folder', id: matchFolder.id, pinned: false },
          { kind: 'app', id: inOther.id, folder: { id: other.id, name: 'Misc' }, pinned: false },
        ],
      });
      expect(res.body.items).toHaveLength(3);
    });

    it('should treat % and _ as literal characters', async () => {
      const admin = await createAdmin(nestApp, 'dash-search-meta@tooljet.io');
      const { app: literal } = await seedDashboardApp(nestApp, { user: admin.user, name: 'Q1 50% off' });
      await seedDashboardApp(nestApp, { user: admin.user, name: 'Q1 500 off' });

      const res = await list(nestApp, admin.cookie, admin.workspace.id, { type: 'front-end', search: '50%' });

      expect(res.body.items.map((i: { id: string }) => i.id)).toEqual([literal.id]);
    });

    it('should ignore folder_id when search is set (search is workspace-wide)', async () => {
      const admin = await createAdmin(nestApp, 'dash-search-folder@tooljet.io');
      const folder = await createFolder(nestApp, { name: 'Ops', organizationId: admin.workspace.id });
      await seedDashboardApp(nestApp, { user: admin.user, name: 'Ops tracker', folder });
      await seedDashboardApp(nestApp, { user: admin.user, name: 'Root tracker' });

      const plain = await list(nestApp, admin.cookie, admin.workspace.id, { type: 'front-end', search: 'tracker' });
      const withFolder = await list(nestApp, admin.cookie, admin.workspace.id, {
        type: 'front-end',
        folder_id: folder.id,
        search: 'tracker',
      });

      expect(withFolder.body).toMatchObject({ total: 2, folder: null });
      expect(withFolder.body).toEqual(plain.body);
    });

    it('should not leak hidden folders or unreleased apps to end users', async () => {
      const admin = await createAdmin(nestApp, 'dash-search-enduser-admin@tooljet.io');
      const endUser = await createEndUser(nestApp, 'dash-search-enduser@tooljet.io', { workspace: admin.workspace });
      const folder = await createFolder(nestApp, { name: 'Drafts', organizationId: admin.workspace.id });
      await seedDashboardApp(nestApp, { user: admin.user, name: 'Drafts board', folder });

      const res = await list(nestApp, endUser.cookie, admin.workspace.id, { type: 'front-end', search: 'drafts' });

      expect(res.body).toMatchObject({ total: 0, counts: { pinned: 0, folders: 0, apps: 0 }, items: [] });
    });

    it('should group matched apps by folder, most recently active folder first, unfoldered apps last', async () => {
      const admin = await createAdmin(nestApp, 'dash-search-groups@tooljet.io');
      const branch = await resolveOrSeedDefaultBranch(admin.workspace.id);
      const older = await createFolder(nestApp, { name: 'Older', organizationId: admin.workspace.id });
      const newer = await createFolder(nestApp, { name: 'Newer', organizationId: admin.workspace.id });
      const { app: inOlder } = await seedDashboardApp(nestApp, {
        user: admin.user,
        name: 'Report older',
        folder: older,
      });
      const { app: inNewer } = await seedDashboardApp(nestApp, {
        user: admin.user,
        name: 'Report newer',
        folder: newer,
      });
      const { app: stray } = await seedDashboardApp(nestApp, { user: admin.user, name: 'Report stray' });
      await seedActivity(admin.user.id, stray.id, branch.id, { lastViewedAt: new Date('2026-09-01') });
      await seedActivity(admin.user.id, inNewer.id, branch.id, { lastViewedAt: new Date('2026-06-01') });
      await seedActivity(admin.user.id, inOlder.id, branch.id, { lastViewedAt: new Date('2026-01-01') });

      const res = await list(nestApp, admin.cookie, admin.workspace.id, { type: 'front-end', search: 'report' });

      expect(res.body.items.map((i: { id: string }) => i.id)).toEqual([inNewer.id, inOlder.id, stray.id]);
    });

    it('should page search results without gap or overlap', async () => {
      const admin = await createAdmin(nestApp, 'dash-search-paging@tooljet.io');
      const apps: App[] = [];
      for (let i = 0; i < 4; i++)
        apps.push((await seedDashboardApp(nestApp, { user: admin.user, name: `Find ${i}` })).app);
      await seedDashboardApp(nestApp, { user: admin.user, name: 'Other' });

      const page = (n: number) =>
        list(nestApp, admin.cookie, admin.workspace.id, { type: 'front-end', search: 'find', page: n, page_size: 3 });
      const [p1, p2] = [await page(1), await page(2)];
      const ids = (res: { body: { items: { id: string }[] } }) => res.body.items.map((i) => i.id);

      expect(ids(p1)).toHaveLength(3);
      expect(ids(p2)).toHaveLength(1);
      expect([...ids(p1), ...ids(p2)].sort()).toEqual(apps.map((app) => app.id).sort());
      expect(p2.body).toMatchObject({ total: 4, page: 2 });
      expect((await page(3)).body).toMatchObject({ total: 4, page: 3, items: [], counts: p1.body.counts });
    });
  });
});
