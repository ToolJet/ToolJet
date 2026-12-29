/**
 * Who may call the HTTP `/proxy/*` passthrough. App queries never use this route - they reach
 * PostgREST in-process - so it serves only the TJDB dashboard and the App Builder editor, both
 * admin/builder surfaces by default. The compatibility flag also admits signed-in end users.
 *
 * @group database
 */
import { INestApplication } from '@nestjs/common';
import * as request from 'supertest';
import { v4 as uuidv4 } from 'uuid';
import {
  createUser,
  ensureAppEnvironments,
  initTestApp,
  login,
  closeTestApp,
  createApplication,
  createApplicationVersion,
  createDataSource,
  createDataQuery,
} from 'test-helper';

describe('TooljetDb proxy access', () => {
  let app: INestApplication;
  let orgId: string;
  let organization: any;
  let readQueryId: string;
  let otherWorkspaceQueryId: string;
  const tableX = uuidv4();
  const tableY = uuidv4();

  beforeAll(async () => {
    ({ app } = await initTestApp());
    const admin = await createUser(app, {
      email: 'proxy-access-admin@tooljet.io',
      groups: ['admin', 'end-user'],
    });
    orgId = admin.user.defaultOrganizationId;
    organization = admin.organization;
    // So a request past the guard reaches the table lookup and gets its 404.
    await ensureAppEnvironments(app, orgId);
    await createUser(app, {
      email: 'proxy-access-end-user@tooljet.io',
      groups: ['end-user'],
      organization,
    });
    await createUser(app, {
      email: 'proxy-access-builder@tooljet.io',
      groups: ['builder'],
      organization,
    });

    // A read-only ToolJet Database query on table X, in an app of this workspace and of another one.
    const seedReadQuery = async (user) => {
      const application = await createApplication(app, { name: `proxy-access-${uuidv4()}`, user });
      const appVersion = await createApplicationVersion(app, application);
      const dataSource = await createDataSource(app, {
        appVersion,
        application,
        name: 'tooljetdb',
        kind: 'tooljetdb',
      });
      const dataQuery = await createDataQuery(app, {
        dataSource,
        appVersion,
        options: { operation: 'list_rows', table_id: tableX },
      });
      return dataQuery.id;
    };
    readQueryId = await seedReadQuery(admin.user);
    const otherAdmin = await createUser(app, {
      email: 'proxy-access-other-admin@tooljet.io',
      groups: ['admin', 'end-user'],
    });
    otherWorkspaceQueryId = await seedReadQuery(otherAdmin.user);
  });

  afterAll(async () => {
    await closeTestApp(app);
  }, 60_000);

  describe('GET /api/tooljet-db/proxy/:tableId | caller role', () => {
    it('should 403 an end user calling the proxy without a data query', async () => {
      const { tokenCookie } = await login(app, 'proxy-access-end-user@tooljet.io');

      const res = await request
        .agent(app.getHttpServer())
        .get(`/api/tooljet-db/proxy/${uuidv4()}`)
        .set({ Cookie: tokenCookie, 'tj-workspace-id': orgId });

      expect(res.statusCode).toBe(403);
    });

    it('should let an admin past the guard', async () => {
      const { tokenCookie } = await login(app, 'proxy-access-admin@tooljet.io');

      const res = await request
        .agent(app.getHttpServer())
        .get(`/api/tooljet-db/proxy/${uuidv4()}`)
        .set({ Cookie: tokenCookie, 'tj-workspace-id': orgId });

      expect(res.statusCode).toBe(404);
      expect(res.body.message).toBe('Table not found');
    });
  });

  describe('PATCH /api/tooljet-db/proxy/:tableId | row change', () => {
    it('should let a builder of the default group past the guard, which edits every table', async () => {
      const { tokenCookie } = await login(app, 'proxy-access-builder@tooljet.io');

      const res = await request
        .agent(app.getHttpServer())
        .patch(`/api/tooljet-db/proxy/${uuidv4()}?id=eq.1`)
        .set({ Cookie: tokenCookie, 'tj-workspace-id': orgId })
        .send({ id: 1 });

      expect(res.statusCode).toBe(404);
      expect(res.body.message).toBe('Table not found');
    });
  });

  describe('TOOLJET_DB_PROXY_LEGACY_COMPAT=true | caller role', () => {
    beforeAll(() => {
      process.env.TOOLJET_DB_PROXY_LEGACY_COMPAT = 'true';
    });

    afterAll(() => {
      delete process.env.TOOLJET_DB_PROXY_LEGACY_COMPAT;
    });

    it('should let an end user past the guard for a read', async () => {
      const { tokenCookie } = await login(app, 'proxy-access-end-user@tooljet.io');

      const res = await request
        .agent(app.getHttpServer())
        .get(`/api/tooljet-db/proxy/${uuidv4()}`)
        .set({ Cookie: tokenCookie, 'tj-workspace-id': orgId });

      expect(res.statusCode).toBe(404);
      expect(res.body.message).toBe('Table not found');
    });

    it('should let an end user past the guard for a write', async () => {
      const { tokenCookie } = await login(app, 'proxy-access-end-user@tooljet.io');

      const res = await request
        .agent(app.getHttpServer())
        .post(`/api/tooljet-db/proxy/${uuidv4()}`)
        .set({ Cookie: tokenCookie, 'tj-workspace-id': orgId })
        .send({ name: 'x' });

      expect(res.statusCode).toBe(404);
      expect(res.body.message).toBe('Table not found');
    });

    it('should still refuse a caller without a session', async () => {
      const res = await request
        .agent(app.getHttpServer())
        .get(`/api/tooljet-db/proxy/${uuidv4()}`)
        .set({ 'tj-workspace-id': orgId });

      expect([401, 403]).toContain(res.statusCode);
    });
  });

  describe('ALL /api/tooljet-db/proxy/:tableId | end user with a data query', () => {
    const asEndUser = async (req: request.Test, dataQueryId: string) => {
      const { tokenCookie } = await login(app, 'proxy-access-end-user@tooljet.io');
      return req.set({ Cookie: tokenCookie, 'tj-workspace-id': orgId, 'data-query-id': dataQueryId });
    };
    const http = () => request.agent(app.getHttpServer());

    it("should let a read query through for its own table's rows", async () => {
      const res = await asEndUser(http().get(`/api/tooljet-db/proxy/${tableX}`), readQueryId);

      expect(res.statusCode).not.toBe(403);
    });

    it('should 403 a read query used on another table', async () => {
      const res = await asEndUser(http().get(`/api/tooljet-db/proxy/${tableY}`), readQueryId);

      expect(res.statusCode).toBe(403);
    });

    it('should 403 a read query used to write its own table', async () => {
      const res = await asEndUser(http().patch(`/api/tooljet-db/proxy/${tableX}?id=eq.1`), readQueryId);

      expect(res.statusCode).toBe(403);
    });

    it('should 403 a read query that embeds another table', async () => {
      const res = await asEndUser(http().get(`/api/tooljet-db/proxy/${tableX}?select=*,${tableY}(*)`), readQueryId);

      expect(res.statusCode).toBe(403);
    });

    it("should 403 a data query from another workspace's app", async () => {
      const res = await asEndUser(http().get(`/api/tooljet-db/proxy/${tableX}`), otherWorkspaceQueryId);

      expect(res.statusCode).toBe(403);
    });
  });
});
