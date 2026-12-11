import * as request from 'supertest';
import { INestApplication } from '@nestjs/common';
import {
  buildTestSession,
  closeTestApp,
  createApplication,
  createApplicationVersion,
  createUser,
  initTestApp,
} from 'test-helper';

/** @group platform */
describe('CustomTemplatesController', () => {
  let app: INestApplication;
  let admin: { orgId: string; cookie: string[]; appId: string; versionId: string };
  let otherOrg: { orgId: string; cookie: string[]; appId: string; versionId: string };
  let superAdmin: { orgId: string; cookie: string[]; appId: string; versionId: string };

  const as = (who: { orgId: string; cookie: string[] }, req: request.Test) =>
    req.set('tj-workspace-id', who.orgId).set('Cookie', who.cookie);
  const http = () => request(app.getHttpServer());

  const seedUser = async (email: string, userType?: string) => {
    const { user, organization } = await createUser(app, { email, userType });
    const appEntity = await createApplication(app, { name: `${email} app`, user });
    const version = await createApplicationVersion(app, appEntity);
    const { tokenCookie } = await buildTestSession(user, organization.id);
    return { orgId: organization.id, cookie: tokenCookie, appId: appEntity.id, versionId: version.id };
  };

  const body = (who: { appId: string; versionId: string }, extra: Record<string, unknown> = {}) => ({
    app_id: who.appId,
    version_id: who.versionId,
    name: 'Sales Dashboard',
    visibility: 'workspace',
    include_tjdb_schema: false,
    ...extra,
  });

  beforeAll(async () => {
    ({ app } = await initTestApp({ edition: 'ce' }));
    admin = await seedUser('ct-admin@tooljet.io');
    otherOrg = await seedUser('ct-other@tooljet.io');
    superAdmin = await seedUser('ct-super@tooljet.io', 'instance');
  });

  afterAll(async () => {
    await closeTestApp(app);
  }, 60_000);

  describe('POST /api/custom_templates', () => {
    it('should save a workspace template from an app version', async () => {
      const res = await as(admin, http().post('/api/custom_templates')).send(body(admin));

      expect(res.statusCode).toBe(201);
      expect(res.body).toMatchObject({
        id: expect.any(String),
        name: 'Sales Dashboard',
        handle: 'sales-dashboard',
        visibility: 'workspace',
        tooljet_version: expect.any(String),
        can_manage: true,
        metadata: expect.objectContaining({ buildMode: 'visual' }),
        warnings: [],
      });
    });

    it('should give a second template with the same name a distinct handle', async () => {
      await as(admin, http().post('/api/custom_templates')).send(body(admin));
      const res = await as(admin, http().post('/api/custom_templates')).send(body(admin));

      expect(res.statusCode).toBe(201);
      expect(res.body.handle).toBe('sales-dashboard-2');
    });

    it('should reject an instance template from a non super admin', async () => {
      const res = await as(admin, http().post('/api/custom_templates')).send(body(admin, { visibility: 'instance' }));

      expect(res.statusCode).toBe(403);
    });

    it('should return 404 for an app of another workspace', async () => {
      const res = await as(admin, http().post('/api/custom_templates')).send(body(otherOrg));

      expect(res.statusCode).toBe(404);
    });

    it('should reject a name longer than 90 characters', async () => {
      const res = await as(admin, http().post('/api/custom_templates')).send(body(admin, { name: 'x'.repeat(91) }));

      expect(res.statusCode).toBe(400);
    });
  });

  describe('instance templates', () => {
    const saveInstanceTemplate = async () => {
      const res = await as(superAdmin, http().post('/api/custom_templates')).send(
        body(superAdmin, { name: 'Company Starter', visibility: 'instance' })
      );
      expect(res.statusCode).toBe(201);
      return res.body.id as string;
    };

    it('should let a super admin save one', async () => {
      await saveInstanceTemplate();
    });

    it('should list it in every workspace, but only manageable by the super admin', async () => {
      const instanceId = await saveInstanceTemplate();
      const asAdmin = await as(admin, http().get('/api/custom_templates'));
      const asSuper = await as(superAdmin, http().get('/api/custom_templates'));

      expect(asAdmin.body.custom_templates).toContainEqual(
        expect.objectContaining({ id: instanceId, visibility: 'instance', can_manage: false })
      );
      expect(asSuper.body.custom_templates).toContainEqual(
        expect.objectContaining({ id: instanceId, can_manage: true })
      );
    });

    it('should forbid a workspace admin from updating or deleting it', async () => {
      const instanceId = await saveInstanceTemplate();
      const update = await as(admin, http().put(`/api/custom_templates/${instanceId}`)).send({
        app_id: admin.appId,
        version_id: admin.versionId,
        include_tjdb_schema: false,
      });
      const del = await as(admin, http().delete(`/api/custom_templates/${instanceId}`));

      expect(update.statusCode).toBe(403);
      expect(del.statusCode).toBe(403);
    });
  });

  describe('GET /api/custom_templates', () => {
    it('should not leak workspace templates of another workspace, nor definitions', async () => {
      await as(admin, http().post('/api/custom_templates')).send(body(admin));
      const res = await as(otherOrg, http().get('/api/custom_templates'));

      expect(res.statusCode).toBe(200);
      const names = res.body.custom_templates.map((t: { name: string }) => t.name);
      expect(names).not.toContain('Sales Dashboard');
      const own = await as(admin, http().get('/api/custom_templates'));
      expect(own.body.custom_templates.map((t: { name: string }) => t.name)).toContain('Sales Dashboard');
      expect(JSON.stringify(res.body)).not.toContain('"definition"');
    });
  });

  describe('PUT /api/custom_templates/:id', () => {
    it('should replace the stored copy and keep id, handle and visibility', async () => {
      const created = await as(admin, http().post('/api/custom_templates')).send(body(admin, { name: 'To Update' }));
      const before = created.body;

      const res = await as(admin, http().put(`/api/custom_templates/${before.id}`)).send({
        app_id: admin.appId,
        version_id: admin.versionId,
        description: 'Updated',
        include_tjdb_schema: false,
      });

      expect(res.statusCode).toBe(200);
      expect(res.body).toMatchObject({
        id: before.id,
        handle: before.handle,
        visibility: 'workspace',
        description: 'Updated',
      });
    });

    it('should return 404 for a template of another workspace', async () => {
      const created = await as(admin, http().post('/api/custom_templates')).send(body(admin, { name: 'Private' }));

      const res = await as(otherOrg, http().put(`/api/custom_templates/${created.body.id}`)).send({
        app_id: otherOrg.appId,
        version_id: otherOrg.versionId,
        include_tjdb_schema: false,
      });

      expect(res.statusCode).toBe(404);
    });
  });

  describe('DELETE /api/custom_templates/:id', () => {
    it('should delete a template and drop it from the list', async () => {
      const created = await as(admin, http().post('/api/custom_templates')).send(body(admin, { name: 'Doomed' }));

      const del = await as(admin, http().delete(`/api/custom_templates/${created.body.id}`));
      const list = await as(admin, http().get('/api/custom_templates'));

      expect(del.statusCode).toBe(204);
      expect(list.body.custom_templates.map((t: { id: string }) => t.id)).not.toContain(created.body.id);
    });

    it('should return 401 without a session', async () => {
      const res = await http().get('/api/custom_templates');

      expect(res.statusCode).toBe(401);
    });
  });

  describe('creating an app from a template', () => {
    const saveTemplate = async (who = admin, extra: Record<string, unknown> = {}) => {
      const res = await as(who, http().post('/api/custom_templates')).send(body(who, extra));
      expect(res.statusCode).toBe(201);
      return res.body.id as string;
    };
    const createApp = (who: { orgId: string; cookie: string[] }, id: string, appName: string) =>
      as(who, http().post(`/api/custom_templates/${id}/apps`)).send({ appName });

    it('should create an app in the caller workspace from a workspace template', async () => {
      const id = await saveTemplate();

      const res = await createApp(admin, id, 'From template');

      expect(res.statusCode).toBe(201);
      expect(res.body.app[0]).toMatchObject({ id: expect.any(String) });
      expect(res.body.app[0].id).not.toBe(admin.appId);
    });

    it('should create a second app from the same template', async () => {
      const id = await saveTemplate();

      const first = await createApp(admin, id, 'Copy one');
      const second = await createApp(admin, id, 'Copy two');

      expect([first.statusCode, second.statusCode]).toEqual([201, 201]);
      expect(second.body.app[0].id).not.toBe(first.body.app[0].id);
    });

    it('should create an app in another workspace from an instance template', async () => {
      const id = await saveTemplate(superAdmin, { name: 'Shared Starter', visibility: 'instance' });

      const res = await createApp(otherOrg, id, 'Instance based');

      expect(res.statusCode).toBe(201);
    });

    it('should return 404 for a workspace template of another workspace', async () => {
      const id = await saveTemplate();

      const res = await createApp(otherOrg, id, 'Sneaky');

      expect(res.statusCode).toBe(404);
    });

    it('should suggest the template name as the default app name', async () => {
      const id = await saveTemplate(admin, { name: 'Ops Console' });

      const res = await as(admin, http().get(`/api/custom_templates/${id}/default-name`));

      expect(res.statusCode).toBe(200);
      expect(res.body).toEqual({ name: 'Ops Console' });
    });

    it('should list the plugins the template needs', async () => {
      const id = await saveTemplate();

      const res = await as(admin, http().get(`/api/custom_templates/${id}/plugins`));

      expect(res.statusCode).toBe(200);
      expect(res.body).toMatchObject({
        plugins_to_be_installed: expect.anything(),
        plugins_detail_by_id: expect.anything(),
      });
    });

    it('should reject an empty app name', async () => {
      const id = await saveTemplate();

      const res = await createApp(admin, id, '');

      expect(res.statusCode).toBe(400);
    });
  });
});
