import { INestApplication } from '@nestjs/common';
import * as request from 'supertest';
import { DATA_SOURCE_FOLDER_TYPE } from '@modules/folders/constants';
import {
  closeTestApp,
  createAdmin,
  createFolder,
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

  // Edit times run opposite to both name orders, so a last_modified that fell back to a name order would fail.
  it('should order by the latest edit for last_modified', async () => {
    const organizationId = admin.workspace.id;
    const branch = await resolveOrSeedDefaultBranch(organizationId);
    for (const [name, date] of [
      ['Lm Beta', '2026-03-01'],
      ['Lm Gamma', '2026-02-01'],
      ['Lm Alpha', '2026-01-01'],
    ]) {
      const { dataSource } = await seedDashboardDataSource(nestApp, { organizationId, name });
      await seedDataSourceActivity(nestApp, {
        dataSourceId: dataSource.id,
        branchId: branch.id,
        userId: admin.user.id,
        lastEditedAt: new Date(date),
      });
    }
    const names = (await get('?sort=last_modified&search=Lm')).body.items.map((item: { name: string }) => item.name);
    expect(names).toEqual(['Lm Beta', 'Lm Gamma', 'Lm Alpha']);
  });

  it('should rank folder groups in search by the chosen sort', async () => {
    const organizationId = admin.workspace.id;
    const early = await createFolder(nestApp, {
      name: 'Search A group',
      type: DATA_SOURCE_FOLDER_TYPE,
      organizationId,
    });
    const late = await createFolder(nestApp, {
      name: 'Search Z group',
      type: DATA_SOURCE_FOLDER_TYPE,
      organizationId,
    });
    const inEarly = await seedDashboardDataSource(nestApp, { organizationId, name: 'Needle one', folder: early });
    const inLate = await seedDashboardDataSource(nestApp, { organizationId, name: 'Needle two', folder: late });
    const order = async (sort: string) =>
      (await get(`?search=Needle&sort=${sort}`)).body.items.map((item: { id: string }) => item.id);

    expect(await order('name_asc')).toEqual([inEarly.dataSource.id, inLate.dataSource.id]);
    expect(await order('name_desc')).toEqual([inLate.dataSource.id, inEarly.dataSource.id]);
  });

  it('should sink a folder the kind filter emptied below folders that still match', async () => {
    const organizationId = admin.workspace.id;
    const emptied = await createFolder(nestApp, {
      name: 'Sink emptied',
      type: DATA_SOURCE_FOLDER_TYPE,
      organizationId,
    });
    const matching = await createFolder(nestApp, {
      name: 'Sink matching',
      type: DATA_SOURCE_FOLDER_TYPE,
      organizationId,
    });
    await seedDashboardDataSource(nestApp, { organizationId, name: 'Sink rest', kind: 'restapi', folder: emptied });
    await seedDashboardDataSource(nestApp, { organizationId, name: 'Sink sql', kind: 'mysql', folder: matching });

    const names = (await get('?kind=mysql&sort=name_asc')).body.items
      .filter((item: { name: string }) => item.name.startsWith('Sink '))
      .map((item: { name: string }) => item.name);

    expect(names).toEqual(['Sink matching', 'Sink emptied']);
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
