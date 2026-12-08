import http from 'http';
import type { SessionUtilService, SocketPrincipal } from '@modules/session/util.service';

// Close code telling the client not to reconnect: its credentials will not get better by retrying.
export const SOCKET_AUTH_FAILED = 4000;

// How often an open socket re-checks its session, so a logout, revocation or deactivation also ends it.
export const SOCKET_SESSION_RECHECK_MS = 5 * 60 * 1000;

export const readCookie = (request: http.IncomingMessage | undefined, name: string): string => {
  const match = `; ${request?.headers?.cookie ?? ''}`.match(`;\\s*${name}=([^;]+)`);
  return match ? match[1] : '';
};

interface ClosableSocket {
  close(code?: number): void;
  once(event: 'close', listener: () => void): unknown;
}

/**
 * Authenticates a socket from its handshake cookie against the live session, then keeps re-checking it
 * while the socket is open and closes the socket once the session is gone. Null when it fails up front.
 */
export async function authenticateSocketSession(
  sessionUtilService: SessionUtilService,
  socket: ClosableSocket,
  request: http.IncomingMessage | undefined
): Promise<SocketPrincipal | null> {
  const token = readCookie(request, 'tj_auth_token');
  const principal = token ? await sessionUtilService.authenticateSocket(token) : null;
  if (!principal) return null;

  const recheck = setInterval(async () => {
    if (!(await sessionUtilService.authenticateSocket(token, { readOnly: true }))) socket.close(SOCKET_AUTH_FAILED);
  }, SOCKET_SESSION_RECHECK_MS);
  recheck.unref?.();
  socket.once('close', () => clearInterval(recheck));

  return principal;
}
