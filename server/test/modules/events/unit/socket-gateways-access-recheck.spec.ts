/// <reference types="jest" />
import { EventEmitter } from 'events';
import http from 'http';
import { YjsGateway } from '@modules/events/yjs.gateway';
import { EventsGateway } from '@modules/events/events.gateway';
import { SessionUtilService, SocketPrincipal } from '@modules/session/util.service';
import { CollaborationAccessService } from '@modules/events/collaboration-access.service';
import { SOCKET_AUTH_FAILED, SOCKET_RETRY_LATER, SOCKET_SESSION_RECHECK_MS } from '@modules/events/socket-session';

jest.mock('y-websocket/bin/utils', () => ({ setupWSConnection: jest.fn() }));

/**
 * The app channels re-read the app permission at each periodic session check. Losing it closes the socket
 * with 4000. On the Yjs document, a move between edit and read-only reconnects (1011), so the socket rejoins
 * with the right filter; on the events channel it only changes whether the socket may send.
 *
 * @group platform
 */
describe('WebSocket gateways | app permission re-check', () => {
  const APP_ID = '11111111-1111-1111-1111-111111111111';
  const PRINCIPAL: SocketPrincipal = { userId: 'u1', organizationIds: ['o1'] };
  const request = { headers: { cookie: `tj_auth_token=jwt; app_id=${APP_ID}` } } as unknown as http.IncomingMessage;

  class FakeSocket extends EventEmitter {
    readyState = 1; // OPEN
    closedWith: number[] = [];
    send = jest.fn();
    close(code?: number) {
      this.closedWith.push(code);
      this.readyState = 3;
      this.emit('close');
    }
  }

  let socket: FakeSocket;
  let getAccess: jest.Mock;
  const sessionService = { authenticateSocket: jest.fn() } as unknown as SessionUtilService;
  const withAccess = <T extends object>(gateway: T) =>
    Object.assign(gateway, { collaborationAccess: { getAccess } as unknown as CollaborationAccessService });
  const tick = () => jest.advanceTimersByTimeAsync(SOCKET_SESSION_RECHECK_MS);

  beforeEach(() => {
    jest.useFakeTimers();
    socket = new FakeSocket();
    getAccess = jest.fn();
    (sessionService.authenticateSocket as jest.Mock).mockResolvedValue(PRINCIPAL);
  });

  afterEach(() => {
    jest.useRealTimers();
    jest.resetAllMocks();
  });

  describe('Yjs document', () => {
    const connect = () =>
      withAccess(new YjsGateway(sessionService, { log: jest.fn(), error: jest.fn() } as never)).handleConnection(
        socket as never,
        request
      );

    it('should stay joined while the access is unchanged', async () => {
      getAccess.mockResolvedValue('edit');
      await connect();

      await tick();

      expect(getAccess).toHaveBeenCalledTimes(2);
      expect(socket.closedWith).toEqual([]);
    });

    it('should close with 4000 once the user loses the app permission', async () => {
      getAccess.mockResolvedValueOnce('edit').mockResolvedValue(null);
      await connect();

      await tick();

      expect(socket.closedWith).toEqual([SOCKET_AUTH_FAILED]);
    });

    it('should reconnect (1011) when edit access becomes read-only, to rejoin read-only', async () => {
      getAccess.mockResolvedValueOnce('edit').mockResolvedValue('read');
      await connect();

      await tick();

      expect(socket.closedWith).toEqual([SOCKET_RETRY_LATER]);
    });
  });

  describe('events channel (/ws)', () => {
    type Client = FakeSocket & { appId?: string; canEdit?: boolean };
    const subscribe = async () => {
      const gateway = withAccess(new EventsGateway(sessionService));
      await gateway.handleConnection(socket as never, request);
      await gateway.onSubscribeEvent(socket as never, APP_ID);
      return socket as Client;
    };

    it('should close with 4000 once the subscriber loses the app permission', async () => {
      getAccess.mockResolvedValueOnce('edit').mockResolvedValue(null);
      await subscribe();

      await tick();

      expect(socket.closedWith).toEqual([SOCKET_AUTH_FAILED]);
    });

    it('should stop a subscriber sending once its access becomes read-only, and keep it connected', async () => {
      getAccess.mockResolvedValueOnce('edit').mockResolvedValue('read');
      const client = await subscribe();
      expect(client.canEdit).toBe(true);

      await tick();

      expect(client.canEdit).toBe(false);
      expect(client.appId).toBe(APP_ID);
      expect(socket.closedWith).toEqual([]);
    });

    it('should not check app access for a socket that never subscribed', async () => {
      const gateway = withAccess(new EventsGateway(sessionService));
      await gateway.handleConnection(socket as never, request);

      await tick();

      expect(getAccess).not.toHaveBeenCalled();
      expect(socket.closedWith).toEqual([]);
    });
  });
});
