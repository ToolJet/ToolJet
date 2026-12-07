/**
 * A component's co_relation_id is its identity across versions; comment pins anchor on it. The editor receives it
 * with the app definition, and a component save never changes it.
 *
 * @group platform
 */
import * as request from 'supertest';
import { INestApplication } from '@nestjs/common';
import { randomUUID } from 'crypto';
import {
  initTestApp,
  closeTestApp,
  createAdmin,
  createApplication,
  createApplicationVersion,
  getDefaultDataSource,
  updateEntity,
} from 'test-helper';
import { App } from '@entities/app.entity';
import { AppVersion, AppVersionStatus } from '@entities/app_version.entity';

describe('ComponentsController | component co_relation_id', () => {
  let nestApp: INestApplication;
  let workspaceId: string;
  let cookie: string[];
  let appId: string;
  let version: AppVersion;

  const asAdmin = (r: request.Test) => r.set('tj-workspace-id', workspaceId).set('Cookie', cookie);
  const http = () => request(nestApp.getHttpServer());
  const storedCoRelationId = async (id: string) =>
    (await getDefaultDataSource().manager.query('SELECT co_relation_id FROM components WHERE id = $1', [id]))[0]
      .co_relation_id as string;

  const buttonDiff = (id: string) => ({
    name: `button${id.slice(0, 4)}`,
    type: 'Button',
    layouts: { desktop: { top: 0, left: 0, width: 10, height: 40 } },
    properties: {},
    styles: {},
    general: {},
    generalStyles: {},
    validation: {},
    others: { showOnDesktop: { value: '{{true}}' }, showOnMobile: { value: '{{false}}' } },
    parent: null,
  });

  const createButton = async (id: string) =>
    asAdmin(
      http()
        .post(`/api/v2/apps/${appId}/versions/${version.id}/components`)
        .send({ is_user_switched_version: false, pageId: version.homePageId, diff: { [id]: buttonDiff(id) } })
    ).expect(201);

  beforeAll(async () => {
    ({ app: nestApp } = await initTestApp());
    const admin = await createAdmin(nestApp, 'co-relation-admin@tooljet.io');
    cookie = admin.cookie;
    workspaceId = admin.workspace.id;
    const app = await createApplication(nestApp, { name: 'Pins', user: admin.user });
    appId = app.id;
    version = await createApplicationVersion(nestApp, app as App & { organizationId: string }, { name: 'v1' });
    await updateEntity(AppVersion, version.id, { status: AppVersionStatus.DRAFT });
  });

  afterAll(async () => {
    await closeTestApp(nestApp);
  }, 60000);

  it('should return the co_relation_id of each created component', async () => {
    const id = randomUUID();
    const res = await createButton(id);

    expect(res.body).toEqual({ coRelationIds: { [id]: await storedCoRelationId(id) } });
  });

  it('should return the co_relation_id of each component a batch creates', async () => {
    const id = randomUUID();
    const res = await asAdmin(
      http()
        .put(`/api/v2/apps/${appId}/versions/${version.id}/components/batch`)
        .send({ diff: { create: { diff: { [id]: buttonDiff(id) }, pageId: version.homePageId }, events: [] } })
    ).expect(200);

    expect(res.body.coRelationIds).toEqual({ [id]: await storedCoRelationId(id) });
  });

  it('should send each component co_relation_id with the app definition', async () => {
    const id = randomUUID();
    await createButton(id);

    const res = await asAdmin(http().get(`/api/v2/apps/${appId}/versions/${version.id}`)).expect(200);

    const page = res.body.pages.find(({ id: pageId }) => pageId === version.homePageId);
    expect(page.components[id].component).toMatchObject({
      name: expect.any(String),
      co_relation_id: expect.any(String),
    });
    expect(page.components[id].component.co_relation_id).toBe(await storedCoRelationId(id));
  });

  it('should keep the co_relation_id when a save sends another one', async () => {
    const id = randomUUID();
    await createButton(id);
    const before = await storedCoRelationId(id);

    await asAdmin(
      http()
        .put(`/api/v2/apps/${appId}/versions/${version.id}/components`)
        .send({
          is_user_switched_version: false,
          pageId: version.homePageId,
          diff: { [id]: { component: { name: 'renamed', co_relation_id: randomUUID() } } },
        })
    ).expect(200);

    const [row] = await getDefaultDataSource().manager.query(
      'SELECT name, co_relation_id FROM components WHERE id = $1',
      [id]
    );
    expect(row).toEqual({ name: 'renamed', co_relation_id: before });
  });
});
