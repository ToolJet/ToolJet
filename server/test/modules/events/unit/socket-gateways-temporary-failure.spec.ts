/// <reference types="jest" />
import { EventEmitter } from 'events';
import http from 'http';
import { UnauthorizedException } from '@nestjs/common';
import { YjsGateway } from '@modules/events/yjs.gateway';
import { EventsGateway } from '@modules/events/events.gateway';
import { NotificationsGateway } from '@modules/events/notifications.gateway';
import { SessionUtilService } from '@modules/session/util.service';
import { SOCKET_AUTH_FAILED, SOCKET_RETRY_LATER } from '@modules/events/socket-session';

/**
 * A temporary failure while checking a socket's session (the database is unreachable, say) closes the socket
 * with the retryable 1011, so the editor reconnects and is checked again. 4000 — which makes the editor stop
 * reconnecting — is kept for a session or permission that was actually refused.
 *
 * @group platform
 */
describe('WebSocket gateways | temporary failures', () => {
  const request = { headers: { cookie: 'tj_auth_token=jwt; app_id=11111111-1111-1111-1111-111111111111' } };

  class FakeSocket extends EventEmitter {
    readyState = 1; // OPEN
    closedWith: number[] = [];
    close(code?: number) {
      this.closedWith.push(code);
      this.readyState = 3;
      this.emit('close');
    }
  }

  const sessionService = (authenticateSocket: jest.Mock) => ({ authenticateSocket }) as unknown as SessionUtilService;
  const logger = { log: jest.fn(), error: jest.fn() } as never;

  type Gateway = { handleConnection(client: unknown, request: http.IncomingMessage): Promise<void> };
  const gateways: [string, (auth: jest.Mock) => Gateway][] = [
    ['Yjs', (auth) => new YjsGateway(sessionService(auth), logger) as unknown as Gateway],
    ['events (/ws)', (auth) => new EventsGateway(sessionService(auth)) as unknown as Gateway],
    ['notifications', (auth) => new NotificationsGateway(sessionService(auth), {} as never) as unknown as Gateway],
  ];

  afterEach(() => jest.resetAllMocks());

  it.each(gateways)('%s: closes with 1011 when the session check fails temporarily', async (_name, make) => {
    const socket = new FakeSocket();
    const gateway = make(jest.fn().mockRejectedValue(new Error('connection terminated')));

    await gateway.handleConnection(socket, request as unknown as http.IncomingMessage);

    expect(socket.closedWith).toEqual([SOCKET_RETRY_LATER]);
  });

  it.each(gateways)('%s: closes with 4000 when the session is refused', async (_name, make) => {
    const socket = new FakeSocket();
    const gateway = make(jest.fn().mockResolvedValue(null));

    await gateway.handleConnection(socket, request as unknown as http.IncomingMessage);

    expect(socket.closedWith).toEqual([SOCKET_AUTH_FAILED]);
  });
});

describe('SessionUtilService.authenticateSocket', () => {
  const authenticate = (
    validateUserSession: jest.Mock,
    verifyToken = jest.fn().mockReturnValue({ username: 'u', sessionId: 's' })
  ) => SessionUtilService.prototype.authenticateSocket.call({ verifyToken, validateUserSession }, 'jwt');

  it('should return null for a refused session', async () => {
    await expect(authenticate(jest.fn().mockRejectedValue(new UnauthorizedException()))).resolves.toBeNull();
  });

  it('should return null for a token that does not verify', async () => {
    const verifyToken = jest.fn(() => {
      throw new Error('invalid signature');
    });
    await expect(authenticate(jest.fn(), verifyToken)).resolves.toBeNull();
  });

  it('should rethrow a temporary failure instead of treating it as a refusal', async () => {
    await expect(authenticate(jest.fn().mockRejectedValue(new Error('connection terminated')))).rejects.toThrow(
      'connection terminated'
    );
  });
});
