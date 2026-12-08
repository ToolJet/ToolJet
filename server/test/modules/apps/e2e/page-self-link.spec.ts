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
 * An "Add ToolJet app" nav item cannot link to the app it sits in: creating one with the
 * app's own target, or switching an existing one to it, is refused.
 *
 * @group platform
 */
describe('nav item linking to its own app', () => {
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
    const admin = await createUser(app, { email: 'self-link-admin@tooljet.io', groups: ['all_users', 'admin'] });
    ({ tokenCookie: cookie } = await login(app, 'self-link-admin@tooljet.io'));
    workspaceId = admin.user.defaultOrganizationId;

    host = await createApplication(app, { name: 'Self link host', user: admin.user });
    const other = await createApplication(app, { name: 'Self link other', user: admin.user });
    host.co_relation_id = 'a9c0b6d1-1a2b-4c3d-8e5f-a6b7c8d9e0f1';
    otherCorelationId = randomUUID();
    await updateEntity(App, host.id, { co_relation_id: host.co_relation_id });
    await updateEntity(App, other.id, { co_relation_id: otherCorelationId });

    const version = await createApplicationVersion(app, host);
    // Only a draft version can be edited.
    await updateEntity(AppVersion, version.id, { status: AppVersionStatus.DRAFT });
    versionId = version.id;
  });

  afterAll(async () => {
    await closeTestApp(app);
  });

  it.each(['lowercase', 'uppercase'])('refuses to create a link to the app itself with a %s UUID', async (casing) => {
    const target = casing === 'uppercase' ? host.co_relation_id.toUpperCase() : host.co_relation_id;
    const item = appNavItem(target);
    const response = await send(request(app.getHttpServer()).post(pagesUrl()).send(item));

    expect(response.statusCode).toBe(400);
    expect(await findEntities(Page, { where: { id: item.id } })).toHaveLength(0);
  });

  it('creates a link to another app', async () => {
    const response = await send(request(app.getHttpServer()).post(pagesUrl()).send(appNavItem(otherCorelationId)));

    expect(response.statusCode).toBe(201);
  });

  it.each(['lowercase', 'uppercase'])('refuses to point an existing link at itself with a %s UUID', async (casing) => {
    const item = appNavItem(otherCorelationId);
    await send(request(app.getHttpServer()).post(pagesUrl()).send(item));

    const response = await send(
      request(app.getHttpServer())
        .put(pagesUrl())
        .send({
          pageId: item.id,
          diff: {
            targetCorelationId: casing === 'uppercase' ? host.co_relation_id.toUpperCase() : host.co_relation_id,
          },
        })
    );

    expect(response.statusCode).toBe(400);
    const [saved] = await findEntities(Page, { where: { id: item.id } });
    expect(saved.targetCorelationId).toBe(otherCorelationId);
  });
});
