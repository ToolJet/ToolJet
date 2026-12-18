import http from 'http';
import { Inject } from '@nestjs/common';
import {
  ConnectedSocket,
  SubscribeMessage,
  MessageBody,
  WebSocketGateway,
  WebSocketServer,
  OnGatewayConnection,
  OnGatewayDisconnect,
} from '@nestjs/websockets';
import { Server } from 'ws';
import { maybeSetSubPath } from '../../helpers/utils.helper';
import { SessionUtilService, SocketPrincipal } from '@modules/session/util.service';
import { CollaborationAccessService } from './collaboration-access.service';
import { authenticateSocketSession, closeAfterAuthError, SOCKET_AUTH_FAILED } from './socket-session';

interface EventsClient {
  principal?: SocketPrincipal;
  isAuthenticated?: boolean;
  appId?: string;
  canEdit?: boolean;
  // Frames can arrive while these are still running; handlers wait for them.
  authenticated?: Promise<void>;
  subscribed?: Promise<void>;
  send(message: unknown): void;
  close(code?: number): void;
  once(event: 'close', listener: () => void): unknown;
}

@WebSocketGateway({ path: maybeSetSubPath('/ws') })
export class EventsGateway implements OnGatewayConnection, OnGatewayDisconnect {
  constructor(private sessionUtilService: SessionUtilService) {}

  // Property-injected so subclasses keep their constructors.
  @Inject(CollaborationAccessService)
  protected readonly collaborationAccess: CollaborationAccessService;

  @WebSocketServer()
  server: Server;

  // Authenticated from the handshake cookie against the live session, like every other request.
  handleConnection(client: EventsClient, request: http.IncomingMessage): Promise<void> {
    client.authenticated = (async () => {
      try {
        const principal = await authenticateSocketSession(this.sessionUtilService, client, request, (current) =>
          this.recheckSubscription(client, current)
        );
        if (!principal) return client.close(SOCKET_AUTH_FAILED);
        client.principal = principal;
        client.isAuthenticated = true;
      } catch {
        closeAfterAuthError(client);
      }
    })();
    return client.authenticated;
  }

  handleDisconnect(_client: EventsClient): void {}

  // At each periodic check: a subscriber who lost the app permission is closed (4000); one whose access moved
  // between edit and read-only keeps receiving, and may send only while it can edit.
  private async recheckSubscription(client: EventsClient, current: SocketPrincipal): Promise<number | undefined> {
    client.principal = current;
    if (!client.appId) return undefined;
    const access = await this.collaborationAccess.getAccess(current, client.appId);
    if (!access) return SOCKET_AUTH_FAILED;
    client.canEdit = access === 'edit';
    return undefined;
  }

  // To every other socket subscribed to the app (the sender, matched by identity, already has it).
  broadcast(data: { appId: string; message: unknown }, sender?: EventsClient) {
    this.server.clients.forEach((client: unknown) => {
      const socket = client as EventsClient;
      if (socket.isAuthenticated && socket.appId === data.appId && socket !== sender) socket.send(data.message);
    });
  }

  // Kept for older clients; the handshake cookie already authenticated the socket.
  @SubscribeMessage('authenticate')
  onAuthenticateEvent() {
    return;
  }

  // Subscribing to an app means receiving its editors' events: whoever can open its builder may.
  @SubscribeMessage('subscribe')
  async onSubscribeEvent(@ConnectedSocket() client: EventsClient, @MessageBody() appId: string) {
    client.subscribed = (async () => {
      await client.authenticated;
      const access = client.principal && (await this.collaborationAccess.getAccess(client.principal, appId));
      if (access) {
        client.appId = appId;
        client.canEdit = access === 'edit';
      }
    })();
    await client.subscribed;
  }

  // Only to the app the sender is subscribed to, and only from a sender who can edit it.
  @SubscribeMessage('events')
  async onEvent(@ConnectedSocket() client: EventsClient, @MessageBody() data: { appId: string; message: unknown }) {
    await client.authenticated;
    await client.subscribed;
    if (!client.isAuthenticated || !client.canEdit || !client.appId || client.appId !== data?.appId) return;
    this.broadcast(data, client);
    return data.message;
  }
}
