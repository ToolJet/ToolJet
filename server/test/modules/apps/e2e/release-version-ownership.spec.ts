import * as request from 'supertest';
import { INestApplication } from '@nestjs/common';
import {
  initTestApp,
  closeTestApp,
  createAdmin,
  createApplication,
  createApplicationVersion,
  getAllEnvironments,
  findEntity,
} from 'test-helper';
import { App } from '@entities/app.entity';
import { AppVersion } from '@entities/app_version.entity';

/**
 * Releasing sets an app's current version to one of that app's own versions only.
 *
 * @group platform
 */
describe('AppsController | releasing a version', () => {
  let nestApp: INestApplication;
  let workspaceId: string;
  let cookie: string[];
  let host: App;
  let hostVersion: AppVersion;
  let foreignVersion: AppVersion;

  const send = (req: request.Test) => req.set('tj-workspace-id', workspaceId).set('Cookie', cookie);
  const releasedVersionOf = async (appId: string) => (await findEntity(App, { id: appId })).currentVersionId;

  beforeAll(async () => {
    ({ app: nestApp } = await initTestApp());
    const admin = await createAdmin(nestApp, 'release-ownership@tooljet.io');
    cookie = admin.cookie;
    workspaceId = admin.workspace.id;

    host = await createApplication(nestApp, { name: 'release ownership host', user: admin.user });
    // createApplication seeds the workspace's environments.
    const environments = await getAllEnvironments(nestApp, workspaceId);
    const production = environments.find((env) => env.isDefault);
    const development = environments.find((env) => !env.isDefault);
    hostVersion = await createApplicationVersion(nestApp, host, { currentEnvironmentId: production.id });

    // Off production, so the settings route's release would also promote it (CE promotes on release).
    const other = await createApplication(nestApp, { name: 'release ownership other', user: admin.user });
    foreignVersion = await createApplicationVersion(nestApp, other, { currentEnvironmentId: development.id });
  });

  afterAll(async () => {
    await closeTestApp(nestApp);
  }, 60000);

  describe('PUT /api/apps/:id/release | Release a version', () => {
    it("should refuse another app's version, and leave the app unreleased", async () => {
      const res = await send(
        request(nestApp.getHttpServer())
          .put(`/api/apps/${host.id}/release`)
          .send({ versionToBeReleased: foreignVersion.id })
      );

      expect(res.status).toBe(404);
      expect(await releasedVersionOf(host.id)).toBeNull();
    });

    it("should release one of the app's own versions", async () => {
      const res = await send(
        request(nestApp.getHttpServer())
          .put(`/api/apps/${host.id}/release`)
          .send({ versionToBeReleased: hostVersion.id })
      );

      expect(res.status).toBe(200);
      expect(await releasedVersionOf(host.id)).toBe(hostVersion.id);
    });
  });

  describe('PUT /api/apps/:id | Update app settings', () => {
    it("should refuse another app's version as current_version_id, and change neither app nor version", async () => {
      const res = await send(
        request(nestApp.getHttpServer())
          .put(`/api/apps/${host.id}`)
          .send({ app: { current_version_id: foreignVersion.id } })
      );

      expect(res.status).toBe(404);
      expect(await releasedVersionOf(host.id)).toBeNull();
      expect(await findEntity(AppVersion, { id: foreignVersion.id })).toMatchObject({
        currentEnvironmentId: foreignVersion.currentEnvironmentId,
      });
    });

    it("should release one of the app's own versions as current_version_id", async () => {
      const res = await send(
        request(nestApp.getHttpServer())
          .put(`/api/apps/${host.id}`)
          .send({ app: { current_version_id: hostVersion.id } })
      );

      expect(res.status).toBe(200);
      expect(await releasedVersionOf(host.id)).toBe(hostVersion.id);
    });
  });
});
