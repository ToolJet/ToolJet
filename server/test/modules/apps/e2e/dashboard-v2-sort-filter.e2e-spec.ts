import { INestApplication } from '@nestjs/common';
import * as request from 'supertest';
import { AppVersion } from '@entities/app_version.entity';
import { Folder } from '@entities/folder.entity';
import { PinnedItem } from '@entities/pinned_item.entity';
import { GitSyncConfigsUtilService } from '@modules/git-sync-configs/util.service';
import {
  closeTestApp,
  createAdmin,
  createEndUser,
  createFolder,
  findEntities,
  findEntity,
  initTestApp,
  resolveOrSeedDefaultBranch,
  seedDashboardApp,
  seedPin,
  updateEntity,
} from 'test-helper';

/** @group platform */
describe('DashboardAppsController | sort and filter', () => {
  let nestApp: INestApplication;
  let admin: Awaited<ReturnType<typeof createAdmin>>;
  beforeAll(async () => {
    ({ app: nestApp } = await initTestApp());
    admin = await createAdmin(nestApp, 'sort-apps@tooljet.io');
  });
  afterAll(() => closeTestApp(nestApp), 60000);
  const list = (query: Record<string, unknown>, cookie = admin.cookie) =>
    request(nestApp.getHttpServer())
      .get('/api/v2/apps')
      .query({ type: 'front-end', ...query })
      .set('Cookie', cookie)
      .set('tj-workspace-id', admin.workspace.id);

  it('should intersect filters before paging, including pins, and retain empty folders', async () => {
    const { user, workspace } = admin;
    const folder = await createFolder(nestApp, { name: 'Team', organizationId: workspace.id });
    const branch = await resolveOrSeedDefaultBranch(workspace.id);
    const hidden = await seedDashboardApp(nestApp, { user, name: 'Report private', folder, released: true });
    await updateEntity(AppVersion, hidden.version.id, { isPublic: false });
    await seedPin(user, { appId: hidden.app.id, branchId: branch.id, position: 0 });
    const shown = await seedDashboardApp(nestApp, { user, name: 'Report public', released: true });
    await updateEntity(AppVersion, shown.version.id, { isPublic: true });
    await seedDashboardApp(nestApp, { user, name: 'Report draft' });
    expect((await list({ filter: 'public,released', page_size: 1 })).body).toMatchObject({
      total: 2,
      counts: { pinned: 0, folders: 1, apps: 1 },
      items: [{ id: folder.id, app_count: 0 }],
    });
    expect((await list({ filter: ['released', 'private'], search: 'Report' })).body).toMatchObject({
      total: 1,
      items: [{ id: hidden.app.id, pinned: true }],
    });
    expect((await list({ filter: 'private,public', folder_id: folder.id })).body).toMatchObject({
      total: 0,
      items: [],
    });
  });

  it('should sort unpinned apps and insert a pin without reordering previous pins', async () => {
    const { user, workspace } = admin;
    const ids: string[] = [];
    for (const name of ['Alpha', 'Beta', 'Gamma']) ids.push((await seedDashboardApp(nestApp, { user, name })).app.id);
    const [a, b, c] = ids;
    expect((await list({ sort: 'name_desc' })).body.items).toMatchObject([{ id: c }, { id: b }, { id: a }]);
    const pin = (resource_ids: string[]) =>
      request(nestApp.getHttpServer())
        .post('/api/v2/pins')
        .set('Cookie', admin.cookie)
        .set('tj-workspace-id', workspace.id)
        .send({ resource_type: 'app', resource_ids, sort: 'name_asc' })
        .expect(204);
    await pin([c, a]);
    await pin([b]);
    // Stored positions are the proof: list order alone can fall back to id order when positions tie.
    const stored = await findEntities(PinnedItem, { where: { userId: user.id } });
    const position = (id: string) => stored.find((pinned) => pinned.appId === id)?.position;
    expect([position(a), position(b), position(c)]).toEqual([0, 1, 2]);
  });

  it('should refuse a last_modified pin sort from an end user, and not pin', async () => {
    const viewer = await createEndUser(nestApp, 'sort-pin-viewer@tooljet.io', { workspace: admin.workspace });
    const { app } = await seedDashboardApp(nestApp, { user: admin.user, name: 'Viewer pin', released: true });
    await request(nestApp.getHttpServer())
      .post('/api/v2/pins')
      .set('Cookie', viewer.cookie)
      .set('tj-workspace-id', admin.workspace.id)
      .send({ resource_type: 'app', resource_ids: [app.id], sort: 'last_modified' })
      .expect(400);
    expect(await findEntity(PinnedItem, { appId: app.id })).toBeNull();
  });

  // Workflows are not listed here: in CE `GET /v2/apps?type=workflow` fails in permission resolution before sort or filter apply.
  // The edit times run opposite to both name orders, so a last_modified that fell back to a name order would fail.
  it.each(['front-end', 'module'])('should sort %s by branch version modification time', async (type) => {
    const { user } = admin;
    const minutes = { Beta: 3, Gamma: 2, Alpha: 1 };
    const ids: Record<string, string> = {};
    for (const [name, offset] of Object.entries(minutes)) {
      const seeded = await seedDashboardApp(nestApp, { user, name, type });
      ids[name] = seeded.app.id;
      await updateEntity(AppVersion, seeded.version.id, { updatedAt: new Date(Date.now() + offset * 600000) });
    }
    expect((await list({ type, sort: 'last_modified' })).body.items.slice(0, 3)).toMatchObject([
      { id: ids.Beta },
      { id: ids.Gamma },
      { id: ids.Alpha },
    ]);
  });

  it('should rank folder groups in search by the chosen sort', async () => {
    const { user, workspace } = admin;
    const early = await createFolder(nestApp, { name: 'Search A group', organizationId: workspace.id });
    const late = await createFolder(nestApp, { name: 'Search Z group', organizationId: workspace.id });
    const inEarly = await seedDashboardApp(nestApp, { user, name: 'Needle one', folder: early });
    const inLate = await seedDashboardApp(nestApp, { user, name: 'Needle two', folder: late });
    const order = async (sort: string) =>
      (await list({ search: 'Needle', sort })).body.items.map((item: { id: string }) => item.id);

    expect(await order('name_asc')).toEqual([inEarly.app.id, inLate.app.id]);
    expect(await order('name_desc')).toEqual([inLate.app.id, inEarly.app.id]);
  });

  describe('folder delete gating under a filter', () => {
    const folderEntry = async (id: string, filter?: string) =>
      (await list(filter ? { filter } : {})).body.items.find((item: { id: string }) => item.id === id);

    it('should still block deleting a folder whose apps a filter hides, while git sync is on', async () => {
      const { user, workspace } = admin;
      const branch = await resolveOrSeedDefaultBranch(workspace.id);
      const folder = await createFolder(nestApp, { name: 'Gated', organizationId: workspace.id });
      await seedDashboardApp(nestApp, { user, name: 'Gated draft', folder });
      const spy = jest.spyOn(GitSyncConfigsUtilService.prototype, 'getDetails').mockResolvedValue({
        isEnabled: true,
        isMultiBranchingEnabled: false,
        options: { type: null, defaultBranch: { id: branch.id, name: branch.name }, isBranchingEnabled: false },
        orgGit: null,
      } as never);
      try {
        // `released` hides the only app, so the filtered count is 0 but the folder is not empty.
        expect(await folderEntry(folder.id, 'released')).toMatchObject({ app_count: 0, actions: { delete: false } });
        expect(await folderEntry(folder.id)).toMatchObject({ app_count: 1, actions: { delete: false } });
      } finally {
        spy.mockRestore();
      }
    });

    it('should allow deleting an empty folder while git sync is on', async () => {
      const { workspace } = admin;
      const branch = await resolveOrSeedDefaultBranch(workspace.id);
      const folder = await createFolder(nestApp, { name: 'Gated empty', organizationId: workspace.id });
      const spy = jest.spyOn(GitSyncConfigsUtilService.prototype, 'getDetails').mockResolvedValue({
        isEnabled: true,
        isMultiBranchingEnabled: false,
        options: { type: null, defaultBranch: { id: branch.id, name: branch.name }, isBranchingEnabled: false },
        orgGit: null,
      } as never);
      try {
        expect(await folderEntry(folder.id, 'released')).toMatchObject({ actions: { delete: true } });
      } finally {
        spy.mockRestore();
      }
    });
  });

  it('should sink a folder the filter emptied below folders that still match, under the time sorts', async () => {
    const { user, workspace } = admin;
    const emptied = await createFolder(nestApp, { name: 'Sink emptied', organizationId: workspace.id });
    const matching = await createFolder(nestApp, { name: 'Sink matching', organizationId: workspace.id });
    await seedDashboardApp(nestApp, { user, name: 'Sink draft', folder: emptied });
    await seedDashboardApp(nestApp, { user, name: 'Sink released', folder: matching, released: true });
    // The emptied folder is the newest by its own edit time, so only the sink rule keeps it last.
    await updateEntity(Folder, emptied.id, { updatedAt: new Date(Date.now() + 3600000) });

    for (const sort of ['recent_activity', 'last_modified']) {
      const items = (await list({ filter: 'released', sort })).body.items;
      const names = items
        .filter((item: { name: string }) => item.name.startsWith('Sink '))
        .map((item: { name: string }) => item.name);
      expect(names).toEqual(['Sink matching', 'Sink emptied']);
    }
  });

  it('should reject public and private filters for workflows, which are never public', async () => {
    await list({ type: 'workflow', filter: 'public' }).expect(400);
    await list({ type: 'workflow', filter: 'released,private' }).expect(400);
  });

  it('should reject unsupported choices and last_modified for end users', async () => {
    const viewer = await createEndUser(nestApp, 'sort-app-viewer@tooljet.io', { workspace: admin.workspace });
    await list({ sort: 'last_modified' }, viewer.cookie).expect(400);
    await list({ sort: 'constructor' }).expect(400);
    await list({ filter: 'released,bad' }).expect(400);
  });
});
