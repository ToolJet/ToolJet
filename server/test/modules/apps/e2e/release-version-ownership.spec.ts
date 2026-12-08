/**
 * Releasing points apps.current_version_id at a version. Both routes that do it - PUT /apps/:id/release
 * and the generic PUT /apps/:id with current_version_id - authorize the route's app, so the version must
 * belong to that app, and setting it must need the release permission the dedicated route needs.
 *
 * @group platform
 */
import * as request from 'supertest';
import { INestApplication } from '@nestjs/common';
import {
  createApplication,
  createApplicationVersion,
  createUser,
  findEntityOrFail,
  getAllEnvironments,
  initTestApp,
  closeTestApp,
  login,
  updateEntity,
} from 'test-helper';
import { App } from 'src/entities/app.entity';
import { AppVersion } from 'src/entities/app_version.entity';
import { GroupPermissions } from 'src/entities/group_permissions.entity';

describe('AppsController | release version ownership', () => {
  let app: INestApplication;
  let workspaceId: string;
  let adminCookie: string[];
  let builderCookie: string[];
  let ownApp: App;
  let ownVersion: AppVersion;
  let otherVersion: AppVersion;

  beforeAll(async () => {
    ({ app } = await initTestApp());

    const admin = await createUser(app, { email: 'release-admin@tooljet.io', groups: ['all_users', 'admin'] });
    workspaceId = admin.organization.id;
    await createUser(app, {
      email: 'release-builder@tooljet.io',
      groups: ['all_users', 'builder'],
      organization: admin.organization,
    });

    ownApp = await createApplication(app, { user: admin.user, name: 'own app' });
    // createApplication seeds the workspace environments; a version must be on production to be released.
    const production = (await getAllEnvironments(app, workspaceId)).find((environment) => environment.isDefault);
    ownVersion = await createApplicationVersion(app, ownApp, { currentEnvironmentId: production.id });
    const otherApp = await createApplication(app, { user: admin.user, name: 'someone else app' });
    otherVersion = await createApplicationVersion(app, otherApp, {
      name: 'private draft',
      currentEnvironmentId: production.id,
    });

    ({ tokenCookie: adminCookie } = await login(app, 'release-admin@tooljet.io'));
    ({ tokenCookie: builderCookie } = await login(app, 'release-builder@tooljet.io'));
  });

  afterAll(async () => {
    await closeTestApp(app);
  }, 60_000);

  const put = (path: string, cookie: string[], body: object) =>
    request(app.getHttpServer()).put(path).set('tj-workspace-id', workspaceId).set('Cookie', cookie).send(body);

  const releasedVersionId = async () => (await findEntityOrFail(App, { id: ownApp.id })).currentVersionId;

  describe('PUT /api/apps/:id/release | another app version', () => {
    it("should refuse to release another app's version", async () => {
      const response = await put(`/api/apps/${ownApp.id}/release`, adminCookie, {
        versionToBeReleased: otherVersion.id,
      });

      expect(response.statusCode).toBe(404);
      expect(await releasedVersionId()).toBeNull();
    });

    it("should release the app's own version", async () => {
      const response = await put(`/api/apps/${ownApp.id}/release`, adminCookie, { versionToBeReleased: ownVersion.id });

      expect(response.statusCode).toBe(200);
      expect(await releasedVersionId()).toBe(ownVersion.id);
    });
  });

  describe('PUT /api/apps/:id | current_version_id', () => {
    it("should refuse to set another app's version as current", async () => {
      const before = await releasedVersionId();

      const response = await put(`/api/apps/${ownApp.id}`, adminCookie, {
        app: { current_version_id: otherVersion.id },
      });

      expect(response.statusCode).toBe(404);
      expect(await releasedVersionId()).toBe(before);
    });

    it('should refuse a builder without the release permission', async () => {
      const builderGroup = await findEntityOrFail(GroupPermissions, { organizationId: workspaceId, name: 'builder' });
      await updateEntity(GroupPermissions, builderGroup.id, { appRelease: false });

      const response = await put(`/api/apps/${ownApp.id}`, builderCookie, {
        app: { current_version_id: ownVersion.id },
      });

      expect(response.statusCode).toBe(403);
    });

    it('should still let that builder edit other app settings', async () => {
      const response = await put(`/api/apps/${ownApp.id}`, builderCookie, { app: { is_maintenance_on: false } });

      expect(response.statusCode).toBe(200);
    });
  });
});
