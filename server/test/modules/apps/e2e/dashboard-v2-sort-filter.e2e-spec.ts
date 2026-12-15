import { INestApplication } from '@nestjs/common';
import * as request from 'supertest';
import { AppVersion } from '@entities/app_version.entity';
import {
  closeTestApp,
  createAdmin,
  createEndUser,
  createFolder,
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
    expect((await list({ sort: 'name_desc' })).body.items).toMatchObject(ids.map((id) => ({ id, pinned: true })));
  });

  // Workflows are not listed here: in CE `GET /v2/apps?type=workflow` fails in permission resolution before sort or filter apply.
  it.each(['front-end', 'module'])('should sort %s by branch version modification time', async (type) => {
    const { user } = admin;
    const first = await seedDashboardApp(nestApp, { user, name: 'Alpha', type });
    const second = await seedDashboardApp(nestApp, { user, name: 'Beta', type });
    await updateEntity(AppVersion, second.version.id, { updatedAt: new Date(Date.now() + 60000) });
    expect((await list({ type, sort: 'last_modified' })).body.items).toMatchObject([
      { id: second.app.id },
      { id: first.app.id },
    ]);
  });

  it('should reject unsupported choices and last_modified for end users', async () => {
    const viewer = await createEndUser(nestApp, 'sort-app-viewer@tooljet.io', { workspace: admin.workspace });
    await list({ sort: 'last_modified' }, viewer.cookie).expect(400);
    await list({ sort: 'constructor' }).expect(400);
    await list({ filter: 'released,bad' }).expect(400);
  });
});
