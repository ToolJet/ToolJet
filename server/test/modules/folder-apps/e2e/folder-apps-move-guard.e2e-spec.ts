import { INestApplication } from '@nestjs/common';
import * as request from 'supertest';
import { Folder } from '@entities/folder.entity';
import { APP_TYPES } from '@modules/apps/constants';
import { AbilityService } from '@modules/ability/service';
import { MODULES } from '@modules/app/constants/modules';
import { initTestApp, closeTestApp, createAdmin, createEndUser, saveEntity, seedDashboardApp } from 'test-helper';

/** @group platform */
describe('FolderAppsController', () => {
  let nestApp: INestApplication;

  beforeAll(async () => {
    ({ app: nestApp } = await initTestApp());
  });

  afterAll(async () => {
    await closeTestApp(nestApp);
  }, 60_000);

  it.each([
    [APP_TYPES.FRONT_END, MODULES.APP, MODULES.FOLDER],
    [APP_TYPES.MODULE, MODULES.MODULES, MODULES.MODULE_FOLDER],
    [APP_TYPES.WORKFLOW, MODULES.WORKFLOWS, MODULES.WORKFLOW_FOLDER],
  ] as const)('GET /api/folder-apps resolves %s and folder grants once per request', async (type, resource, folder) => {
    const admin = await createAdmin(nestApp, `folder-list-${type}@tooljet.io`);
    const member = await createEndUser(nestApp, `folder-member-${type}@tooljet.io`, { workspace: admin.workspace });
    const organizationId = admin.workspace.id;
    const hidden = await saveEntity(Folder, {
      name: 'Empty',
      organizationId,
      type,
      createdBy: admin.user.id,
    } as Folder);
    const lookup = jest.spyOn(AbilityService.prototype, 'resourceActionsPermission');
    try {
      const read = (cookie: string[]) =>
        request(nestApp.getHttpServer())
          .get('/api/folder-apps')
          .query({ type })
          .set('Cookie', cookie)
          .set('tj-workspace-id', organizationId)
          .expect(200);
      expect((await read(admin.cookie)).body.folders).toContainEqual(expect.objectContaining({ id: hidden.id }));
      expect((await read(member.cookie)).body.folders).toEqual([]);
      expect(lookup).toHaveBeenCalledTimes(2);
      for (const [, query] of lookup.mock.calls) {
        expect(query).toEqual({ organizationId, resources: [{ resource }, { resource: folder }] });
      }
    } finally {
      lookup.mockRestore();
    }
  });

  // End user who created the folder, no folder grants: only the owner rule can allow the move.
  const setup = async (tag: string) => {
    const admin = await createAdmin(nestApp, `move-guard-admin-${tag}@tooljet.io`);
    const { user, cookie } = await createEndUser(nestApp, `move-guard-${tag}@tooljet.io`, {
      workspace: admin.workspace,
    });
    const folder = await saveEntity(Folder, {
      name: `Owned ${tag}`,
      organizationId: admin.workspace.id,
      createdBy: user.id,
    } as Folder);
    return { admin, user, cookie, folder };
  };
  const move = (cookie: string[], workspaceId: string, body: Record<string, unknown>) =>
    request(nestApp.getHttpServer())
      .post('/api/folder-apps')
      .set('Cookie', cookie)
      .set('tj-workspace-id', workspaceId)
      .send(body);

  describe('POST /api/folder-apps (app_id) | Single move by folder owner', () => {
    it('should allow moving an app the owner also owns', async () => {
      const { admin, user, cookie, folder } = await setup('single-own');
      const { app } = await seedDashboardApp(nestApp, { user, name: 'Mine' });

      expect((await move(cookie, admin.workspace.id, { folder_id: folder.id, app_id: app.id })).statusCode).toBe(201);
    });

    it('should reject an app owned by someone else', async () => {
      const { admin, cookie, folder } = await setup('single-foreign');
      const { app } = await seedDashboardApp(nestApp, { user: admin.user, name: 'Theirs' });

      expect((await move(cookie, admin.workspace.id, { folder_id: folder.id, app_id: app.id })).statusCode).toBe(403);
    });

    it('should reject an app whose type differs from the folder type', async () => {
      const { admin, user, cookie, folder } = await setup('single-type');
      const { app } = await seedDashboardApp(nestApp, { user, name: 'Mine module', type: APP_TYPES.MODULE });

      expect((await move(cookie, admin.workspace.id, { folder_id: folder.id, app_id: app.id })).statusCode).toBe(403);
    });
  });

  describe('POST /api/folder-apps (app_ids) | Bulk move by folder owner', () => {
    it('should allow moving apps the owner also owns', async () => {
      const { admin, user, cookie, folder } = await setup('bulk-own');
      const { app: a } = await seedDashboardApp(nestApp, { user, name: 'Mine A' });
      const { app: b } = await seedDashboardApp(nestApp, { user, name: 'Mine B' });

      expect((await move(cookie, admin.workspace.id, { folder_id: folder.id, app_ids: [a.id, b.id] })).statusCode).toBe(
        201
      );
    });

    it('should reject the batch when any app is owned by someone else', async () => {
      const { admin, user, cookie, folder } = await setup('bulk-foreign');
      const { app: mine } = await seedDashboardApp(nestApp, { user, name: 'Mine' });
      const { app: theirs } = await seedDashboardApp(nestApp, { user: admin.user, name: 'Theirs' });

      expect(
        (await move(cookie, admin.workspace.id, { folder_id: folder.id, app_ids: [mine.id, theirs.id] })).statusCode
      ).toBe(403);
    });

    it('should reject the batch when any app type differs from the folder type', async () => {
      const { admin, user, cookie, folder } = await setup('bulk-type');
      const { app: mine } = await seedDashboardApp(nestApp, { user, name: 'Mine app' });
      const { app: module } = await seedDashboardApp(nestApp, { user, name: 'Mine module', type: APP_TYPES.MODULE });

      expect(
        (await move(cookie, admin.workspace.id, { folder_id: folder.id, app_ids: [mine.id, module.id] })).statusCode
      ).toBe(403);
    });
  });
});
