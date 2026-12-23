import http from 'http';
import { Logger } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { DataSource, EntityManager } from 'typeorm';
import { isUUID } from 'class-validator';
import { App } from '@entities/app.entity';
import { User } from '@entities/user.entity';
import { OrganizationUser } from '@entities/organization_user.entity';
import { SessionUtilService } from '@modules/session/util.service';
import { AbilityService } from '@modules/ability/interfaces/IService';
import { MODULES } from '@modules/app/constants/modules';
import { APP_TYPES } from '@modules/apps/constants';
import { WORKSPACE_USER_STATUS } from '@modules/users/constants/lifecycle';
import { skipAppEditingVersionHydration } from '@modules/apps/subscribers/hydration-context';
import { isSuperAdmin } from '@helpers/utils.helper';
import { dbTransactionWrap } from '@helpers/database.helper';
import { fetchCustomDomainOrigins } from '@helpers/custom-domain-origins.helper';

export type SocketPrincipal = {
  userId: string;
  /** Set when the socket comes from a workspace's custom domain. */
  originWorkspaceId?: string;
};

type SessionJwt = { username?: string; sessionId?: string; organizationIds?: string[]; isPATLogin?: boolean };

export const readCookie = (cookieHeader: string | undefined, name: string): string => {
  const match = `; ${cookieHeader ?? ''}`.match(`;\\s*${name}=([^;]+)`);
  return match ? match[1] : '';
};

/** `URL#origin` lowercases the host and drops default ports, so `http://localhost:80` matches `http://localhost`. */
const toOrigin = (value: string | undefined): string | undefined => {
  if (!value) return undefined;
  try {
    return new URL(value).origin;
  } catch {
    return undefined;
  }
};

/** Authenticates realtime socket connections (live editing and notifications). */
export class SocketAuthService {
  private readonly logger = new Logger(SocketAuthService.name);

  constructor(
    private readonly sessionUtilService: SessionUtilService,
    private readonly abilityService: AbilityService,
    private readonly dataSource: DataSource,
    private readonly configService: ConfigService
  ) {}

  async authenticate(request: http.IncomingMessage, options: { appId?: string } = {}): Promise<SocketPrincipal | null> {
    try {
      const origin = await this.checkOrigin(request.headers.origin);
      if (!origin.allowed) return null;

      const payload = this.verify(readCookie(request.headers.cookie, 'tj_auth_token'));
      if (!payload) return null;

      await this.sessionUtilService.validateUserSession(payload.username, payload.sessionId);

      if (options.appId !== undefined) {
        const canJoin = await this.canEditApp(payload, options.appId, origin.workspaceId);
        if (!canJoin) return null;
      }
      return { userId: payload.username, originWorkspaceId: origin.workspaceId };
    } catch {
      return null;
    }
  }

  private async checkOrigin(origin: string | undefined): Promise<{ allowed: boolean; workspaceId?: string }> {
    // Non-browser clients send no Origin.
    if (!origin) return { allowed: true };

    const requestOrigin = toOrigin(origin);
    if (requestOrigin && requestOrigin === toOrigin(this.configService.get<string>('TOOLJET_HOST'))) {
      return { allowed: true };
    }

    const customDomains = await fetchCustomDomainOrigins(this.dataSource, this.logger);
    const workspaceId = requestOrigin && customDomains.get(requestOrigin);
    if (workspaceId) return { allowed: true, workspaceId };

    this.logger.warn(`Refused realtime socket from origin ${origin}: neither TOOLJET_HOST nor a live custom domain`);
    return { allowed: false };
  }

  private verify(token: string): (SessionJwt & { username: string; sessionId: string }) | null {
    if (!token) return null;
    const payload: SessionJwt = this.sessionUtilService.verifyToken(token);
    // Sockets use browser login sessions only.
    if (!payload?.username || !payload.sessionId || payload.isPATLogin) return null;
    return payload as SessionJwt & { username: string; sessionId: string };
  }

  private async canEditApp(payload: SessionJwt, appId: string, originWorkspaceId?: string): Promise<boolean> {
    if (!isUUID(appId)) return false;

    return skipAppEditingVersionHydration.run(true, () =>
      dbTransactionWrap(async (manager: EntityManager) => {
        const app = await manager.findOne(App, { where: { id: appId }, select: ['id', 'organizationId', 'type'] });
        if (!app) return false;
        if (!payload.organizationIds?.includes(app.organizationId)) return false;
        if (originWorkspaceId && originWorkspaceId !== app.organizationId) return false;

        const user = await manager.findOne(User, { where: { id: payload.username } });
        if (!user) return false;
        if (isSuperAdmin(user)) return true;

        const membership = await manager.findOne(OrganizationUser, {
          where: { userId: user.id, organizationId: app.organizationId, status: WORKSPACE_USER_STATUS.ACTIVE },
        });
        if (!membership) return false;

        user.organizationId = app.organizationId;
        const resource = app.type === APP_TYPES.MODULE ? MODULES.MODULES : MODULES.APP;
        const permissions = await this.abilityService.resourceActionsPermission(
          user,
          { organizationId: app.organizationId, resources: [{ resource, resourceId: app.id }] },
          manager
        );
        const appPermissions = permissions?.[resource];
        return !!appPermissions && (appPermissions.isAllEditable || appPermissions.editableAppsId.includes(app.id));
      })
    );
  }
}
