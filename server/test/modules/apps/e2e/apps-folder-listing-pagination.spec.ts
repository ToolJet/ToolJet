import * as request from 'supertest';
import { INestApplication } from '@nestjs/common';
import {
  addAppToFolder,
  closeTestApp,
  createApplication,
  createApplicationVersion,
  createFolder,
  createUser,
  getDefaultDataSource,
  initTestApp,
  login,
  resolveOrSeedDefaultBranch,
} from 'test-helper';

/** @group platform */
describe('AppsController', () => {
  let nestApp: INestApplication;

  beforeAll(async () => {
    ({ app: nestApp } = await initTestApp());
  });

  afterAll(async () => {
    await closeTestApp(nestApp);
  }, 60_000);

  describe('GET /api/apps?folder=:id&branch_id=:id | Pagination when apps have several versions on the branch', () => {
    const PAGE_SIZE = 9;
    const APP_COUNT = 12;
    // Every third app gets extra version rows on the same branch, so the folder join sees more rows than apps.
    const hasExtraVersions = (index: number) => index % 3 === 0;

    // Specs share one transaction, so now() is frozen and every seeded version would get the same updated_at.
    // Real versions are edited at different times, and that spread is what the listing order depends on.
    let tick = 0;
    const createVersionEditedLater = async (app: Awaited<ReturnType<typeof createApplication>>, name: string) => {
      const version = await createApplicationVersion(nestApp, app, { name });
      await getDefaultDataSource().query('UPDATE app_versions SET updated_at = $2 WHERE id = $1', [
        version.id,
        new Date(Date.UTC(2026, 0, 1, 0, 0, tick++)),
      ]);
    };

    const seed = async () => {
      const admin = await createUser(nestApp, { email: 'folder-pagination-admin@tooljet.io', groups: ['admin'] });
      const folder = await createFolder(nestApp, { name: 'Paged folder', organizationId: admin.organization.id });
      const branch = await resolveOrSeedDefaultBranch(admin.organization.id);

      const appIds: string[] = [];
      for (let i = 0; i < APP_COUNT; i++) {
        const app = await createApplication(nestApp, { name: `Paged app ${i}`, user: admin.user }, i === 0);
        await createVersionEditedLater(app, 'v1-');
        if (hasExtraVersions(i)) {
          await createVersionEditedLater(app, 'v2-');
          await createVersionEditedLater(app, 'v3-');
        }
        await addAppToFolder(nestApp, app, folder);
        appIds.push(app.id);
      }

      const { tokenCookie } = await login(nestApp, admin.user.email, 'password', admin.organization.id);
      const getPage = (page: number) =>
        request(nestApp.getHttpServer())
          .get(`/api/apps?folder=${folder.id}&type=front-end&page=${page}&branch_id=${branch.id}`)
          .set('tj-workspace-id', admin.organization.id)
          .set('Cookie', tokenCookie);

      return { appIds, getPage };
    };

    it('should return a full page of unique apps and a short last page', async () => {
      const { getPage } = await seed();

      const [first, second] = [await getPage(1), await getPage(2)];

      expect(first.statusCode).toBe(200);
      expect(second.statusCode).toBe(200);
      expect(first.body.apps).toHaveLength(PAGE_SIZE);
      expect(second.body.apps).toHaveLength(APP_COUNT - PAGE_SIZE);
    });

    it('should list every folder app exactly once across the pages', async () => {
      const { appIds, getPage } = await seed();

      const [first, second] = [await getPage(1), await getPage(2)];
      const listedIds = [...first.body.apps, ...second.body.apps].map((a: { id: string }) => a.id);

      expect(new Set(listedIds).size).toBe(listedIds.length);
      expect([...listedIds].sort()).toEqual([...appIds].sort());
    });

    it('should report a folder count equal to the number of apps, not version rows', async () => {
      const { getPage } = await seed();

      const { body } = await getPage(1);

      expect(body.meta.folder_count).toBe(APP_COUNT);
      expect(body.meta.total_pages).toBe(Math.ceil(APP_COUNT / PAGE_SIZE));
    });
  });
});
