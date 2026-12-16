import http from 'http';
import type { SessionUtilService, SocketPrincipal } from '@modules/session/util.service';

// Close code telling the client not to reconnect: its credentials will not get better by retrying.
export const SOCKET_AUTH_FAILED = 4000;

// Close code for a temporary failure while checking the session: the client reconnects and is checked again.
export const SOCKET_RETRY_LATER = 1011;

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
 * while the socket is open and closes the socket once the session is gone (4000), or with 1011 when a
 * re-check fails temporarily. Null when the session is refused up front or the socket closed meanwhile;
 * a temporary failure up front is thrown, for the gateway to close with 1011.
 */
export async function authenticateSocketSession(
  sessionUtilService: SessionUtilService,
  socket: ClosableSocket,
  request: http.IncomingMessage | undefined
): Promise<SocketPrincipal | null> {
  // Listen before the first await: a tab closed during the check must not leave a timer behind.
  const state: { closed: boolean; recheck?: ReturnType<typeof setInterval> } = { closed: false };
  socket.once('close', () => {
    state.closed = true;
    if (state.recheck) clearInterval(state.recheck);
  });

  const token = readCookie(request, 'tj_auth_token');
  const principal = token ? await sessionUtilService.authenticateSocket(token) : null;
  if (!principal || state.closed) return null;

  state.recheck = setInterval(async () => {
    try {
      if (!(await sessionUtilService.authenticateSocket(token, { readOnly: true }))) socket.close(SOCKET_AUTH_FAILED);
    } catch {
      socket.close(SOCKET_RETRY_LATER);
    }
  }, SOCKET_SESSION_RECHECK_MS);
  state.recheck.unref?.();

  return principal;
}

/** Closes a socket whose authentication threw: a temporary failure, so the client may retry. */
export const closeAfterAuthError = (socket: ClosableSocket) => socket.close(SOCKET_RETRY_LATER);
