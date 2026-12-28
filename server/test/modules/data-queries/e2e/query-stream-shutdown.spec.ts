import * as request from 'supertest';
import { INestApplication } from '@nestjs/common';
import { createUser, createAppWithDependencies, initTestApp, closeTestApp, login } from 'test-helper';
import { PluginsServiceSelector } from 'src/modules/data-sources/services/plugin-selector.service';
import type { SubscribeContext } from '@tooljet/plugins/dist/packages/common/lib';

/**
 * QueryStreamService is built by a factory provider (module.ts), not class injection. This pins that Nest still
 * treats it as a provider instance and calls its beforeApplicationShutdown on app.close() (what SIGTERM does in
 * main.ts), so open streams end with server_shutdown instead of holding the HTTP server open.
 * A fresh app, because closing the shared cached app would break every later spec. That also lets this file boot
 * with a per-user limit of 1 (limits are read once at boot) to check the real 429 body.
 */
/** @group platform */
describe('QueryStreamController on server shutdown', () => {
  let app: INestApplication;

  const previousMaxPerUser = process.env.QUERY_STREAM_MAX_PER_USER;

  beforeAll(async () => {
    process.env.QUERY_STREAM_MAX_PER_USER = '1';
    ({ app } = await initTestApp({ freshApp: true }));
  });

  afterEach(() => {
    jest.restoreAllMocks();
  });

  afterAll(async () => {
    if (previousMaxPerUser === undefined) delete process.env.QUERY_STREAM_MAX_PER_USER;
    else process.env.QUERY_STREAM_MAX_PER_USER = previousMaxPerUser;
    await closeTestApp(app);
  }, 60_000);

  it('should refuse a stream over the limit with 429, and end the open one with server_shutdown on close', async () => {
    // A source that connects at once (ready, so the open frame is sent) and never ends on its own.
    const plugin = {
      run: jest.fn(),
      subscribe: jest.fn(
        (_sourceOptions: object, _queryOptions: object, _id: string, _updatedAt: unknown, ctx: SubscribeContext) => {
          ctx.ready?.();
          return new Promise<void>((resolve) => ctx.signal.addEventListener('abort', () => resolve()));
        }
      ),
    };
    jest.spyOn(PluginsServiceSelector.prototype, 'getService').mockResolvedValue(plugin as unknown as never);
    const admin = await createUser(app, { email: 'stream-shutdown@tooljet.io', groups: ['all_users', 'admin'] });
    const { appVersion, dataQuery, appEnvironments } = await createAppWithDependencies(app, admin.user, {
      name: 'stream-shutdown',
      dsName: 'data-source-stream-shutdown',
    });
    const { tokenCookie } = await login(app, admin.user.email, 'password', admin.organization.id);

    let markOpen: () => void;
    const opened = new Promise<void>((resolve) => (markOpen = resolve));
    const path = `/api/data-queries/${dataQuery.id}/versions/${appVersion.id}/stream/${appEnvironments[0].id}?mode=edit`;
    const response = request(app.getHttpServer())
      .post(path)
      .set('tj-workspace-id', admin.organization.id)
      .set('Cookie', tokenCookie)
      .send({ resolvedOptions: {} })
      .buffer(true)
      .parse((res, cb) => {
        let text = '';
        res.on('data', (chunk) => {
          text += chunk;
          if (text.includes('event: open')) markOpen();
        });
        res.on('end', () => cb(null, text));
      })
      .then((res) => res);

    await opened;
    const refused = await request(app.getHttpServer())
      .post(path)
      .set('tj-workspace-id', admin.organization.id)
      .set('Cookie', tokenCookie)
      .send({ resolvedOptions: {} });
    expect(refused.status).toBe(429);
    expect(refused.headers['content-type']).toContain('application/json');
    expect(refused.body).toEqual({
      statusCode: 429,
      timestamp: expect.any(String),
      path,
      message: 'Too many open live queries (user limit)',
      code: 'STREAM_LIMIT',
      limit: 'user',
    });
    expect(plugin.subscribe).toHaveBeenCalledTimes(1);

    await app.close();

    const body = (await response).body as string;
    expect(body).toContain('"reason":"server_shutdown"');
    expect(plugin.subscribe.mock.calls[0][4].signal.aborted).toBe(true);
  }, 30_000);
});
