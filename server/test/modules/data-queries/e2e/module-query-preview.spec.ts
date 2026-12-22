import * as request from 'supertest';
import { INestApplication } from '@nestjs/common';
import {
  initTestApp,
  closeTestApp,
  createUser,
  login,
  createAppWithDependencies,
  createApplication,
  createApplicationVersion,
  createDataSource,
  createDataQuery,
  markVersionAsReleased,
  grantAppPermission,
  findEntityOrFail,
  saveEntity,
  updateEntity,
} from 'test-helper';
import { App } from 'src/entities/app.entity';
import { Component } from 'src/entities/component.entity';
import { GroupPermissions } from 'src/entities/group_permissions.entity';
import { DataQueriesUtilService } from '@modules/data-queries/util.service';

/**
 * A module has no end-user permissions of its own: its queries run through an app that embeds it. That holds for
 * the viewer run route and for previews of an app version or environment, which use the builder run route.
 *
 * @group platform
 */
describe('Module query run by an end user of the host app', () => {
  let app: INestApplication;
  let runQuery: jest.SpyInstance;
  let organizationId: string;
  let adminUser: any;
  let cookie: string[];

  const seed = async (name: string, { granted, isPublic = false }: { granted: boolean; isPublic?: boolean }) => {
    const host = await createAppWithDependencies(app, adminUser, {
      name: `${name}-host`,
      dsName: `${name}-host-ds`,
      isAppPublic: isPublic,
    });
    await markVersionAsReleased(host.application.id, host.appVersion.id);
    const moduleApp = await createApplication(app, { name: `${name}-module`, type: 'module', user: adminUser } as any);
    await updateEntity(App, moduleApp.id, { co_relation_id: moduleApp.id } as any);
    const moduleVersion = await createApplicationVersion(app, moduleApp as App & { organizationId: string });
    await markVersionAsReleased(moduleApp.id, moduleVersion.id);
    const dataSource = await createDataSource(app, {
      appVersion: moduleVersion,
      name: `${name}-module-ds`,
      kind: 'restapi',
    } as any);
    const query = await createDataQuery(app, { dataSource, appVersion: moduleVersion, options: {} } as any);
    const embedIn = (pageId: string) =>
      saveEntity(Component, {
        pageId,
        name: 'moduleViewer1',
        type: 'ModuleViewer',
        properties: { moduleAppId: { value: moduleApp.id }, moduleVersionId: { value: '' } },
        styles: {},
        validation: {},
      } as any);
    if (granted) {
      const group = await findEntityOrFail(GroupPermissions, { name: 'end-user', organizationId } as any);
      await grantAppPermission(app, host.application, group.id, { read: true, update: false, delete: false });
    }
    return { host, moduleVersion, query, embedIn, environmentId: host.appEnvironments[0].id };
  };

  const send = (path: string) =>
    request(app.getHttpServer())
      .post(path)
      .set('tj-workspace-id', organizationId)
      .set('Cookie', cookie)
      .send({ resolvedOptions: {} });
  const viewerRun = (s: Awaited<ReturnType<typeof seed>>) => send(`/api/data-queries/${s.query.id}/run`);
  const previewRun = (s: Awaited<ReturnType<typeof seed>>) =>
    send(`/api/data-queries/${s.query.id}/versions/${s.moduleVersion.id}/run/${s.environmentId}`);

  beforeAll(async () => {
    ({ app } = await initTestApp());
    const admin = await createUser(app, { email: 'module-preview-admin@tooljet.io', groups: ['all_users', 'admin'] });
    organizationId = admin.organization.id;
    adminUser = admin.user;
    await createUser(app, {
      email: 'module-preview-end-user@tooljet.io',
      groups: ['end-user'],
      organization: admin.organization,
    });
    cookie = (await login(app, 'module-preview-end-user@tooljet.io')).tokenCookie;
  });

  beforeEach(() => {
    runQuery = jest
      .spyOn(DataQueriesUtilService.prototype, 'runQuery')
      .mockResolvedValue({ status: 'ok', data: [] } as never);
  });

  afterEach(() => jest.restoreAllMocks());

  afterAll(async () => {
    await closeTestApp(app);
  }, 60_000);

  it('runs on both routes when the released host version embeds the module', async () => {
    const s = await seed('released', { granted: true });
    await s.embedIn(s.host.appVersion.homePageId);

    expect((await viewerRun(s)).statusCode).toBe(201);
    expect((await previewRun(s)).statusCode).toBe(201);
    expect(runQuery).toHaveBeenCalledTimes(2);
  });

  it('runs on the preview route when only an unreleased host version embeds the module', async () => {
    const s = await seed('unreleased', { granted: true });
    const next = await createApplicationVersion(app, s.host.application);
    await s.embedIn(next.homePageId);

    expect((await previewRun(s)).statusCode).toBe(201);
  });

  it('is refused on the preview route without access to the host app, even when the host is public', async () => {
    const s = await seed('no-grant', { granted: false, isPublic: true });
    await s.embedIn(s.host.appVersion.homePageId);

    expect((await previewRun(s)).statusCode).toBe(403);
    expect(runQuery).not.toHaveBeenCalled();
  });

  it('is refused on the preview route when no host version embeds the module', async () => {
    const s = await seed('not-embedded', { granted: true });

    expect((await previewRun(s)).statusCode).toBe(403);
    expect(runQuery).not.toHaveBeenCalled();
  });
});
