/**
 * Each WebSocket gateway authenticates its handshake cookie against the live session, like an HTTP request,
 * and the collaboration channels admit exactly who may open the app's builder.
 *
 * @group platform
 */
import { AddressInfo } from 'net';
import { INestApplication } from '@nestjs/common';
import * as supertest from 'supertest';
import { WebSocket } from 'ws';
import * as Y from 'yjs';
import * as encoding from 'lib0/encoding';
import {
  addAppToFolder,
  createApplication,
  createFolder,
  createGroupPermission,
  createUser,
  createUserGroupPermissions,
  findEntityOrFail,
  grantFolderPermission,
  grantModulePermission,
  initTestApp,
  closeTestApp,
  login,
  logout,
} from 'test-helper';
import { DataSource } from 'typeorm';
import { getDataSourceToken } from '@nestjs/typeorm';
import { App } from 'src/entities/app.entity';
import { GroupPermissions } from 'src/entities/group_permissions.entity';
import { GroupUsers } from 'src/entities/group_users.entity';
import { Organization } from 'src/entities/organization.entity';
import { APP_TYPES } from '@modules/apps/constants';
import { ResourceType } from '@modules/group-permissions/constants';
import { SessionModule } from '@modules/session/module';
import { RedisService } from '@modules/redis/service';
import { YjsGateway } from '@modules/events/yjs.gateway';
import { EventsGateway } from '@modules/events/events.gateway';
import { NotificationsGateway } from '@modules/events/notifications.gateway';
import { CollaborationAccessService } from '@modules/events/collaboration-access.service';
import { SOCKET_SESSION_RECHECK_MS } from '@modules/events/socket-session';

class SocketGatewaysTestModule {}

type Outcome = { closedWith?: number; messages: string[]; frames: Buffer[] };

// A y-websocket "update" frame ([messageSync][update][update bytes]) that sets `key` in the shared map.
const documentChangeFrame = (key: string) => {
  const doc = new Y.Doc();
  doc.getMap('updates').set(key, true);
  const encoder = encoding.createEncoder();
  encoding.writeVarUint(encoder, 0);
  encoding.writeVarUint(encoder, 2);
  encoding.writeVarUint8Array(encoder, Y.encodeStateAsUpdate(doc));
  return Buffer.from(encoding.toUint8Array(encoder));
};

// Polls a condition (up to ~3s), for state the server reaches asynchronously.
const waitFor = async (check: () => boolean) => {
  for (let i = 0; i < 60 && !check(); i++) await new Promise((resolve) => setTimeout(resolve, 50));
  if (!check()) throw new Error('condition not reached');
};

describe('WebSocket gateways | session and app authorization', () => {
  let app: INestApplication;
  let baseUrl: string;
  let editorApp: App;
  let folderApp: App;
  let sharedModule: App;
  let workspace: Organization;
  let workspaceId: string;
  let folderEditorCookie: string;
  let moduleViewerCookie: string;
  let adminCookie: string;
  let endUserCookie: string;
  let outsiderCookie: string;

  // tj_auth_token=<jwt> from a Set-Cookie list.
  const authCookie = (setCookie: string[]) => setCookie.find((c) => c.startsWith('tj_auth_token=')).split(';')[0];

  beforeAll(async () => {
    ({ app } = await initTestApp({
      freshApp: true,
      // EventsModule skips the gateways in get-context mode, and outside it loads providers from dist/, so
      // the gateways are mounted directly. RedisService only has to resolve: the notifications relay does
      // not subscribe under NODE_ENV=test.
      extraModules: async () => [
        {
          module: SocketGatewaysTestModule,
          imports: [await SessionModule.register({ IS_GET_CONTEXT: true })],
          providers: [
            YjsGateway,
            EventsGateway,
            NotificationsGateway,
            CollaborationAccessService,
            { provide: RedisService, useValue: {} },
          ],
        },
      ],
    }));
    const server = app.getHttpServer();
    await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
    baseUrl = `ws://127.0.0.1:${(server.address() as AddressInfo).port}`;

    const admin = await createUser(app, { email: 'socket-admin@tooljet.io', groups: ['all_users', 'admin'] });
    workspace = admin.organization;
    workspaceId = admin.organization.id;
    await createUser(app, {
      email: 'socket-viewer@tooljet.io',
      groups: ['end-user'],
      organization: admin.organization,
    });
    await createUser(app, { email: 'socket-outsider@tooljet.io', groups: ['all_users', 'admin'] });
    editorApp = await createApplication(app, { user: admin.user, name: 'live app' });

    // Edits one app only through a folder grant - the editor counts that as edit access.
    const folderEditor = await createUser(app, {
      email: 'socket-folder-editor@tooljet.io',
      groups: ['end-user'],
      organization: admin.organization,
    });
    const folderEditors = await createGroupPermission(app, {
      organization: admin.organization,
      group: 'folder-editors',
    });
    await createUserGroupPermissions(app, folderEditor.user, ['folder-editors']);
    const folder = await createFolder(app, {
      name: 'live folder',
      type: APP_TYPES.FRONT_END,
      organizationId: workspaceId,
    });
    folderApp = await createApplication(app, { user: admin.user, name: 'folder app' });
    await addAppToFolder(app, folderApp, folder);
    await grantFolderPermission(app, folderEditors.id, ResourceType.FOLDER, { folderId: folder.id, canEditApps: true });

    // A builder who may only build with modules: the module builder opens read-only for them.
    await createUser(app, {
      email: 'socket-module-viewer@tooljet.io',
      groups: ['builder'],
      organization: admin.organization,
    });
    const builders = await findEntityOrFail(GroupPermissions, { organizationId: workspaceId, name: 'builder' });
    await grantModulePermission(app, builders.id, { read: true });
    sharedModule = await createApplication(app, { user: admin.user, name: 'shared module', type: APP_TYPES.MODULE });

    adminCookie = authCookie((await login(app, 'socket-admin@tooljet.io')).tokenCookie);
    endUserCookie = authCookie((await login(app, 'socket-viewer@tooljet.io')).tokenCookie);
    outsiderCookie = authCookie((await login(app, 'socket-outsider@tooljet.io')).tokenCookie);
    folderEditorCookie = authCookie((await login(app, 'socket-folder-editor@tooljet.io')).tokenCookie);
    moduleViewerCookie = authCookie((await login(app, 'socket-module-viewer@tooljet.io')).tokenCookie);
  });

  afterAll(async () => {
    await closeTestApp(app);
  }, 60_000);

  // Opens a socket, optionally sends frames once open, and reports how it ended after `ms`.
  const observe = (path: string, cookie: string | undefined, frames: (object | Buffer)[] = [], ms = 1500) =>
    new Promise<Outcome>((resolve) => {
      const outcome: Outcome = { messages: [], frames: [] };
      const socket = new WebSocket(`${baseUrl}${path}`, { headers: cookie ? { cookie } : {} });
      socket.on('open', () =>
        frames.forEach((frame) => socket.send(Buffer.isBuffer(frame) ? frame : JSON.stringify(frame)))
      );
      socket.on('message', (data: Buffer) => {
        outcome.messages.push(data.toString());
        outcome.frames.push(data);
      });
      socket.on('close', (code) => {
        outcome.closedWith = code;
        resolve(outcome);
      });
      setTimeout(() => {
        socket.close();
        resolve(outcome);
      }, ms);
    });

  // The editor's own access check, which the socket must agree with.
  const editorAccessStatus = async (cookie: string, appId: string) =>
    (
      await supertest(app.getHttpServer())
        .get(`/api/apps/validate-private-app-access/${appId}?access_type=edit`)
        .set('tj-workspace-id', workspaceId)
        .set('Cookie', cookie)
    ).statusCode;

  describe('/yjs | joining an app document', () => {
    const yjs = (cookie: string, appId = editorApp.id, frames: Buffer[] = [], ms?: number) =>
      observe('/yjs', cookie && `${cookie}; app_id=${appId}`, frames, ms);

    it('should let a user who can edit the app join', async () => {
      const outcome = await yjs(adminCookie);
      expect(outcome.closedWith).not.toBe(4000);
      expect(outcome.messages.length).toBeGreaterThan(0); // the y-websocket sync handshake
    });

    it('should refuse a user from another workspace', async () => {
      expect((await yjs(outsiderCookie)).closedWith).toBe(4000);
    });

    it('should refuse an end user who cannot edit the app', async () => {
      expect((await yjs(endUserCookie)).closedWith).toBe(4000);
    });

    it('should let a user who edits the app through a folder grant join, as the editor does', async () => {
      expect(await editorAccessStatus(folderEditorCookie, folderApp.id)).toBe(200);

      const outcome = await yjs(folderEditorCookie, folderApp.id);

      expect(outcome.closedWith).not.toBe(4000);
      expect(outcome.messages.length).toBeGreaterThan(0);
    });

    it('should let a builder who can only build with a module join its document, as the editor does', async () => {
      expect(await editorAccessStatus(moduleViewerCookie, sharedModule.id)).toBe(200);

      const outcome = await yjs(moduleViewerCookie, sharedModule.id);

      expect(outcome.closedWith).not.toBe(4000);
      expect(outcome.messages.length).toBeGreaterThan(0);
    });

    it('should close an open editor socket at its next check once the user loses the app permission', async () => {
      // A user who edits one app only through a folder grant, removed from that group while connected.
      const revokedEditor = await createUser(app, {
        email: 'socket-revoked-editor@tooljet.io',
        groups: ['end-user'],
        organization: workspace,
      });
      const [membership] = await createUserGroupPermissions(app, revokedEditor.user, ['folder-editors']);
      const { tokenCookie } = await login(app, 'socket-revoked-editor@tooljet.io');
      expect(await editorAccessStatus(authCookie(tokenCookie), folderApp.id)).toBe(200);

      // The five-minute re-check is captured from setInterval and run by hand, as in the session test below.
      const setIntervalSpy = jest.spyOn(global, 'setInterval');
      const socket = new WebSocket(`${baseUrl}/yjs`, {
        headers: { cookie: `${authCookie(tokenCookie)}; app_id=${folderApp.id}` },
      });
      const closed = new Promise<number>((resolve) => socket.on('close', (code) => resolve(code)));
      await new Promise((resolve) => socket.on('message', resolve)); // joined: the sync handshake arrived
      const recheckCall = setIntervalSpy.mock.calls.findIndex(([, ms]) => ms === SOCKET_SESSION_RECHECK_MS);
      const recheck = setIntervalSpy.mock.calls[recheckCall][0] as () => Promise<void>;
      setIntervalSpy.mockRestore();

      await recheck(); // still allowed: stays open
      expect(socket.readyState).toBe(WebSocket.OPEN);

      await app.get<DataSource>(getDataSourceToken('default')).getRepository(GroupUsers).delete(membership.id);
      expect(await editorAccessStatus(authCookie(tokenCookie), folderApp.id)).toBe(403);
      await recheck(); // the next check after the permission is gone

      expect(await closed).toBe(4000);
    });

    it("should relay an editor's document changes but drop a read-only participant's", async () => {
      const hasChange = (outcome: Outcome, key: string) => outcome.frames.some((frame) => frame.includes(key));
      const listener = yjs(adminCookie, sharedModule.id, [], 4000);
      await new Promise((resolve) => setTimeout(resolve, 1000)); // the listener has joined

      await yjs(moduleViewerCookie, sharedModule.id, [documentChangeFrame('from-read-only')]);
      await yjs(adminCookie, sharedModule.id, [documentChangeFrame('from-editor')]);

      const received = await listener;
      expect(hasChange(received, 'from-editor')).toBe(true);
      expect(hasChange(received, 'from-read-only')).toBe(false);
    });
  });

  describe('/ws/notifications | session', () => {
    it('should keep a socket with a live session open', async () => {
      expect((await observe('/ws/notifications', adminCookie)).closedWith).not.toBe(4000);
    });

    it('should refuse a token whose session was logged out', async () => {
      const { tokenCookie } = await login(app, 'socket-admin@tooljet.io');
      await logout(app, tokenCookie, workspaceId);

      expect((await observe('/ws/notifications', authCookie(tokenCookie))).closedWith).toBe(4000);
    });

    it('should close an open socket at its next check once the session is revoked, then stop checking', async () => {
      // The five-minute re-check is captured from setInterval and run by hand: a fake clock would also stall
      // the database and socket I/O this test needs.
      const setIntervalSpy = jest.spyOn(global, 'setInterval');
      const clearIntervalSpy = jest.spyOn(global, 'clearInterval');
      const { tokenCookie } = await login(app, 'socket-admin@tooljet.io');

      const socket = new WebSocket(`${baseUrl}/ws/notifications`, { headers: { cookie: authCookie(tokenCookie) } });
      const closed = new Promise<number>((resolve) => socket.on('close', (code) => resolve(code)));
      await new Promise((resolve) => socket.on('open', resolve));
      let recheckCall: number;
      await waitFor(() => {
        recheckCall = setIntervalSpy.mock.calls.findIndex(([, ms]) => ms === SOCKET_SESSION_RECHECK_MS);
        return recheckCall >= 0;
      });
      const recheck = setIntervalSpy.mock.calls[recheckCall][0] as () => Promise<void>;
      const handle = setIntervalSpy.mock.results[recheckCall].value;

      await recheck(); // still a live session: stays open
      await logout(app, tokenCookie, workspaceId);
      await recheck(); // the next check after the logout

      expect(await closed).toBe(4000);
      await waitFor(() => clearIntervalSpy.mock.calls.some(([h]) => h === handle));
      setIntervalSpy.mockRestore();
      clearIntervalSpy.mockRestore();
    });
  });

  describe('/ws | editor events', () => {
    it('should refuse a socket without a session', async () => {
      expect((await observe('/ws', undefined)).closedWith).toBe(4000);
    });

    it('should deliver events only to subscribers who can edit the app', async () => {
      const subscribe = { event: 'subscribe', data: editorApp.id };
      const listener = observe('/ws', adminCookie, [subscribe], 3000);
      const outsider = observe('/ws', outsiderCookie, [subscribe], 3000);

      await new Promise((resolve) => setTimeout(resolve, 1000)); // both subscriptions settle
      await observe('/ws', adminCookie, [
        subscribe,
        { event: 'events', data: { appId: editorApp.id, message: 'hello' } },
      ]);

      expect((await listener).messages).toContain('hello');
      expect((await outsider).messages).not.toContain('hello');
    });

    it('should not relay events from a sender who did not subscribe to that app', async () => {
      const listener = observe('/ws', adminCookie, [{ event: 'subscribe', data: editorApp.id }], 3000);

      await new Promise((resolve) => setTimeout(resolve, 1000));
      await observe('/ws', outsiderCookie, [
        { event: 'events', data: { appId: editorApp.id, message: 'unsubscribed' } },
      ]);

      expect((await listener).messages).not.toContain('unsubscribed');
    });
  });
});
