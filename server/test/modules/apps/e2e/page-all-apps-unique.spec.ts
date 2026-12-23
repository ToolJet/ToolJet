import * as request from 'supertest';
import { INestApplication } from '@nestjs/common';
import { randomUUID } from 'crypto';
import {
  initTestApp,
  closeTestApp,
  createUser,
  login,
  createApplication,
  createApplicationVersion,
  updateEntity,
  findEntities,
} from 'test-helper';
import { App } from 'src/entities/app.entity';
import { Page } from 'src/entities/page.entity';
import { AppVersion, AppVersionStatus } from 'src/entities/app_version.entity';

/**
 * All released apps is a singleton within each app version.
 *
 * @group platform
 */
describe('All released apps navigation uniqueness', () => {
  let app: INestApplication;
  let host: App;
  let versionId: string;
  let otherCorelationId: string;
  let cookie: string[];
  let workspaceId: string;

  const pagesUrl = () => `/api/v2/apps/${host.id}/versions/${versionId}/pages`;
  const send = (req: request.Test) => req.set('tj-workspace-id', workspaceId).set('Cookie', cookie);

  const appNavItem = (targetCorelationId: string) => ({
    id: randomUUID(),
    name: 'Link',
    handle: `link-${randomUUID().slice(0, 8)}`,
    index: 5,
    type: 'app',
    openIn: 'same_tab',
    targetCorelationId,
  });

  beforeAll(async () => {
    ({ app } = await initTestApp());
    const admin = await createUser(app, { email: 'all-apps-unique-admin@tooljet.io', groups: ['all_users', 'admin'] });
    ({ tokenCookie: cookie } = await login(app, 'all-apps-unique-admin@tooljet.io'));
    workspaceId = admin.user.defaultOrganizationId;

    host = await createApplication(app, { name: 'All apps unique host', user: admin.user });
    const other = await createApplication(app, { name: 'All apps unique other', user: admin.user });
    otherCorelationId = randomUUID();
    await updateEntity(App, other.id, { co_relation_id: otherCorelationId });

    const version = await createApplicationVersion(app, host);
    // Only a draft version can be edited.
    await updateEntity(AppVersion, version.id, { status: AppVersionStatus.DRAFT });
    versionId = version.id;
  });

  afterAll(async () => {
    await closeTestApp(app);
  });

  const allAppsItem = () => ({ ...appNavItem(otherCorelationId), type: 'all_apps' });
  const create = (item: ReturnType<typeof allAppsItem>) =>
    send(request(app.getHttpServer()).post(pagesUrl()).send(item));
  const update = (id: string, diff: Record<string, unknown>) =>
    send(request(app.getHttpServer()).put(pagesUrl()).send({ pageId: id, diff }));

  it('rejects a second collection and leaves the first unchanged', async () => {
    const first = allAppsItem();
    expect((await create(first)).statusCode).toBe(201);
    const second = allAppsItem();
    const response = await create(second);
    expect(response.statusCode).toBe(400);
    expect(response.body.message).toBe('Only one All released apps navigation item is allowed per app version');
    expect(await findEntities(Page, { where: { appVersionId: versionId, type: 'all_apps' } })).toHaveLength(1);
    expect(await findEntities(Page, { where: { id: second.id } })).toHaveLength(0);
  });

  it('rejects changing another item to a collection', async () => {
    await create(allAppsItem());
    const single = appNavItem(otherCorelationId);
    expect((await create(single)).statusCode).toBe(201);
    expect((await update(single.id, { type: 'all_apps' })).statusCode).toBe(400);
    const [saved] = await findEntities(Page, { where: { id: single.id } });
    expect(saved.type).toBe('app');
  });

  it('allows editing the existing collection and selecting its current scope', async () => {
    const item = allAppsItem();
    await create(item);
    expect((await update(item.id, { type: 'all_apps' })).statusCode).toBe(200);
    expect((await update(item.id, { name: 'My apps' })).statusCode).toBe(200);
    expect((await update(item.id, { groupByFolder: true })).statusCode).toBe(200);
  });

  it('allows a replacement after switching the existing collection to single app', async () => {
    const item = allAppsItem();
    await create(item);
    expect((await update(item.id, { type: 'app' })).statusCode).toBe(200);
    expect((await create(allAppsItem())).statusCode).toBe(201);
  });

  it('rejects cloning the collection', async () => {
    const item = allAppsItem();
    await create(item);
    const response = await send(request(app.getHttpServer()).post(`${pagesUrl()}/${item.id}/clone`));
    expect(response.statusCode).toBe(400);
    expect(await findEntities(Page, { where: { appVersionId: versionId, type: 'all_apps' } })).toHaveLength(1);
  });

  it('allows a replacement after deleting the collection', async () => {
    const item = allAppsItem();
    await create(item);
    expect((await send(request(app.getHttpServer()).delete(pagesUrl()).send({ pageId: item.id }))).statusCode).toBe(
      200
    );
    expect((await create(allAppsItem())).statusCode).toBe(201);
  });

  it('allows a collection in a separate version of the same app', async () => {
    await create(allAppsItem());
    const otherVersion = await createApplicationVersion(app, host);
    await updateEntity(AppVersion, otherVersion.id, { status: AppVersionStatus.DRAFT });
    const response = await send(
      request(app.getHttpServer()).post(`/api/v2/apps/${host.id}/versions/${otherVersion.id}/pages`).send(allAppsItem())
    );
    expect(response.statusCode).toBe(201);
  });
});
