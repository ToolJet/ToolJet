import http from 'http';
import { OnModuleDestroy, OnModuleInit } from '@nestjs/common';
import { WebSocketGateway, WebSocketServer, OnGatewayConnection } from '@nestjs/websockets';
import { Server, WebSocket } from 'ws';
import type { Redis } from 'ioredis';
import { maybeSetSubPath } from '../../helpers/utils.helper';
import { RedisService } from '@modules/redis/service';
import { NOTIFICATION_REALTIME_CHANNEL } from '@modules/notifications/constants';
import { SocketAuthService } from './socket-auth.service';

// Dedicated user-scoped socket for live notifications. The producer (worker pod) publishes to
// NOTIFICATION_REALTIME_CHANNEL; each web pod subscribes here and relays to its local sockets
// whose authenticated userId matches the target. Raw ws, no rooms — local filter by userId.
@WebSocketGateway({ path: maybeSetSubPath('/ws/notifications') })
export class NotificationsGateway implements OnGatewayConnection, OnModuleInit, OnModuleDestroy {
  constructor(
    protected readonly socketAuthService: SocketAuthService,
    private readonly redisService: RedisService
  ) {}

  @WebSocketServer()
  server: Server;

  private subscriber: Redis;

  // error code 4000 tells the client not to reconnect after an auth failure
  private static readonly AUTH_FAILED = 4000;

  async handleConnection(client: any, request: http.IncomingMessage): Promise<void> {
    const principal = await this.socketAuthService.authenticate(request);
    if (!principal) {
      client.close(NotificationsGateway.AUTH_FAILED);
      return;
    }
    client.userId = principal.userId;
    client.workspaceId = principal.originWorkspaceId;
  }

  onModuleInit(): void {
    if (process.env.NODE_ENV === 'test') return;
    this.subscriber = this.redisService.createSubscriber();
    this.subscriber.subscribe(NOTIFICATION_REALTIME_CHANNEL);
    this.subscriber.on('message', (_channel: string, raw: string) => this.relay(raw));
  }

  onModuleDestroy(): void {
    this.subscriber?.disconnect();
  }

  private relay(raw: string): void {
    let userId: string;
    let toast: boolean;
    let notification: { organizationId?: string };
    try {
      ({ userId, toast, notification } = JSON.parse(raw));
    } catch {
      return;
    }
    if (!userId) return;
    const frame = JSON.stringify({ event: 'notification', data: notification, toast: toast === true });
    this.server.clients.forEach((client: any) => {
      if (client.userId !== userId || client.readyState !== WebSocket.OPEN) return;
      if (client.workspaceId && client.workspaceId !== notification?.organizationId) return;
      client.send(frame);
    });
  }
}
