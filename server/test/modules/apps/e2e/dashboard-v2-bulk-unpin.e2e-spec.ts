import { INestApplication } from '@nestjs/common';
import * as request from 'supertest';
import { PinnedItem } from '@entities/pinned_item.entity';
import {
  initTestApp,
  closeTestApp,
  createAdmin,
  createFolder,
  findEntity,
  resolveOrSeedDefaultBranch,
  seedDashboardApp,
  seedPin,
} from 'test-helper';

/** @group platform */
describe('PinsController bulk unpin', () => {
  let nestApp: INestApplication;

  beforeAll(async () => {
    ({ app: nestApp } = await initTestApp());
  });

  afterAll(async () => {
    await closeTestApp(nestApp);
  }, 60_000);

  const bulkUnpin = (admin: Awaited<ReturnType<typeof createAdmin>>, body: Record<string, unknown>) =>
    request(nestApp.getHttpServer())
      .post('/api/v2/pins/bulk-unpin')
      .set('Cookie', admin.cookie)
      .set('tj-workspace-id', admin.workspace.id)
      .send(body);

  describe('POST /api/v2/pins/bulk-unpin | Listed ids', () => {
    it('should remove the listed pins only, and ignore ids that are not pinned', async () => {
      const admin = await createAdmin(nestApp, 'bulk-unpin-ids@tooljet.io');
      const branch = await resolveOrSeedDefaultBranch(admin.workspace.id);
      const { app: a } = await seedDashboardApp(nestApp, { user: admin.user, name: 'A' });
      const { app: b } = await seedDashboardApp(nestApp, { user: admin.user, name: 'B' });
      const { app: c } = await seedDashboardApp(nestApp, { user: admin.user, name: 'C' });
      await seedPin(admin.user, { appId: a.id, branchId: branch.id, position: 0 });
      await seedPin(admin.user, { appId: b.id, branchId: branch.id, position: 1 });
      await seedPin(admin.user, { appId: c.id, branchId: branch.id, position: 2 });

      for (let i = 0; i < 2; i++) {
        await bulkUnpin(admin, { resource_type: 'app', resource_ids: [a.id, b.id] }).expect(204);
      }

      expect(await findEntity(PinnedItem, { appId: a.id })).toBeNull();
      expect(await findEntity(PinnedItem, { appId: b.id })).toBeNull();
      expect(await findEntity(PinnedItem, { appId: c.id })).not.toBeNull();
    });

    it("should leave another user's pins alone", async () => {
      const admin = await createAdmin(nestApp, 'bulk-unpin-owner@tooljet.io');
      const other = await createAdmin(nestApp, 'bulk-unpin-other@tooljet.io');
      const branch = await resolveOrSeedDefaultBranch(admin.workspace.id);
      const { app } = await seedDashboardApp(nestApp, { user: admin.user, name: 'Shared' });
      await seedPin(other.user, { appId: app.id, branchId: branch.id, position: 0 });

      await bulkUnpin(admin, { resource_type: 'app', resource_ids: [app.id] }).expect(204);

      expect(await findEntity(PinnedItem, { appId: app.id, userId: other.user.id })).not.toBeNull();
    });
  });

  describe('POST /api/v2/pins/bulk-unpin | All', () => {
    it('should clear every pin of that resource type and app type, and nothing else', async () => {
      const admin = await createAdmin(nestApp, 'bulk-unpin-all@tooljet.io');
      const branch = await resolveOrSeedDefaultBranch(admin.workspace.id);
      const folder = await createFolder(nestApp, { name: 'Pinned folder', organizationId: admin.workspace.id });
      const { app: a } = await seedDashboardApp(nestApp, { user: admin.user, name: 'A' });
      const { app: b } = await seedDashboardApp(nestApp, { user: admin.user, name: 'B' });
      const { app: mod } = await seedDashboardApp(nestApp, { user: admin.user, name: 'Mod', type: 'module' });
      await seedPin(admin.user, { appId: a.id, branchId: branch.id, position: 0 });
      await seedPin(admin.user, { appId: b.id, branchId: branch.id, position: 1 });
      await seedPin(admin.user, { appId: mod.id, branchId: branch.id, position: 2 });
      await seedPin(admin.user, { folderId: folder.id, branchId: branch.id, position: 3 });

      await bulkUnpin(admin, { resource_type: 'app', type: 'front-end', all: true }).expect(204);

      expect(await findEntity(PinnedItem, { appId: a.id })).toBeNull();
      expect(await findEntity(PinnedItem, { appId: b.id })).toBeNull();
      expect(await findEntity(PinnedItem, { appId: mod.id })).not.toBeNull();
      expect(await findEntity(PinnedItem, { folderId: folder.id })).not.toBeNull();
    });
  });

  describe('POST /api/v2/pins/bulk-unpin | All folders', () => {
    it('should clear pinned folders of that app type only', async () => {
      const admin = await createAdmin(nestApp, 'bulk-unpin-folders@tooljet.io');
      const branch = await resolveOrSeedDefaultBranch(admin.workspace.id);
      const appFolder = await createFolder(nestApp, { name: 'App folder', organizationId: admin.workspace.id });
      const moduleFolder = await createFolder(nestApp, {
        name: 'Module folder',
        type: 'module',
        organizationId: admin.workspace.id,
      });
      await seedPin(admin.user, { folderId: appFolder.id, branchId: branch.id, position: 0 });
      await seedPin(admin.user, { folderId: moduleFolder.id, branchId: branch.id, position: 1 });

      await bulkUnpin(admin, { resource_type: 'folder', type: 'front-end', all: true }).expect(204);

      expect(await findEntity(PinnedItem, { folderId: appFolder.id })).toBeNull();
      expect(await findEntity(PinnedItem, { folderId: moduleFolder.id })).not.toBeNull();
    });
  });

  describe('POST /api/v2/pins/bulk-unpin | Bad body', () => {
    it.each([
      ['neither ids nor all', { resource_type: 'app' }],
      ['an empty id list', { resource_type: 'app', resource_ids: [] }],
      ['all without type', { resource_type: 'app', all: true }],
      [
        'both ids and all',
        { resource_type: 'app', type: 'front-end', all: true, resource_ids: ['6f1c6b0e-3b5f-4f0a-9d5c-0d5e8f2d1a11'] },
      ],
      [
        'an unknown resource type',
        { resource_type: 'data_source', resource_ids: ['6f1c6b0e-3b5f-4f0a-9d5c-0d5e8f2d1a11'] },
      ],
      ['a malformed id', { resource_type: 'app', resource_ids: ['nope'] }],
      [
        'more than 500 ids',
        { resource_type: 'app', resource_ids: Array(501).fill('6f1c6b0e-3b5f-4f0a-9d5c-0d5e8f2d1a11') },
      ],
    ])('should 400 on %s', async (label, body) => {
      const admin = await createAdmin(nestApp, `bulk-unpin-400-${label.replace(/\W+/g, '-')}@tooljet.io`);
      await bulkUnpin(admin, body).expect(400);
    });

    it('should reject unauthenticated requests with 401', async () => {
      await request(nestApp.getHttpServer())
        .post('/api/v2/pins/bulk-unpin')
        .send({ resource_type: 'app', all: true, type: 'front-end' })
        .expect(401);
    });
  });
});
