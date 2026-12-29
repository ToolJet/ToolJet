import * as request from 'supertest';
import { INestApplication } from '@nestjs/common';
import { EventEmitter2 } from '@nestjs/event-emitter';
import {
  createUser,
  createAppWithDependencies,
  initTestApp,
  closeTestApp,
  login,
  markVersionAsReleased,
} from 'test-helper';
import { PluginsServiceSelector } from 'src/modules/data-sources/services/plugin-selector.service';

/** Collects an SSE body as text: supertest does not buffer text/event-stream on its own. */
const collectText = (res: request.Response, cb: (err: Error | null, body: string) => void) => {
  let text = '';
  res.on('data', (chunk) => (text += chunk));
  res.on('end', () => cb(null, text));
};

/** Spies on audit-log events: ResponseInterceptor emits `auditLogEntry`, which the EE listener stores. */
const spyOnAuditEntries = (nestApp: INestApplication) => {
  const emit = jest.spyOn(nestApp.get(EventEmitter2), 'emit');
  return () => emit.mock.calls.filter(([event]) => event === 'auditLogEntry').map(([, entry]) => entry);
};

/** @group platform */
describe('QueryStreamController', () => {
  let app: INestApplication;

  beforeAll(async () => {
    ({ app } = await initTestApp());
  });

  afterEach(() => {
    jest.restoreAllMocks();
  });

  afterAll(async () => {
    await closeTestApp(app);
  }, 60_000);

  // A fake streaming plugin: emits two messages, then the source ends (→ end source_closed).
  const streamingPlugin = () => ({
    run: jest.fn(),
    subscribe: jest.fn(async (_sourceOptions, _queryOptions, _id, _updatedAt, ctx) => {
      ctx.emit([{ value: 1 }, { value: 2 }]);
      await new Promise((resolve) => setTimeout(resolve, 400)); // longer than the 250 ms flush interval
    }),
  });

  async function seed(email: string, { isAppPublic = false } = {}) {
    const admin = await createUser(app, { email, groups: ['all_users', 'admin'] });
    const { application, appVersion, dataQuery, appEnvironments } = await createAppWithDependencies(app, admin.user, {
      name: `stream-${email}`,
      dsName: `data-source-${email}`,
      isAppPublic,
    });
    const environment = appEnvironments.find((env) => env.priority === 1) ?? appEnvironments[0];
    const { tokenCookie } = await login(app, admin.user.email, 'password', admin.organization.id);
    return { admin, application, appVersion, dataQuery, environment, tokenCookie };
  }

  describe('POST /api/data-queries/:id/versions/:versionId/stream/:environmentId | Stream on the builder', () => {
    it('should stream open, messages and end frames', async () => {
      jest
        .spyOn(PluginsServiceSelector.prototype, 'getService')
        .mockResolvedValue(streamingPlugin() as unknown as never);
      const { admin, appVersion, dataQuery, environment, tokenCookie } = await seed('stream-ok@tooljet.io');
      const auditEntries = spyOnAuditEntries(app);

      const response = await request(app.getHttpServer())
        .post(`/api/data-queries/${dataQuery.id}/versions/${appVersion.id}/stream/${environment.id}?mode=edit`)
        .set('tj-workspace-id', admin.organization.id)
        .set('Cookie', tokenCookie)
        .send({ resolvedOptions: {} })
        .buffer(true)
        .parse(collectText);

      expect(response.status).toBe(200);
      expect(response.headers['content-type']).toContain('text/event-stream');
      const body = response.body as string;
      expect(body.indexOf('event: open')).toBeGreaterThanOrEqual(0);
      expect(body.indexOf('event: open')).toBeLessThan(body.indexOf('event: messages'));
      expect(body).toContain('"messages":[{"value":1},{"value":2}]');
      expect(body).toContain('"reason":"source_closed"');
      // One entry per stream, like a run, written when the stream closes.
      expect(auditEntries()).toEqual([
        expect.objectContaining({
          actionType: 'DATA_QUERY_RUN',
          userId: admin.user.id,
          organizationId: admin.organization.id,
          resourceId: dataQuery.id,
          resourceName: dataQuery.name,
          metadata: expect.objectContaining({ status: 'success' }),
        }),
      ]);
    });

    it('should return 400 for a query whose plugin cannot stream', async () => {
      jest
        .spyOn(PluginsServiceSelector.prototype, 'getService')
        .mockResolvedValue({ run: jest.fn() } as unknown as never);
      const { admin, appVersion, dataQuery, environment, tokenCookie } = await seed('stream-400@tooljet.io');
      const auditEntries = spyOnAuditEntries(app);

      const response = await request(app.getHttpServer())
        .post(`/api/data-queries/${dataQuery.id}/versions/${appVersion.id}/stream/${environment.id}?mode=edit`)
        .set('tj-workspace-id', admin.organization.id)
        .set('Cookie', tokenCookie)
        .send({ resolvedOptions: {} });

      expect(response.status).toBe(400);
      expect(response.headers['content-type']).toContain('application/json');
      expect(auditEntries()).toEqual([]);
    });

    it('should return 401 without a session', async () => {
      const { appVersion, dataQuery, environment } = await seed('stream-anon@tooljet.io');

      const response = await request(app.getHttpServer())
        .post(`/api/data-queries/${dataQuery.id}/versions/${appVersion.id}/stream/${environment.id}`)
        .send({ resolvedOptions: {} });

      expect(response.status).toBe(401);
    });

    it("should refuse another workspace's user exactly like the run route does", async () => {
      jest
        .spyOn(PluginsServiceSelector.prototype, 'getService')
        .mockResolvedValue(streamingPlugin() as unknown as never);
      const { appVersion, dataQuery, environment } = await seed('stream-owner@tooljet.io');
      const other = await createUser(app, { email: 'stream-other@tooljet.io', groups: ['all_users', 'admin'] });
      const { tokenCookie } = await login(app, other.user.email, 'password', other.organization.id);
      const auditEntries = spyOnAuditEntries(app);

      const stream = await request(app.getHttpServer())
        .post(`/api/data-queries/${dataQuery.id}/versions/${appVersion.id}/stream/${environment.id}`)
        .set('tj-workspace-id', other.organization.id)
        .set('Cookie', tokenCookie)
        .send({ resolvedOptions: {} });
      const run = await request(app.getHttpServer())
        .post(`/api/data-queries/${dataQuery.id}/versions/${appVersion.id}/run/${environment.id}`)
        .set('tj-workspace-id', other.organization.id)
        .set('Cookie', tokenCookie)
        .send({ resolvedOptions: {} });

      expect(stream.status).toBeGreaterThanOrEqual(400);
      expect(stream.status).toBe(run.status);
      // Neither refusal is audited.
      expect(auditEntries()).toEqual([]);
    });
  });

  describe('POST /api/data-queries/:id/stream | Stream in a viewer', () => {
    it('should stream to an anonymous viewer of a public app', async () => {
      jest
        .spyOn(PluginsServiceSelector.prototype, 'getService')
        .mockResolvedValue(streamingPlugin() as unknown as never);
      const { application, appVersion, dataQuery } = await seed('stream-public@tooljet.io', { isAppPublic: true });
      // Anonymous callers reach only the released version of a public app.
      await markVersionAsReleased(application.id, appVersion.id);

      const response = await request(app.getHttpServer())
        .post(`/api/data-queries/${dataQuery.id}/stream`)
        .send({ resolvedOptions: {} })
        .buffer(true)
        .parse(collectText);

      expect(response.status).toBe(200);
      expect(response.body as string).toContain('"reason":"source_closed"');
    });

    it('should return 401 to an anonymous caller on a private app', async () => {
      const { dataQuery } = await seed('stream-private@tooljet.io');

      const response = await request(app.getHttpServer())
        .post(`/api/data-queries/${dataQuery.id}/stream`)
        .send({ resolvedOptions: {} });

      expect(response.status).toBe(401);
    });
  });
});
