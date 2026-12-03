import * as request from 'supertest';
import { INestApplication } from '@nestjs/common';
import {
  initTestApp,
  closeTestApp,
  createBuilder,
  createApplication,
  createApplicationVersion,
  saveEntity,
  updateEntity,
  getDefaultDataSource,
} from 'test-helper';
import { Component } from '@entities/component.entity';
import { Layout } from '@entities/layout.entity';
import { AppVersion, AppVersionStatus } from '@entities/app_version.entity';

// Components created before v3.21.57 can have two rows per layout type (a repeated create request inserted them
// twice). Seeded timestamps are fixed in the past: the suite runs in one transaction, so anything the server writes
// gets that transaction's now(), which is always newer than these.
const OLDEST = '2024-01-01T00:00:00Z';
const OLDER = '2024-01-02T00:00:00Z';
const NEWEST = '2024-01-03T00:00:00Z';

type SeededLayout = { type: 'desktop' | 'mobile'; height: number; updatedAt: string };

/** @group platform */
describe('Apps | duplicate layout rows', () => {
  let app: INestApplication;
  let builder: Awaited<ReturnType<typeof createBuilder>>;

  beforeAll(async () => {
    ({ app } = await initTestApp());
    builder = await createBuilder(app, 'duplicate-layouts@tooljet.io');
  });

  afterAll(async () => {
    await closeTestApp(app);
  }, 60_000);

  async function seedComponentWithLayouts(layouts: SeededLayout[]) {
    const application = await createApplication(app, { name: `dup-${Date.now()}`, user: builder.user as never });
    const version = await createApplicationVersion(app, application as never);
    await updateEntity(AppVersion, version.id, { status: AppVersionStatus.DRAFT } as never);
    const component = await saveEntity(Component, {
      name: 'table1',
      type: 'Table',
      pageId: version.homePageId,
      properties: {},
      general: {},
      styles: {},
      generalStyles: {},
      validation: {},
    } as never);
    for (const layout of layouts) {
      const row = await saveEntity(Layout, {
        componentId: component.id,
        type: layout.type,
        top: 10,
        left: 2,
        width: 20,
        height: layout.height,
        dimensionUnit: 'count',
      } as never);
      await getDefaultDataSource().query('UPDATE layouts SET updated_at = $1 WHERE id = $2', [
        layout.updatedAt,
        row.id,
      ]);
    }
    return { application, version, component };
  }

  async function loadLayouts(appId: string, componentId: string) {
    const response = await request(app.getHttpServer())
      .get(`/api/apps/${appId}`)
      .set('tj-workspace-id', builder.user.defaultOrganizationId)
      .set('Cookie', builder.cookie);
    expect(response.statusCode).toBe(200);
    const page = response.body.pages.find((p: { components: Record<string, unknown> }) => p.components[componentId]);
    return page.components[componentId].layouts;
  }

  describe('GET /api/apps/:id | Load the editor', () => {
    it('should load the newest desktop layout and keep mobile when a component has two desktop rows', async () => {
      const { application, component } = await seedComponentWithLayouts([
        { type: 'mobile', height: 100, updatedAt: OLDEST },
        { type: 'desktop', height: 300, updatedAt: OLDER },
        { type: 'desktop', height: 250, updatedAt: NEWEST },
      ]);

      const layouts = await loadLayouts(application.id, component.id);

      expect(layouts).toMatchObject({ desktop: { height: 250 }, mobile: { height: 100 } });
    });

    it('should keep the desktop layout when the two newest rows are both mobile', async () => {
      const { application, component } = await seedComponentWithLayouts([
        { type: 'desktop', height: 300, updatedAt: OLDEST },
        { type: 'mobile', height: 100, updatedAt: OLDER },
        { type: 'mobile', height: 120, updatedAt: NEWEST },
      ]);

      const layouts = await loadLayouts(application.id, component.id);

      expect(layouts).toMatchObject({ desktop: { height: 300 }, mobile: { height: 120 } });
    });
  });

  describe('PUT /api/v2/apps/:id/versions/:versionId/components/layout | Save a resize', () => {
    it('should load the saved layout after a save when a component has two desktop rows', async () => {
      const { application, version, component } = await seedComponentWithLayouts([
        { type: 'mobile', height: 100, updatedAt: OLDEST },
        { type: 'desktop', height: 300, updatedAt: OLDER },
        { type: 'desktop', height: 250, updatedAt: NEWEST },
      ]);

      const save = await request(app.getHttpServer())
        .put(`/api/v2/apps/${application.id}/versions/${version.id}/components/layout`)
        .set('tj-workspace-id', builder.user.defaultOrganizationId)
        .set('Cookie', builder.cookie)
        .send({
          is_user_switched_version: false,
          pageId: version.homePageId,
          diff: { [component.id]: { layouts: { desktop: { top: 10, left: 2, width: 20, height: 270 } } } },
        });
      expect(save.statusCode).toBe(200);

      const layouts = await loadLayouts(application.id, component.id);

      expect(layouts).toMatchObject({ desktop: { height: 270 }, mobile: { height: 100 } });
    });
  });
});
