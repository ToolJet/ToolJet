/**
 * Who may call the HTTP `/proxy/*` passthrough. App queries never use this route - they reach
 * PostgREST in-process - so it serves only the TJDB dashboard and the App Builder editor, both
 * admin/builder surfaces. An end user must not get raw row access to any table by calling it.
 *
 * @group database
 */
import { INestApplication } from '@nestjs/common';
import * as request from 'supertest';
import { v4 as uuidv4 } from 'uuid';
import { createUser, initTestApp, login, closeTestApp, ensureAppEnvironments } from 'test-helper';

describe('TooljetDb proxy access', () => {
  let app: INestApplication;
  let orgId: string;
  let organization: any;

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
    });
  });
});
