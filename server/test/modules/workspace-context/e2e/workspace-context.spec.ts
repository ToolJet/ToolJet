import { INestApplication } from '@nestjs/common';
import * as request from 'supertest';
import { closeTestApp, createAdmin, createBuilder, createEndUser, initTestApp, TestUser } from 'test-helper';

/**
 * @group platform
 */
describe('WorkspaceContextController', () => {
  let app: INestApplication;
  let admin: TestUser;

  const getInventory = (user: TestUser, resource: string) =>
    request(app.getHttpServer())
      .get(`/api/workspace-context/${resource}`)
      .set('Cookie', user.cookie)
      .set('tj-workspace-id', user.workspace.id);

  beforeAll(async () => {
    ({ app } = await initTestApp());
    admin = await createAdmin(app, 'context-admin@tooljet.io');
  });

  afterAll(async () => {
    await closeTestApp(app);
  }, 60000);

  describe('GET /api/workspace-context/:resource | Workspace inventory', () => {
    it.each(['apps', 'queries', 'datasources'])('should list %s for a workspace admin', async (resource) => {
      await getInventory(admin, resource).expect(200);
    });

    it('should list apps for a builder', async () => {
      const builder = await createBuilder(app, 'context-builder@tooljet.io', { workspace: admin.workspace });

      await getInventory(builder, 'apps').expect(200);
    });

    it.each(['apps', 'queries', 'datasources'])('should refuse %s to an end user with 403', async (resource) => {
      const endUser = await createEndUser(app, `context-end-user-${resource}@tooljet.io`, {
        workspace: admin.workspace,
      });

      await getInventory(endUser, resource).expect(403);
    });
  });
});
