import { INestApplication } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { AddressInfo } from 'net';
import { WebSocket } from 'ws';
import { App } from '@entities/app.entity';
import { EventsModule } from '@modules/events/module';
import {
  closeTestApp,
  createAdmin,
  createApplication,
  createBuilder,
  createEndUser,
  initTestApp,
  logout,
  TestUser,
} from 'test-helper';

const HOST = 'http://localhost:8082';
const AUTH_FAILED = 4000;
const CLIENT_CLOSED = 1000;

type SocketOutcome = { code: number; receivedFrame: boolean };

/**
 * @group platform
 */
describe('Realtime sockets', () => {
  let app: INestApplication;
  let port: number;
  let victimAdmin: TestUser;
  let victimApp: App;

  const sessionCookie = (user: TestUser) => user.cookie.map((c) => c.split(';')[0]).join('; ');

  /** Opens a socket; a refused one closes with 4000, an accepted one is closed by us after a short wait. */
  const openSocket = (path: string, cookie: string, origin = HOST): Promise<SocketOutcome> =>
    new Promise((resolve) => {
      const socket = new WebSocket(`ws://127.0.0.1:${port}${path}`, { headers: { cookie, origin } });
      let receivedFrame = false;
      const stop = setTimeout(() => socket.close(CLIENT_CLOSED), 1500);
      socket.on('message', () => {
        receivedFrame = true;
        socket.close(CLIENT_CLOSED);
      });
      socket.on('error', () => undefined);
      socket.on('close', (code) => {
        clearTimeout(stop);
        resolve({ code, receivedFrame });
      });
    });

  const openEditorRoom = (user: TestUser, appId: string, origin?: string) =>
    openSocket('/yjs', `${sessionCookie(user)}; app_id=${appId}`, origin);

  beforeAll(async () => {
    ({ app } = await initTestApp({
      freshApp: true,
      extraModules: async () => [await EventsModule.register({ IS_GET_CONTEXT: true }, true)],
    }));
    // Pin the origin policy: a local .env may open every origin with ENABLE_CORS=true.
    const config = app.get(ConfigService);
    const read = config.get.bind(config);
    jest
      .spyOn(config, 'get')
      .mockImplementation(((key: string) => ({ ENABLE_CORS: 'false', TOOLJET_HOST: HOST })[key] ?? read(key)) as never);
    await new Promise<void>((resolve) => app.getHttpServer().listen(0, resolve));
    port = (app.getHttpServer().address() as AddressInfo).port;

    victimAdmin = await createAdmin(app, 'victim-admin@tooljet.io');
    victimApp = await createApplication(app, { name: 'victim app', user: victimAdmin.user as never });
  });

  afterAll(async () => {
    await closeTestApp(app);
  }, 60000);

  describe('/yjs | live editing room', () => {
    it('should sync the app document to an admin of its workspace', async () => {
      await expect(openEditorRoom(victimAdmin, victimApp.id)).resolves.toEqual({
        code: CLIENT_CLOSED,
        receivedFrame: true,
      });
    });

    it('should refuse a user from another workspace, with no document data', async () => {
      const outsider = await createAdmin(app, 'outsider@tooljet.io');

      await expect(openEditorRoom(outsider, victimApp.id)).resolves.toEqual({
        code: AUTH_FAILED,
        receivedFrame: false,
      });
    });

    it('should refuse an end user of the same workspace', async () => {
      const endUser = await createEndUser(app, 'end-user@tooljet.io', { workspace: victimAdmin.workspace });

      await expect(openEditorRoom(endUser, victimApp.id)).resolves.toMatchObject({ code: AUTH_FAILED });
    });

    it('should refuse an upgrade from a foreign origin', async () => {
      await expect(openEditorRoom(victimAdmin, victimApp.id, 'https://evil.example')).resolves.toMatchObject({
        code: AUTH_FAILED,
      });
    });
  });

  describe('/ws/notifications | live notifications', () => {
    it('should keep a live session connected', async () => {
      await expect(openSocket('/ws/notifications', sessionCookie(victimAdmin))).resolves.toMatchObject({
        code: CLIENT_CLOSED,
      });
    });

    it('should refuse an upgrade from a foreign origin', async () => {
      await expect(
        openSocket('/ws/notifications', sessionCookie(victimAdmin), 'https://evil.example')
      ).resolves.toMatchObject({ code: AUTH_FAILED });
    });
  });

  describe('after logout', () => {
    it('should refuse the old session cookie on every socket', async () => {
      const builder = await createBuilder(app, 'logged-out@tooljet.io', { workspace: victimAdmin.workspace });
      await expect(openSocket('/ws/notifications', sessionCookie(builder))).resolves.toMatchObject({
        code: CLIENT_CLOSED,
      });

      await logout(app, builder.cookie, builder.workspace.id);

      await expect(openSocket('/ws/notifications', sessionCookie(builder))).resolves.toMatchObject({
        code: AUTH_FAILED,
      });
      await expect(openEditorRoom(builder, victimApp.id)).resolves.toMatchObject({ code: AUTH_FAILED });
    });
  });
});
