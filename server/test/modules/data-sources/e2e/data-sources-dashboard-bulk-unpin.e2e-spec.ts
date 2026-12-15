import { INestApplication } from '@nestjs/common';
import * as request from 'supertest';
import { PinnedItem } from '@entities/pinned_item.entity';
import { DATA_SOURCE_FOLDER_TYPE } from '@modules/folders/constants';
import {
  closeTestApp,
  createAdmin,
  createFolder,
  findEntity,
  initTestApp,
  resolveOrSeedDefaultBranch,
  seedDashboardApp,
  seedDashboardDataSource,
  seedPin,
} from 'test-helper';

/** @group platform */
describe('DataSourcesPinsController bulk unpin', () => {
  let nestApp: INestApplication;

  beforeAll(async () => {
    ({ app: nestApp } = await initTestApp());
  });

  afterAll(async () => {
    await closeTestApp(nestApp);
  }, 60_000);

  const bulkUnpin = (admin: Awaited<ReturnType<typeof createAdmin>>, body: Record<string, unknown>) =>
    request(nestApp.getHttpServer())
      .post('/api/v2/data-sources/pins/bulk-unpin')
      .set('Cookie', admin.cookie)
      .set('tj-workspace-id', admin.workspace.id)
      .send(body);

  describe('POST /api/v2/data-sources/pins/bulk-unpin | Listed ids', () => {
    it('should remove the listed pins only, and be idempotent', async () => {
      const admin = await createAdmin(nestApp, 'ds-bulk-unpin-ids@tooljet.io');
      const org = admin.workspace.id;
      const branch = await resolveOrSeedDefaultBranch(org);
      const { dataSource: a } = await seedDashboardDataSource(nestApp, { organizationId: org, name: 'A' });
      const { dataSource: b } = await seedDashboardDataSource(nestApp, { organizationId: org, name: 'B' });
      await seedPin(admin.user, { dataSourceId: a.id, branchId: branch.id, position: 0 });
      await seedPin(admin.user, { dataSourceId: b.id, branchId: branch.id, position: 1 });

      for (let i = 0; i < 2; i++) {
        await bulkUnpin(admin, { resource_type: 'data_source', resource_ids: [a.id] }).expect(204);
      }

      expect(await findEntity(PinnedItem, { dataSourceId: a.id })).toBeNull();
      expect(await findEntity(PinnedItem, { dataSourceId: b.id })).not.toBeNull();
    });
  });

  describe('POST /api/v2/data-sources/pins/bulk-unpin | All', () => {
    it('should clear every data source pin and leave folder and app pins', async () => {
      const admin = await createAdmin(nestApp, 'ds-bulk-unpin-all@tooljet.io');
      const org = admin.workspace.id;
      const branch = await resolveOrSeedDefaultBranch(org);
      const folder = await createFolder(nestApp, {
        name: 'DS folder',
        type: DATA_SOURCE_FOLDER_TYPE,
        organizationId: org,
      });
      const { app } = await seedDashboardApp(nestApp, { user: admin.user, name: 'App pin' });
      const { dataSource: a } = await seedDashboardDataSource(nestApp, { organizationId: org, name: 'A' });
      const { dataSource: b } = await seedDashboardDataSource(nestApp, { organizationId: org, name: 'B' });
      await seedPin(admin.user, { dataSourceId: a.id, branchId: branch.id, position: 0 });
      await seedPin(admin.user, { dataSourceId: b.id, branchId: branch.id, position: 1 });
      await seedPin(admin.user, { folderId: folder.id, branchId: branch.id, position: 2 });
      await seedPin(admin.user, { appId: app.id, branchId: branch.id, position: 3 });

      await bulkUnpin(admin, { resource_type: 'data_source', all: true }).expect(204);

      expect(await findEntity(PinnedItem, { dataSourceId: a.id })).toBeNull();
      expect(await findEntity(PinnedItem, { dataSourceId: b.id })).toBeNull();
      expect(await findEntity(PinnedItem, { folderId: folder.id })).not.toBeNull();
      expect(await findEntity(PinnedItem, { appId: app.id })).not.toBeNull();
    });

    it('should clear only data source folder pins when resource_type is folder', async () => {
      const admin = await createAdmin(nestApp, 'ds-bulk-unpin-folders@tooljet.io');
      const org = admin.workspace.id;
      const branch = await resolveOrSeedDefaultBranch(org);
      const dsFolder = await createFolder(nestApp, {
        name: 'DS folder',
        type: DATA_SOURCE_FOLDER_TYPE,
        organizationId: org,
      });
      const appFolder = await createFolder(nestApp, { name: 'App folder', organizationId: org });
      await seedPin(admin.user, { folderId: dsFolder.id, branchId: branch.id, position: 0 });
      await seedPin(admin.user, { folderId: appFolder.id, branchId: branch.id, position: 1 });

      await bulkUnpin(admin, { resource_type: 'folder', all: true }).expect(204);

      expect(await findEntity(PinnedItem, { folderId: dsFolder.id })).toBeNull();
      expect(await findEntity(PinnedItem, { folderId: appFolder.id })).not.toBeNull();
    });
  });

  describe('POST /api/v2/data-sources/pins/bulk-unpin | Bad body', () => {
    it.each([
      ['neither ids nor all', { resource_type: 'data_source' }],
      [
        'both ids and all',
        { resource_type: 'data_source', all: true, resource_ids: ['6f1c6b0e-3b5f-4f0a-9d5c-0d5e8f2d1a11'] },
      ],
      ['an unknown resource type', { resource_type: 'app', all: true }],
    ])('should 400 on %s', async (label, body) => {
      const admin = await createAdmin(nestApp, `ds-bulk-unpin-400-${label.replace(/\W+/g, '-')}@tooljet.io`);
      await bulkUnpin(admin, body).expect(400);
    });
  });
});
