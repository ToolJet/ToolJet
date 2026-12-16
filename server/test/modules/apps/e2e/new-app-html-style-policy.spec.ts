import * as request from 'supertest';
import { INestApplication } from '@nestjs/common';
import {
  createUser,
  initTestApp,
  closeTestApp,
  createApplication,
  createApplicationVersion,
  ensureAppEnvironments,
  login,
  findEntityOrFail,
  updateEntity,
} from 'test-helper';
import { AppVersion, AppVersionStatus } from '@entities/app_version.entity';

/**
 * Apps created from now on carry `stripHtmlStyleTags: true` in their version's globalSettings, so the
 * App Builder renders their HTML content without <style> tags. Apps created before (no key) keep
 * their styles, and the flag cannot be turned off through the settings routes.
 */
/** @group platform */
describe('New app HTML style policy', () => {
  let nestApp: INestApplication;
  let orgId: string;
  let cookie: string[];
  let userId: string;

  beforeAll(async () => {
    ({ app: nestApp } = await initTestApp());
    const adminData = await createUser(nestApp, {
      email: 'html-style-admin@tooljet.io',
      groups: ['all_users', 'admin'],
    });
    orgId = adminData.organization.id;
    userId = adminData.user.id;
    await ensureAppEnvironments(nestApp, orgId);
    cookie = (await login(nestApp, 'html-style-admin@tooljet.io')).tokenCookie;
  });

  afterAll(async () => {
    await closeTestApp(nestApp);
  }, 60_000);

  const versionOf = async (appId: string) => findEntityOrFail(AppVersion, { appId } as never);

  const putSettings = (appId: string, versionId: string, globalSettings: object) =>
    request(nestApp.getHttpServer())
      .put(`/api/v2/apps/${appId}/versions/${versionId}/global_settings`)
      .set('tj-workspace-id', orgId)
      .set('Cookie', cookie)
      .send({ globalSettings });

  describe('POST /api/apps | new app', () => {
    it.each(['front-end', 'module'])('should save stripHtmlStyleTags: true on a new %s', async (type) => {
      const response = await request(nestApp.getHttpServer())
        .post('/api/apps')
        .set('tj-workspace-id', orgId)
        .set('Cookie', cookie)
        .send({ name: `Style policy ${type}`, type });

      expect(response.statusCode).toBe(201);
      expect((await versionOf(response.body.id)).globalSettings).toMatchObject({ stripHtmlStyleTags: true });
    });
  });

  describe('PUT /v2/apps/:id/versions/:versionId/global_settings | settings update', () => {
    it('should keep the flag on when the update tries to turn it off', async () => {
      const created = await request(nestApp.getHttpServer())
        .post('/api/apps')
        .set('tj-workspace-id', orgId)
        .set('Cookie', cookie)
        .send({ name: 'Style policy locked', type: 'front-end' })
        .expect(201);
      const version = await versionOf(created.body.id);
      await updateEntity(AppVersion, version.id, { status: AppVersionStatus.DRAFT });

      await putSettings(created.body.id, version.id, { stripHtmlStyleTags: false, appMode: 'dark' }).expect(200);

      expect((await versionOf(created.body.id)).globalSettings).toMatchObject({
        appMode: 'dark',
        stripHtmlStyleTags: true,
      });
    });

    it('should leave an older app (no flag) without it after a settings update', async () => {
      const app = await createApplication(nestApp, {
        name: 'Older app',
        user: { id: userId, organizationId: orgId },
      } as never);
      const version = await createApplicationVersion(nestApp, app as never);
      await updateEntity(AppVersion, version.id, { status: AppVersionStatus.DRAFT });

      await putSettings(app.id, version.id, { appMode: 'dark' }).expect(200);

      const saved = (await findEntityOrFail(AppVersion, { id: version.id } as never)).globalSettings;
      expect(saved).toMatchObject({ appMode: 'dark' });
      expect(saved).not.toHaveProperty('stripHtmlStyleTags');
    });
  });
});
