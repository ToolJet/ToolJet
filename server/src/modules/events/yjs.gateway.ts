import http from 'http';
import { Inject } from '@nestjs/common';
import { WebSocketGateway, WebSocketServer, OnGatewayConnection, OnGatewayDisconnect } from '@nestjs/websockets';
import { Server, WebSocket } from 'ws';
import { setupWSConnection } from 'y-websocket/bin/utils';
import { maybeSetSubPath } from '../../helpers/utils.helper';
import { SessionUtilService, SocketPrincipal } from '@modules/session/util.service';
import { TransactionLogger } from '@modules/logging/service';
import { CollaborationAccess, CollaborationAccessService } from './collaboration-access.service';
import {
  authenticateSocketSession,
  closeAfterAuthError,
  readCookie,
  SOCKET_AUTH_FAILED,
  SOCKET_RETRY_LATER,
} from './socket-session';

type MessageListener = (...frame: unknown[]) => void;

// y-protocols framing: [messageSync = 0][syncStep2 = 1 | update = 2][...] carries document changes. Sync
// step 1 (a state request) and awareness (presence, type 1) change nothing. Each tag is one varUint byte.
const isDocumentChange = (frame: unknown): boolean => {
  const bytes = frame instanceof ArrayBuffer ? new Uint8Array(frame) : (frame as Uint8Array | undefined);
  return bytes?.[0] === 0 && (bytes[1] === 1 || bytes[1] === 2);
};

// Re-routes the message listeners setupWSConnection attached so a read-only participant still syncs and
// shows presence, but whatever it sends to change the document is dropped.
const dropDocumentChanges = (connection: WebSocket, ownListeners: Set<unknown>) => {
  const yjsListeners = (connection.listeners('message') as MessageListener[]).filter((l) => !ownListeners.has(l));
  yjsListeners.forEach((listener) => connection.off('message', listener));
  connection.on('message', (...frame: unknown[]) => {
    if (!isDocumentChange(frame[0])) yjsListeners.forEach((listener) => listener.apply(connection, frame));
  });
};

@WebSocketGateway({ path: maybeSetSubPath('/yjs') })
export class YjsGateway implements OnGatewayConnection, OnGatewayDisconnect {
  constructor(
    protected readonly sessionUtilService: SessionUtilService,
    protected readonly transactionLogger: TransactionLogger
  ) {}

  // Property-injected so subclasses keep their constructors.
  @Inject(CollaborationAccessService)
  protected readonly collaborationAccess: CollaborationAccessService;

  @WebSocketServer()
  server: Server;

  // The document joined is the app id from the client's app_id cookie: whoever can open that app's
  // builder may join. Someone who may only view it (a module shared to build with) joins read-only.
  protected authenticate = async (connection: WebSocket, request: http.IncomingMessage) => {
    // y-websocket attaches its handlers only once we call setupWSConnection; hold what arrives before.
    const pending: unknown[][] = [];
    const hold = (...frame: unknown[]) => pending.push(frame);
    connection.on('message', hold);

    try {
      const appId = readCookie(request, 'app_id');
      const joined: { access?: CollaborationAccess } = {};
      // Each periodic check also re-reads the app permission: losing it ends the socket (4000); a change
      // between edit and read-only reconnects it (1011), so it rejoins with what it may do now.
      const recheckAccess = async (current: SocketPrincipal) => {
        const now = await this.collaborationAccess.getAccess(current, appId);
        if (!now) return SOCKET_AUTH_FAILED;
        return now === joined.access ? undefined : SOCKET_RETRY_LATER;
      };
      const principal = await authenticateSocketSession(this.sessionUtilService, connection, request, recheckAccess);
      const access = principal && (await this.collaborationAccess.getAccess(principal, appId));
      joined.access = access || undefined;
      if (!access) {
        connection.close(SOCKET_AUTH_FAILED);
        return;
      }
      // The tab may have closed while access was checked; never join a room for a closed socket.
      if (connection.readyState !== WebSocket.OPEN) return;

      connection.off('message', hold);
      const ownListeners = new Set(connection.listeners('message'));
      setupWSConnection(connection, request, { docName: appId });
      if (access === 'read') dropDocumentChanges(connection, ownListeners);
      pending.forEach((frame) => connection.emit('message', ...frame));
      this.transactionLogger.log(`User connected with app-id: ${appId}`);
    } catch (error) {
      // A temporary failure (the database unreachable, say): the editor reconnects and is checked again.
      this.transactionLogger.error('Error during WebSocket authentication', error);
      closeAfterAuthError(connection);
    }
  };

  protected onConnection = (connection: WebSocket, request: http.IncomingMessage) => {
    return this.authenticate(connection, request);
  };

  handleConnection(client: WebSocket, request: http.IncomingMessage): Promise<void> {
    return this.onConnection(client, request);
  }

  handleDisconnect(_client: WebSocket): void {}
}
