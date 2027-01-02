import http from 'http';
import { WebSocketGateway, WebSocketServer, OnGatewayConnection, OnGatewayDisconnect } from '@nestjs/websockets';
import { Server, WebSocket } from 'ws';
import { setupWSConnection } from 'y-websocket/bin/utils';
import { maybeSetSubPath } from '../../helpers/utils.helper';
import { TransactionLogger } from '@modules/logging/service';
import { SocketAuthService, readCookie } from './socket-auth.service';

// error code 4000 tells the client not to reconnect after an auth failure
const ERROR_CODE_WEBSOCKET_AUTH_FAILED = 4000;

@WebSocketGateway({ path: maybeSetSubPath('/yjs') })
export class YjsGateway implements OnGatewayConnection, OnGatewayDisconnect {
  constructor(
    protected readonly socketAuthService: SocketAuthService,
    protected readonly transactionLogger: TransactionLogger
  ) {}
  @WebSocketServer()
  server: Server;

  protected authenticate = async (connection: WebSocket, request: http.IncomingMessage) => {
    // Auth is async; hold the client's opening sync frames until the doc is attached.
    const pending: unknown[][] = [];
    const hold = (...args: unknown[]) => pending.push(args);
    connection.on('message', hold);

    const appId = readCookie(request?.headers?.cookie, 'app_id');
    const principal = await this.socketAuthService.authenticate(request, { appId });
    connection.off('message', hold);

    if (!principal) {
      connection.close(ERROR_CODE_WEBSOCKET_AUTH_FAILED);
      return;
    }
    if (connection.readyState !== WebSocket.OPEN) return;

    try {
      setupWSConnection(connection, request, { docName: appId });
      pending.forEach((args) => connection.emit('message', ...args));
      this.transactionLogger.log(`User connected with app-id: ${appId}`);
    } catch (error) {
      this.transactionLogger.error('Error during WebSocket authentication', error);
    }
  };

  protected onConnection = (connection: WebSocket, request: http.IncomingMessage) => {
    void this.authenticate(connection, request);
  };

  handleConnection(client: WebSocket, request: http.IncomingMessage): void {
    this.onConnection(client, request);
  }

  handleDisconnect(): void {}
}
