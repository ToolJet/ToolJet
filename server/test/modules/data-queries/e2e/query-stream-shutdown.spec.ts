import * as request from 'supertest';
import { INestApplication } from '@nestjs/common';
import { createUser, createAppWithDependencies, initTestApp, closeTestApp, login } from 'test-helper';
import { PluginsServiceSelector } from 'src/modules/data-sources/services/plugin-selector.service';
import type { SubscribeContext } from '@tooljet/plugins/dist/packages/common/lib';

/**
 * QueryStreamService is built by a factory provider (module.ts), not class injection. This pins that Nest still
 * treats it as a provider instance and calls its beforeApplicationShutdown on app.close() (what SIGTERM does in
 * main.ts), so open streams end with server_shutdown instead of holding the HTTP server open.
 * A fresh app, because closing the shared cached app would break every later spec.
 */
/** @group platform */
describe('QueryStreamController on server shutdown', () => {
  let app: INestApplication;

  beforeAll(async () => {
    ({ app } = await initTestApp({ freshApp: true }));
  });

  afterEach(() => {
    jest.restoreAllMocks();
  });

  afterAll(async () => {
    await closeTestApp(app);
  }, 60_000);

  it('should end an open stream with server_shutdown when the app closes', async () => {
    // A source that never ends on its own: it waits for the abort signal.
    const plugin = {
      run: jest.fn(),
      subscribe: jest.fn(
        (_sourceOptions: object, _queryOptions: object, _id: string, _updatedAt: unknown, ctx: SubscribeContext) =>
          new Promise<void>((resolve) => ctx.signal.addEventListener('abort', () => resolve()))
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
    const response = request(app.getHttpServer())
      .post(`/api/data-queries/${dataQuery.id}/versions/${appVersion.id}/stream/${appEnvironments[0].id}?mode=edit`)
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
    await app.close();

    const body = (await response).body as string;
    expect(body).toContain('"reason":"server_shutdown"');
    expect(plugin.subscribe.mock.calls[0][4].signal.aborted).toBe(true);
  }, 30_000);
});
