import http from 'http';
import { WebSocketGateway, WebSocketServer, OnGatewayConnection, OnGatewayDisconnect } from '@nestjs/websockets';
import { Inject } from '@nestjs/common';
import { Server, WebSocket } from 'ws';
import { setupWSConnection } from 'y-websocket/bin/utils';
import { isUUID } from 'class-validator';
import { maybeSetSubPath } from '../../helpers/utils.helper';
import { dbTransactionWrap } from '../../helpers/database.helper';
import { isEmpty } from 'lodash';
import { EntityManager } from 'typeorm';
import { SessionUtilService } from '@modules/session/util.service';
import { TransactionLogger } from '@modules/logging/service';
import { JWTPayload } from '@modules/session/types';
import { App } from '@entities/app.entity';
import { AbilityService } from '@modules/ability/interfaces/IService';
import { UserRepository } from '@modules/users/repositories/repository';
import { WORKSPACE_USER_STATUS } from '@modules/users/constants/lifecycle';
import { MODULES } from '@modules/app/constants/modules';
import { APP_TYPES } from '@modules/apps/constants';

// error code 4000 to communicate to client that it should not reconnect if auth failed
const ERROR_CODE_WEBSOCKET_AUTH_FAILED = 4000;

// The permission bucket that decides who may edit an app of each type (as the versions FeatureAbilityGuard maps it).
const EDIT_RESOURCE_BY_APP_TYPE: Record<string, MODULES.APP | MODULES.MODULES | MODULES.WORKFLOWS> = {
  [APP_TYPES.FRONT_END]: MODULES.APP,
  [APP_TYPES.MODULE]: MODULES.MODULES,
  [APP_TYPES.WORKFLOW]: MODULES.WORKFLOWS,
};

@WebSocketGateway({ path: maybeSetSubPath('/yjs') })
export class YjsGateway implements OnGatewayConnection, OnGatewayDisconnect {
  // Property injection, so the edition subclass keeps its constructor.
  @Inject(AbilityService) protected readonly abilityService: AbilityService;
  @Inject(UserRepository) protected readonly userRepository: UserRepository;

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

  /** A user joins an app's room only with a live session, active workspace membership and edit permission on the app. */
  protected async canEditApp(token: string, appId: string): Promise<boolean> {
    if (isEmpty(token) || !isUUID(appId)) return false;

    let payload: JWTPayload;
    try {
      payload = this.sessionUtilService.verifyToken(token);
    } catch {
      return false;
    }
    if (!payload?.sub || !payload.username || !payload.sessionId) return false;

    const app = await dbTransactionWrap((manager: EntityManager) =>
      manager.findOne(App, { where: { id: appId }, select: ['id', 'organizationId', 'type'] })
    );
    const resource = EDIT_RESOURCE_BY_APP_TYPE[app?.type];
    if (!app || !resource || !payload.organizationIds?.includes(app.organizationId)) return false;

    try {
      await this.sessionUtilService.validateUserSession(payload.username, payload.sessionId, app.organizationId);
    } catch {
      return false;
    }
    const user = await this.userRepository.findByEmail(payload.sub, app.organizationId, WORKSPACE_USER_STATUS.ACTIVE);
    if (!user || user.id !== payload.username) return false;
    user.organizationId = app.organizationId;

    const permissions = await this.abilityService.resourceActionsPermission(user, {
      organizationId: app.organizationId,
      resources: [{ resource }],
    });
    if (permissions.isAdmin || permissions.isSuperAdmin) return true;
    if (resource === MODULES.WORKFLOWS) {
      const workflows = permissions[MODULES.WORKFLOWS];
      return !!workflows?.isAllEditable || !!workflows?.editableWorkflowsId?.includes(app.id);
    }
    const apps = permissions[resource];
    return !!apps?.isAllEditable || !!apps?.editableAppsId?.includes(app.id);
  }

  protected authenticate = async (connection: WebSocket, request: http.IncomingMessage): Promise<void> => {
    const cookie = request?.headers?.cookie ?? '';
    const appId = this.getCookie(cookie, 'app_id');
    // Hold the client's first sync messages while the check runs; y-websocket listens only once set up.
    connection.pause();

    let allowed = false;
    try {
      allowed = await this.canEditApp(this.getCookie(cookie, 'tj_auth_token'), appId);
    } catch (error) {
      this.transactionLogger.error('Error during WebSocket authentication', error);
    }

    if (!allowed) {
      // Resume first, or the close handshake waits on a socket that no longer reads.
      connection.resume();
      connection.close(ERROR_CODE_WEBSOCKET_AUTH_FAILED);
      return;
    }
    try {
      if (connection.readyState === WebSocket.OPEN) {
        setupWSConnection(connection, request, { docName: appId });
        this.transactionLogger.log(`User connected with app-id: ${appId}`);
      }
    } catch (error) {
      this.transactionLogger.error('Error during WebSocket authentication', error);
    } finally {
      connection.resume();
    }
  };

  protected onConnection = (connection: WebSocket, request: http.IncomingMessage) => {
    return this.authenticate(connection, request);
  };

  handleConnection(client: any, args: any): Promise<void> {
    return this.onConnection(client, args);
  }

  handleDisconnect(client: any): void {}
}
