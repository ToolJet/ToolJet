import { INestApplication } from '@nestjs/common';
import * as request from 'supertest';
import {
  closeTestApp,
  createAdmin,
  createEndUser,
  initTestApp,
  seedDashboardDataSource,
  resolveOrSeedDefaultBranch,
  seedDataSourceActivity,
} from 'test-helper';

/** @group platform */
describe('DataSourcesDashboardController | sort and filter', () => {
  let nestApp: INestApplication;
  let admin: Awaited<ReturnType<typeof createAdmin>>;
  beforeAll(async () => {
    ({ app: nestApp } = await initTestApp());
    admin = await createAdmin(nestApp, 'sort-sources@tooljet.io');
  });
  afterAll(() => closeTestApp(nestApp), 60000);
  const get = (path: string, cookie = admin.cookie) =>
    request(nestApp.getHttpServer())
      .get('/api/v2/data-sources' + path)
      .set('Cookie', cookie)
      .set('tj-workspace-id', admin.workspace.id);

  it('should list distinct visible kinds only and reject last_modified for end users', async () => {
    const viewer = await createEndUser(nestApp, 'sort-sources-viewer@tooljet.io', { workspace: admin.workspace });
    for (const name of ['One', 'Two'])
      await seedDashboardDataSource(nestApp, { organizationId: admin.workspace.id, name, kind: 'mysql' });
    await get('/kinds').expect(200, { kinds: ['mysql'] });
    await get('/kinds', viewer.cookie).expect(200, { kinds: [] });
    await get('?sort=last_modified', viewer.cookie).expect(400);
  });

  it('should order by the latest edit for last_modified', async () => {
    const organizationId = admin.workspace.id;
    const branch = await resolveOrSeedDefaultBranch(organizationId);
    for (const [name, date] of [
      ['Alpha', '2026-01-01'],
      ['Beta', '2026-02-01'],
    ]) {
      const { dataSource } = await seedDashboardDataSource(nestApp, { organizationId, name });
      await seedDataSourceActivity(nestApp, {
        dataSourceId: dataSource.id,
        branchId: branch.id,
        userId: admin.user.id,
        lastEditedAt: new Date(date),
      });
    }
    expect((await get('?sort=last_modified')).body.items).toMatchObject([{ name: 'Beta' }, { name: 'Alpha' }]);
  });

  it('should combine kinds with search and apply filters to sorted pins', async () => {
    const organizationId = admin.workspace.id;
    const ids: string[] = [];
    for (const [name, kind] of [
      ['Report A', 'mysql'],
      ['Report B', 'postgresql'],
      ['Report C', 'restapi'],
    ])
      ids.push((await seedDashboardDataSource(nestApp, { organizationId, name, kind })).dataSource.id);
    const [a, b, c] = ids;
    expect((await get('?kind=mysql,postgresql&search=Report&sort=name_desc')).body).toMatchObject({
      total: 2,
      items: [{ id: b }, { id: a }],
    });
    for (const id of [c, a])
      await request(nestApp.getHttpServer())
        .post('/api/v2/data-sources/pins')
        .set('Cookie', admin.cookie)
        .set('tj-workspace-id', organizationId)
        .send({ resource_type: 'data_source', resource_ids: [id], sort: 'name_asc' })
        .expect(204);
    expect((await get('?sort=name_desc')).body.items).toMatchObject([{ id: a }, { id: c }, { id: b }]);
    expect((await get('?kind=mysql&kind=postgresql')).body).toMatchObject({
      total: 2,
      counts: { pinned: 1, data_sources: 1 },
      items: [{ id: a }, { id: b }],
    });
  });
});
