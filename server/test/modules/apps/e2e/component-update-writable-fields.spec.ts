import { INestApplication } from '@nestjs/common';
import * as request from 'supertest';
import { v4 as uuidv4 } from 'uuid';
import {
  initTestApp,
  closeTestApp,
  createAdmin,
  createApplication,
  createApplicationVersion,
  getDefaultDataSource,
  updateEntity,
} from 'test-helper';
import { App } from '@entities/app.entity';
import { AppVersion, AppVersionStatus } from '@entities/app_version.entity';

/**
 * A component update writes only the editable component fields, and a parent it sets must be a
 * component of the version being edited. The editor's own saves - rename, re-parent into a
 * container or onto the canvas, and definition saves that carry the whole component - keep working.
 *
 * @group platform
 */
describe('ComponentsController | writable component fields', () => {
  let nestApp: INestApplication;
  let workspaceId: string;
  let cookie: string[];
  let appId: string;
  let version: AppVersion;
  let foreignVersion: AppVersion;
  let foreignComponentId: string;

  const agent = () => request(nestApp.getHttpServer());
  const asAdmin = (r: request.Test) => r.set('tj-workspace-id', workspaceId).set('Cookie', cookie);
  const base = (id: string, v: AppVersion) => `/api/v2/apps/${id}/versions/${v.id}/components`;

  const newComponent = (type = 'Button') => ({
    name: `${type.toLowerCase()}${uuidv4().slice(0, 8)}`,
    type,
    layouts: {
      desktop: { top: 0, left: 0, width: 10, height: 40 },
      mobile: { top: 0, left: 0, width: 10, height: 40 },
    },
    general: {},
    generalStyles: {},
    others: { showOnDesktop: { value: '{{true}}' }, showOnMobile: { value: '{{false}}' } },
    properties: {},
    styles: {},
    validation: {},
    parent: null,
  });

  const create = async (forAppId: string, v: AppVersion, type = 'Button') => {
    const id = uuidv4();
    const res = await asAdmin(
      agent()
        .post(base(forAppId, v))
        .send({ is_user_switched_version: false, pageId: v.homePageId, diff: { [id]: newComponent(type) } })
    );
    expect(res.status).toBe(201);
    return id;
  };

  const update = (id: string, component: Record<string, unknown>) =>
    asAdmin(
      agent()
        .put(base(appId, version))
        .send({ is_user_switched_version: false, pageId: version.homePageId, diff: { [id]: { component } } })
    );

  const layout = (id: string, parent: string | null) =>
    asAdmin(
      agent()
        .put(`${base(appId, version)}/layout`)
        .send({
          is_user_switched_version: false,
          pageId: version.homePageId,
          diff: { [id]: { layouts: { desktop: { top: 10, left: 0, width: 10, height: 40 } }, component: { parent } } },
        })
    );

  const batchLayout = (id: string, parent: string | null) =>
    asAdmin(
      agent()
        .put(`${base(appId, version)}/batch`)
        .send({
          is_user_switched_version: false,
          pageId: version.homePageId,
          diff: {
            layout: { diff: { [id]: { layouts: { desktop: { top: 20 } }, component: { parent } } } },
          },
        })
    );

  const layoutWith = (route: 'layout' | 'batch', id: string, desktop: Record<string, unknown>) => {
    const entry = { [id]: { layouts: { desktop }, component: {} } };
    return asAdmin(
      agent()
        .put(`${base(appId, version)}/${route}`)
        .send({
          is_user_switched_version: false,
          pageId: version.homePageId,
          diff: route === 'layout' ? entry : { layout: { diff: entry } },
        })
    );
  };

  const desktopLayout = async (id: string): Promise<{ component_id: string; top: number } | undefined> =>
    (
      await getDefaultDataSource().manager.query(
        "SELECT component_id, top FROM layouts WHERE component_id = $1 AND type = 'desktop'",
        [id]
      )
    )[0];

  const stored = async (id: string): Promise<{ page_id: string; parent: string | null; name: string }> =>
    (await getDefaultDataSource().manager.query('SELECT page_id, parent, name FROM components WHERE id = $1', [id]))[0];

  const seedVersion = async (forApp: App) => {
    const v = await createApplicationVersion(nestApp, forApp as App & { organizationId: string }, { name: 'v1' });
    await updateEntity(AppVersion, v.id, { status: AppVersionStatus.DRAFT });
    return v;
  };

  beforeAll(async () => {
    ({ app: nestApp } = await initTestApp());
    const admin = await createAdmin(nestApp, 'component-writable-fields@tooljet.io');
    cookie = admin.cookie;
    workspaceId = admin.workspace.id;

    const host = await createApplication(nestApp, { name: 'writable fields host', user: admin.user });
    appId = host.id;
    version = await seedVersion(host);

    const other = await createApplication(nestApp, { name: 'writable fields other', user: admin.user });
    foreignVersion = await seedVersion(other);
    foreignComponentId = await create(other.id, foreignVersion, 'Container');
  });

  afterAll(async () => {
    await closeTestApp(nestApp);
  }, 60000);

  describe('PUT /api/v2/apps/:id/versions/:versionId/components | Update components', () => {
    it.each([
      ['pageId', () => foreignVersion.homePageId],
      ['page', () => ({ id: foreignVersion.homePageId })],
      ['id', () => uuidv4()],
      ['co_relation_id', () => uuidv4()],
    ])('should refuse a component update that sets %s, and keep the component in place', async (field, value) => {
      const id = await create(appId, version);

      const res = await update(id, { [field]: value() });

      expect(res.status).toBe(400);
      expect(await stored(id)).toMatchObject({ page_id: version.homePageId });
    });

    it('should refuse a definition section that is not a definition column', async () => {
      const id = await create(appId, version);

      const res = await update(id, { definition: { pageId: foreignVersion.homePageId } });

      expect(res.status).toBe(400);
      expect(await stored(id)).toMatchObject({ page_id: version.homePageId });
    });

    it('should refuse a parent from another app version', async () => {
      const id = await create(appId, version);

      const res = await update(id, { parent: foreignComponentId });

      expect(res.status).toBe(400);
      // The editor reverts the move on this code, so it has to reach the response.
      expect(res.body).toMatchObject({ code: 'PARENT_NOT_IN_VERSION' });
      expect(await stored(id)).toMatchObject({ parent: null });
    });

    it('should refuse a slotted parent from another app version', async () => {
      const id = await create(appId, version);

      const res = await update(id, { parent: `${foreignComponentId}-header` });

      expect(res.status).toBe(400);
      // The editor reverts the move on this code, so it has to reach the response.
      expect(res.body).toMatchObject({ code: 'PARENT_NOT_IN_VERSION' });
      expect(await stored(id)).toMatchObject({ parent: null });
    });

    it('should save a rename', async () => {
      const id = await create(appId, version);

      const res = await update(id, { name: 'renamedButton' });

      expect(res.status).toBe(200);
      expect(await stored(id)).toMatchObject({ name: 'renamedButton' });
    });

    it('should save a move into a container of the same version, and back onto the canvas', async () => {
      const containerId = await create(appId, version, 'Container');
      const id = await create(appId, version);

      expect((await update(id, { parent: containerId })).status).toBe(200);
      expect(await stored(id)).toMatchObject({ parent: containerId });

      expect((await update(id, { parent: null })).status).toBe(200);
      expect(await stored(id)).toMatchObject({ parent: null });
    });

    it('should save a definition sent with the whole component, as the editor sends it', async () => {
      const id = await create(appId, version);
      const { name } = await stored(id);

      const res = await update(id, {
        name,
        component: 'Button',
        parent: null,
        layouts: { desktop: { top: 0 } },
        definition: { properties: { text: { value: 'Save' } }, others: { showOnMobile: { value: '{{true}}' } } },
      });

      expect(res.status).toBe(200);
    });
  });

  describe('PUT /api/v2/apps/:id/versions/:versionId/components/layout | Move components', () => {
    it('should save only layout geometry, never re-pointing the layout at another component', async () => {
      const id = await create(appId, version);

      const res = await layoutWith('layout', id, { top: 77, componentId: foreignComponentId });

      expect(res.statusCode).toBeLessThan(300);
      expect(await desktopLayout(id)).toMatchObject({ component_id: id, top: 77 });
    });

    it('should refuse a parent from another app version', async () => {
      const id = await create(appId, version);

      const res = await layout(id, foreignComponentId);

      expect(res.status).toBe(400);
      // The editor reverts the move on this code, so it has to reach the response.
      expect(res.body).toMatchObject({ code: 'PARENT_NOT_IN_VERSION' });
      expect(await stored(id)).toMatchObject({ parent: null });
    });

    it('should save a move into a container of the same version', async () => {
      const containerId = await create(appId, version, 'Container');
      const id = await create(appId, version);

      expect((await layout(id, containerId)).status).toBe(200);
      expect(await stored(id)).toMatchObject({ parent: containerId });
    });
  });

  describe('PUT /api/v2/apps/:id/versions/:versionId/components/batch | Batch operations', () => {
    it('should save only layout geometry, never re-pointing the layout at another component', async () => {
      const id = await create(appId, version);

      const res = await layoutWith('batch', id, { top: 77, componentId: foreignComponentId });

      expect(res.statusCode).toBeLessThan(300);
      expect(await desktopLayout(id)).toMatchObject({ component_id: id, top: 77 });
    });

    it('should refuse a layout parent from another app version', async () => {
      const id = await create(appId, version);

      const res = await batchLayout(id, foreignComponentId);

      expect(res.status).toBe(400);
      // The editor reverts the move on this code, so it has to reach the response.
      expect(res.body).toMatchObject({ code: 'PARENT_NOT_IN_VERSION' });
      expect(await stored(id)).toMatchObject({ parent: null });
    });
  });

  describe('POST /api/v2/apps/:id/versions/:versionId/components | Create components', () => {
    const createWithId = (id: string, route: 'create' | 'batch' = 'create') => {
      const diff = { [id]: newComponent() };
      return asAdmin(
        route === 'create'
          ? agent()
              .post(base(appId, version))
              .send({ is_user_switched_version: false, pageId: version.homePageId, diff })
          : agent()
              .put(`${base(appId, version)}/batch`)
              .send({
                is_user_switched_version: false,
                pageId: version.homePageId,
                diff: { create: { diff, pageId: version.homePageId } },
              })
      );
    };

    it.each(['create', 'batch'] as const)(
      'should refuse (%s) a component id that exists in another app version, and leave that component in place',
      async (route) => {
        const res = await createWithId(foreignComponentId, route);

        expect(res.status).toBe(400);
        expect(res.body).toMatchObject({ code: 'COMPONENT_ID_IN_USE' });
        expect(await stored(foreignComponentId)).toMatchObject({ page_id: foreignVersion.homePageId });
        expect(await desktopLayout(foreignComponentId)).toMatchObject({ component_id: foreignComponentId });
      }
    );

    it('should still accept a create retried with an id already in this version', async () => {
      const id = await create(appId, version);

      expect((await createWithId(id)).status).toBe(201);
      expect(await stored(id)).toMatchObject({ page_id: version.homePageId });
    });
  });

  describe('POST /api/v2/apps/:id/versions/:versionId/pages | Create a page', () => {
    const createPage = (id: string) =>
      asAdmin(
        agent()
          .post(`/api/v2/apps/${appId}/versions/${version.id}/pages`)
          .send({ id, name: 'Moved', handle: `moved-${uuidv4().slice(0, 8)}`, index: 9 })
      );
    const pageVersion = async (id: string) =>
      (await getDefaultDataSource().manager.query('SELECT app_version_id FROM pages WHERE id = $1', [id]))[0];

    it('should refuse a page id that exists in another app version, and leave that page in place', async () => {
      const res = await createPage(foreignVersion.homePageId);

      expect(res.status).toBe(400);
      expect(res.body).toMatchObject({ code: 'PAGE_ID_IN_USE' });
      expect(await pageVersion(foreignVersion.homePageId)).toEqual({ app_version_id: foreignVersion.id });
    });

    it('should create a page with a new id', async () => {
      const id = uuidv4();

      expect((await createPage(id)).status).toBe(201);
      expect(await pageVersion(id)).toEqual({ app_version_id: version.id });
    });
  });
});
