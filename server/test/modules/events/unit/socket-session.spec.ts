import { EventEmitter } from 'events';
import http from 'http';
import {
  authenticateSocketSession,
  SOCKET_AUTH_FAILED,
  SOCKET_RETRY_LATER,
  SOCKET_SESSION_RECHECK_MS,
} from 'src/modules/events/socket-session';
import type { SessionUtilService, SocketPrincipal } from '@modules/session/util.service';

/**
 * A socket authenticates from its handshake cookie, then re-checks its session every five minutes while open.
 * A denied session closes it with 4000 (the client stops reconnecting); a temporary failure closes it with
 * 1011 (the client reconnects and is checked again). A socket that closes mid-check starts no timer.
 */
describe('authenticateSocketSession', () => {
  const PRINCIPAL: SocketPrincipal = { userId: 'u1', organizationIds: ['o1'] };
  const request = { headers: { cookie: 'tj_auth_token=jwt' } } as unknown as http.IncomingMessage;

  class FakeSocket extends EventEmitter {
    closedWith: number[] = [];
    close(code?: number) {
      this.closedWith.push(code);
      this.emit('close');
    }
  }

  let socket: FakeSocket;
  let authenticateSocket: jest.Mock;
  const service = () => ({ authenticateSocket }) as unknown as SessionUtilService;

  beforeEach(() => {
    jest.useFakeTimers();
    socket = new FakeSocket();
    authenticateSocket = jest.fn();
  });

  afterEach(() => {
    jest.useRealTimers();
    jest.resetAllMocks();
  });

  const tick = async () => {
    await jest.advanceTimersByTimeAsync(SOCKET_SESSION_RECHECK_MS);
  };

  it('should return the principal for a live session', async () => {
    authenticateSocket.mockResolvedValue(PRINCIPAL);

    await expect(authenticateSocketSession(service(), socket, request)).resolves.toEqual(PRINCIPAL);
  });

  it('should return null without a cookie or for a denied session, and start no re-check', async () => {
    authenticateSocket.mockResolvedValue(null);

    await expect(authenticateSocketSession(service(), socket, request)).resolves.toBeNull();
    await expect(
      authenticateSocketSession(service(), socket, { headers: {} } as http.IncomingMessage)
    ).resolves.toBeNull();
    await tick();

    expect(authenticateSocket).toHaveBeenCalledTimes(1);
  });

  it('should rethrow a temporary failure at connect, so the gateway can close with a retryable code', async () => {
    authenticateSocket.mockRejectedValue(new Error('connection terminated'));

    await expect(authenticateSocketSession(service(), socket, request)).rejects.toThrow('connection terminated');
  });

  it('should start no re-check when the socket closes while the first check is pending', async () => {
    let finish: (value: SocketPrincipal) => void;
    authenticateSocket.mockReturnValueOnce(new Promise((resolve) => (finish = resolve)));

    const pending = authenticateSocketSession(service(), socket, request);
    socket.emit('close');
    finish(PRINCIPAL);

    await expect(pending).resolves.toBeNull();
    await tick();
    await tick();
    expect(authenticateSocket).toHaveBeenCalledTimes(1);
  });

  it('should close with 4000 once the session is revoked, then stop checking', async () => {
    authenticateSocket.mockResolvedValueOnce(PRINCIPAL).mockResolvedValueOnce(PRINCIPAL).mockResolvedValue(null);
    await authenticateSocketSession(service(), socket, request);

    await tick();
    expect(socket.closedWith).toEqual([]);

    await tick();
    expect(socket.closedWith).toEqual([SOCKET_AUTH_FAILED]);

    await tick();
    expect(authenticateSocket).toHaveBeenCalledTimes(3);
  });

  it('should close with the retryable 1011 when a re-check hits a temporary failure', async () => {
    authenticateSocket.mockResolvedValueOnce(PRINCIPAL).mockRejectedValueOnce(new Error('connection terminated'));
    await authenticateSocketSession(service(), socket, request);

    await tick();

    expect(socket.closedWith).toEqual([SOCKET_RETRY_LATER]);
    await tick();
    expect(authenticateSocket).toHaveBeenCalledTimes(2);
  });

  describe('with an access re-check (the app channels)', () => {
    const FRESH: SocketPrincipal = { userId: 'u1', organizationIds: ['o1', 'o2'] };

    it('should re-check access with the fresh principal at each check while the session is live', async () => {
      authenticateSocket.mockResolvedValueOnce(PRINCIPAL).mockResolvedValue(FRESH);
      const recheckAccess = jest.fn().mockResolvedValue(undefined);
      await authenticateSocketSession(service(), socket, request, recheckAccess);

      await tick();
      await tick();

      expect(recheckAccess).toHaveBeenCalledTimes(2);
      expect(recheckAccess).toHaveBeenCalledWith(FRESH);
      expect(socket.closedWith).toEqual([]);
    });

    it('should close with the code the access re-check returns, then stop checking', async () => {
      authenticateSocket.mockResolvedValue(PRINCIPAL);
      const recheckAccess = jest.fn().mockResolvedValue(SOCKET_AUTH_FAILED);
      await authenticateSocketSession(service(), socket, request, recheckAccess);

      await tick();
      await tick();

      expect(socket.closedWith).toEqual([SOCKET_AUTH_FAILED]);
      expect(recheckAccess).toHaveBeenCalledTimes(1);
    });

    it('should close with 1011 when the access re-check fails temporarily', async () => {
      authenticateSocket.mockResolvedValue(PRINCIPAL);
      const recheckAccess = jest.fn().mockRejectedValue(new Error('connection terminated'));
      await authenticateSocketSession(service(), socket, request, recheckAccess);

      await tick();

      expect(socket.closedWith).toEqual([SOCKET_RETRY_LATER]);
    });

    it('should not re-check access once the session is gone', async () => {
      authenticateSocket.mockResolvedValueOnce(PRINCIPAL).mockResolvedValue(null);
      const recheckAccess = jest.fn();
      await authenticateSocketSession(service(), socket, request, recheckAccess);

      await tick();

      expect(socket.closedWith).toEqual([SOCKET_AUTH_FAILED]);
      expect(recheckAccess).not.toHaveBeenCalled();
    });
  });
});
