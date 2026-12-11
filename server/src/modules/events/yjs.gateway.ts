import http from 'http';
import { WebSocketGateway, WebSocketServer, OnGatewayConnection, OnGatewayDisconnect } from '@nestjs/websockets';
import { Server, WebSocket as WsSocket, RawData } from 'ws';
import { setupWSConnection } from 'y-websocket/bin/utils';
import { maybeSetSubPath } from '../../helpers/utils.helper';
import { SessionUtilService } from '@modules/session/util.service';
import { TransactionLogger } from '@modules/logging/service';

@WebSocketGateway({ path: maybeSetSubPath('/yjs') })
export class YjsGateway implements OnGatewayConnection, OnGatewayDisconnect {
  constructor(
    protected readonly sessionUtilService: SessionUtilService,
    protected readonly transactionLogger: TransactionLogger
  ) {}
  @WebSocketServer()
  server: Server;

  private getCookie = (cookie: string, n: string): string => {
    const a = `; ${cookie}`.match(`;\\s*${n}=([^;]+)`);
    return a ? a[1] : '';
  };

  protected authenticate = async (connection: WsSocket, request: http.IncomingMessage) => {
    // error code 4000 to communicate to client
    // that it should not reconnect if auth failed
    const ERROR_CODE_WEBSOCKET_AUTH_FAILED = 4000;

    // The client may send its first sync message before the async check below finishes.
    // Hold those messages and replay them once the Yjs handlers are attached.
    const held: Array<[RawData, boolean]> = [];
    const hold = (data: RawData, isBinary: boolean) => held.push([data, isBinary]);
    connection.on('message', hold);

    const cookie = request?.headers?.cookie;
    const appId = this.getCookie(cookie, 'app_id');
    let authenticated = false;
    try {
      authenticated = !!(await this.sessionUtilService.authenticateSocket(cookie, appId));
    } catch (error) {
      this.transactionLogger.error('Error during WebSocket authentication', error);
    }
    connection.off('message', hold);

    if (!authenticated) {
      connection.close(ERROR_CODE_WEBSOCKET_AUTH_FAILED);
      return;
    }
    if (connection.readyState !== WsSocket.OPEN) return;

    try {
      setupWSConnection(connection, request, { docName: appId });
      held.forEach(([data, isBinary]) => connection.emit('message', data, isBinary));
      this.transactionLogger.log(`User connected with app-id: ${appId}`);
    } catch (error) {
      this.transactionLogger.error('Error during WebSocket authentication', error);
    }
  };

  protected onConnection = (connection: WsSocket, request: http.IncomingMessage) => {
    void this.authenticate(connection, request);
  };

  handleConnection(client: any, args: any): void {
    this.onConnection(client, args);
  }

  handleDisconnect(client: any): void {}
}
