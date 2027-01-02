import { INestApplication } from '@nestjs/common';
import * as request from 'supertest';
import { PinnedItem } from '@entities/pinned_item.entity';
import { WorkspaceBranch } from '@entities/workspace_branch.entity';
import { DATA_SOURCE_FOLDER_TYPE } from '@modules/folders/constants';
import {
  closeTestApp,
  createAdmin,
  createFolder,
  findEntity,
  initTestApp,
  resolveOrSeedDefaultBranch,
  saveEntity,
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

  describe('POST /api/v2/data-sources/pins/bulk-unpin | Scope', () => {
    it("should clear only the requested branch's pins, for listed ids and for all", async () => {
      const admin = await createAdmin(nestApp, 'ds-bulk-unpin-branch@tooljet.io');
      const org = admin.workspace.id;
      const main = await resolveOrSeedDefaultBranch(org);
      const feature = await saveEntity(WorkspaceBranch, {
        organizationId: org,
        name: 'feature-pins',
        isDefault: false,
      } as WorkspaceBranch);
      const { dataSource } = await seedDashboardDataSource(nestApp, { organizationId: org, name: 'Two branches' });
      await seedPin(admin.user, { dataSourceId: dataSource.id, branchId: main.id, position: 0 });
      await seedPin(admin.user, { dataSourceId: dataSource.id, branchId: feature.id, position: 0 });

      await bulkUnpin(admin, { resource_type: 'data_source', resource_ids: [dataSource.id] }).expect(204);
      expect(await findEntity(PinnedItem, { dataSourceId: dataSource.id, branchId: main.id })).toBeNull();
      expect(await findEntity(PinnedItem, { dataSourceId: dataSource.id, branchId: feature.id })).not.toBeNull();

      await seedPin(admin.user, { dataSourceId: dataSource.id, branchId: main.id, position: 0 });
      await bulkUnpin(admin, { resource_type: 'data_source', all: true }).expect(204);
      expect(await findEntity(PinnedItem, { dataSourceId: dataSource.id, branchId: main.id })).toBeNull();
      expect(await findEntity(PinnedItem, { dataSourceId: dataSource.id, branchId: feature.id })).not.toBeNull();
    });

    it("should leave another user's pins alone, for listed ids and for all", async () => {
      const admin = await createAdmin(nestApp, 'ds-bulk-unpin-user@tooljet.io');
      const other = await createAdmin(nestApp, 'ds-bulk-unpin-user-other@tooljet.io');
      const org = admin.workspace.id;
      const branch = await resolveOrSeedDefaultBranch(org);
      const { dataSource } = await seedDashboardDataSource(nestApp, { organizationId: org, name: 'Shared' });
      await seedPin(admin.user, { dataSourceId: dataSource.id, branchId: branch.id, position: 0 });
      await seedPin(other.user, { dataSourceId: dataSource.id, branchId: branch.id, position: 0 });

      await bulkUnpin(admin, { resource_type: 'data_source', resource_ids: [dataSource.id] }).expect(204);
      expect(await findEntity(PinnedItem, { dataSourceId: dataSource.id, userId: other.user.id })).not.toBeNull();

      await seedPin(admin.user, { dataSourceId: dataSource.id, branchId: branch.id, position: 0 });
      await bulkUnpin(admin, { resource_type: 'data_source', all: true }).expect(204);
      expect(await findEntity(PinnedItem, { dataSourceId: dataSource.id, userId: admin.user.id })).toBeNull();
      expect(await findEntity(PinnedItem, { dataSourceId: dataSource.id, userId: other.user.id })).not.toBeNull();
    });

    it("should refuse another workspace's branch with 404 and leave pins alone", async () => {
      const admin = await createAdmin(nestApp, 'ds-bulk-unpin-foreign@tooljet.io');
      const stranger = await createAdmin(nestApp, 'ds-bulk-unpin-foreign-owner@tooljet.io');
      const org = admin.workspace.id;
      const main = await resolveOrSeedDefaultBranch(org);
      const foreign = await resolveOrSeedDefaultBranch(stranger.workspace.id);
      const { dataSource } = await seedDashboardDataSource(nestApp, { organizationId: org, name: 'Mine' });
      await seedPin(admin.user, { dataSourceId: dataSource.id, branchId: main.id, position: 0 });

      await bulkUnpin(admin, { resource_type: 'data_source', all: true, branch_id: foreign.id }).expect(404);

      expect(await findEntity(PinnedItem, { dataSourceId: dataSource.id })).not.toBeNull();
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
