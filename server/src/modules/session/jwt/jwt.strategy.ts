import { McpOAuthIdentityService } from '@modules/mcp-oauth/identity.service';
import { Strategy } from 'passport-jwt';
import { PassportStrategy } from '@nestjs/passport';
import { BadRequestException, Inject, Injectable, UnauthorizedException } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { User } from 'src/entities/user.entity';
import { WORKSPACE_USER_STATUS } from '@modules/users/constants/lifecycle';
import { Request } from 'express';
import { UserRepository } from '@modules/users/repositories/repository';
import { SessionUtilService } from '../util.service';
import { JWTPayload, BranchResolution } from '../types';
import { UserSessionRepository } from '@modules/session/repository';
import { TransactionLogger } from '@modules/logging/service';
import { trackUserActivity, extractAppIdFromPath } from '@otel/tracing';
import * as crypto from 'crypto';
import * as uuid from 'uuid';

const ADMIN_API_KEY_HEADER = 'tj-admin-api-key';
const WORKSPACE_ID_HEADER = 'tj-workspace-id';

/* Headers may arrive as string | string[]; normalise to a single value */
function getHeader(req: Request, name: string): string | undefined {
  const value = req.headers[name];
  return Array.isArray(value) ? value[0] : value;
}

/* Constant-time comparison to avoid leaking the key via timing */
function safeCompare(a?: string, b?: string): boolean {
  if (!a || !b) return false;
  const bufA = Buffer.from(String(a));
  const bufB = Buffer.from(String(b));
  if (bufA.length !== bufB.length) return false;
  return crypto.timingSafeEqual(bufA, bufB);
}

@Injectable()
export class JwtStrategy extends PassportStrategy(Strategy) {
  @Inject(McpOAuthIdentityService)
  protected readonly mcpOAuthIdentityService: McpOAuthIdentityService;

  constructor(
    protected readonly configService: ConfigService,
    protected readonly sessionUtilService: SessionUtilService,
    protected readonly userRepository: UserRepository,
    protected readonly sessionRepository: UserSessionRepository,
    protected readonly transactionLogger: TransactionLogger
  ) {
    super({
      jwtFromRequest: (request: Request) => {
        /*
         * Admin API key authentication: when a valid `tj-admin-api-key` header is supplied,
         * mint a short-lived synthetic token (signed with SECRET_KEY_BASE) so the request can
         * flow through the JWT strategy. The actual workspace/user resolution and the session
         * skip happen in validate(). The synthetic token only carries `isAdminApiKeyAuth: true`,
         * and because it is signed with our own secret it cannot be forged by a caller.
         */
        const adminApiKey = getHeader(request, ADMIN_API_KEY_HEADER);
        if (adminApiKey) {
          const expectedKey = configService.get<string>('TJ_ADMIN_API_KEY');
          if (safeCompare(adminApiKey, expectedKey)) {
            return sessionUtilService.sign({ isAdminApiKeyAuth: true });
          }
        }
        if (typeof request.headers['x-tooljet-delegation'] === 'string') {
          return request.headers['x-tooljet-delegation'];
        }
        if (request.cookies?.tj_oauth_viewer) return request.cookies.tj_oauth_viewer;
        // Ensure PAT is processed correctly without bypassing JWT validation
        if (request.headers['tj_auth_token']) {
          return request.headers['tj_auth_token'];
        }
        return request.cookies['tj_auth_token'];
      },
      ignoreExpiration: true,
      secretOrKey: configService.get<string>('SECRET_KEY_BASE'),
      passReqToCallback: true,
    });
  }

  async validate(req: Request, payload: JWTPayload) {
    if (payload.aud === 'tooljet:mcp:viewer') {
      if (typeof req.cookies?.tj_oauth_viewer !== 'string' || req.headers['x-tooljet-delegation']) return false;
      const workspace = req.headers['tj-workspace-id'];
      if (workspace !== undefined && typeof workspace !== 'string') return false;
      const principal: User | undefined = req['oauthDelegatedUser'];
      if (
        principal &&
        (principal.oauthAppId !== payload.oauthAppId || (workspace && principal.organizationId !== workspace))
      ) {
        return false;
      }
      const user =
        principal ||
        (await this.mcpOAuthIdentityService.validateViewer(
          payload,
          typeof workspace === 'string' ? workspace : undefined
        ));
      const resolvedBranch = await this.resolveBranchId(req, user.organizationId);
      user.branchId = resolvedBranch.branchId;
      user.branchIdExplicit = resolvedBranch.explicit;
      return user;
    }
    if (payload.oauthGrantId || payload.oauthTokenId || payload.aud === 'tooljet:mcp:delegation') {
      const workspace = req.headers['tj-workspace-id'];
      if (typeof req.headers['x-tooljet-delegation'] !== 'string' || typeof workspace !== 'string') return false;
      const principal: User | undefined = req['oauthDelegatedUser'];
      if (principal && workspace !== principal.organizationId) return false;
      // This credential has a fixed expiry and active grant, independently of browser sessions.
      const user = principal || (await this.mcpOAuthIdentityService.validateDelegation(payload, workspace));
      const resolvedBranch = await this.resolveBranchId(req, user.organizationId);
      user.branchId = resolvedBranch.branchId;
      user.branchIdExplicit = resolvedBranch.explicit;
      return user;
    }
    const startTime = Date.now();
    this.transactionLogger.log(`JwtStrategy validate invoked at ${new Date().toISOString()}`);
    try {
      /* Admin API key flow: skip the session check and impersonate the workspace admin */
      if (payload?.isAdminApiKeyAuth) {
        return await this.validateAdminApiKeySession(req);
      }

      const isUserMandatory = !req['isUserNotMandatory'];
      const isGetUserSession = !!req['isGetUserSession'];
      const isGettingOrganizations = !!req['isGettingOrganizations'];
      const bypassOrganizationValidation = !req['isFetchingOrganization'] && !req['isSwitchingOrganization'];
      /* User is going through invite flow */
      const isInviteSession = !!req['isInviteSession'];

      let organizationId =
        typeof req.headers['tj-workspace-id'] === 'object'
          ? req.headers['tj-workspace-id'][0]
          : req.headers['tj-workspace-id'];

      /* A PAT session is bound to exactly one workspace at mint time, so its single
         organizationId is unambiguous — no tj-workspace-id header required. Previously gated on
         payload.appId, which only the app-scoped embed flow sets; workspace PATs have no appId. */
      if (!organizationId && payload?.isPATLogin && payload?.organizationIds?.length === 1) {
        organizationId = payload.organizationIds[0];
      }

      // A present token always proves a live session, even on optional-auth routes.
      await this.sessionUtilService.validateUserSession(payload.username, payload.sessionId, organizationId, {
        fixedExpiry: payload.fixedExpiry === true,
      });

      if (isGetUserSession) {
        const user: User = await this.userRepository.findByEmail(payload.sub);
        user.organizationIds = payload.organizationIds;
        user.sessionId = payload.sessionId;
        user.tjApiSource = payload.tj_api_source;
        user.aiAppId = payload.aiAppId;
        // Signed token scope travels with the principal on every branch, or the scope
        // interceptor and session bootstrap would treat a token session as a browser login.
        user.isPATLogin = !!payload.isPATLogin;
        user.patAppId = payload.appId;
        user.patScope = payload.patScope;
        if (req['isMcpOAuthAccount']) {
          // Preserve the enterprise strategy's upstream OIDC refresh/revocation
          // checks on the workspace where this browser actually authenticated.
          // The OAuth service authorizes the chosen destination separately.
          user.organizationId = payload.workspaceAuthentication?.organizationId;
          user.isSSOLogin = payload.isSSOLogin;
          user.ssoType = payload.ssoType;
          user.isPasswordLogin = payload.isPasswordLogin;
          user.workspaceAuthentication = payload.workspaceAuthentication;
        }
        user.organizationId = user.organizationId ?? organizationId;
        const resolvedBranch = await this.resolveBranchId(
          req,
          user.organizationId,
          payload?.isPATLogin ? undefined : user.id
        );
        user.branchId = resolvedBranch.branchId;
        user.branchIdExplicit = resolvedBranch.explicit;

        return user;
      }

      if (isUserMandatory) {
        // header does not exist
        if (!organizationId) return false;

        // No authenticated workspaces
        if (!payload.organizationIds?.length) {
          return false;
        }
        // requested workspace not authenticated
        if (!payload.organizationIds.some((oid) => oid === organizationId)) {
          /* If the organizationId isn't available in the jwt-payload */
          return false;
        }
      }

      let user: User;
      if (payload?.sub && organizationId && !isInviteSession) {
        /* Usual JWT case: user with valid organization id */
        const archivedWorkspaceUser = isGettingOrganizations || req['isSwitchingOrganization'];
        user = await this.userRepository.findByEmail(
          payload.sub,
          archivedWorkspaceUser ? null : organizationId,
          WORKSPACE_USER_STATUS.ACTIVE
        );
        if (bypassOrganizationValidation) {
          await this.sessionUtilService.findOrganization(organizationId);
        }
        if (user) {
          user.organizationId = organizationId;
        } else {
          await this.sessionUtilService.handleUnauthorizedUser(payload, organizationId);
        }
      } else if (payload?.sub && isInviteSession) {
        /* Fetch user details for organization-invite and accept-invite route */
        user = await this.sessionUtilService.findActiveUser(payload?.sub);
        user.organizationId = user.defaultOrganizationId;
      }

      if (user) {
        user.organizationIds = payload.organizationIds;
        user.isPasswordLogin = payload.isPasswordLogin;
        user.isSSOLogin = payload.isSSOLogin;
        user.ssoOrganizationId = payload.ssoOrganizationId;
        user.ssoType = payload.ssoType;
        user.sessionId = payload.sessionId;
        user.tjApiSource = payload.tj_api_source;
        user.aiAppId = payload.aiAppId;
        const resolvedBranch = await this.resolveBranchId(
          req,
          user.organizationId,
          payload?.isPATLogin ? undefined : user.id
        );
        user.branchId = resolvedBranch.branchId;
        user.branchIdExplicit = resolvedBranch.explicit;
        user.workspaceAuthentication = payload.workspaceAuthentication;
        user.isPATLogin = !!payload.isPATLogin;
        user.patAppId = payload.appId;
        user.patScope = payload.patScope;
        if (isInviteSession) user.invitedOrganizationId = payload.invitedOrganizationId;

        // Track user activity for metrics (every authenticated request)
        if (user.organizationId && user.id) {
          try {
            trackUserActivity({
              workspaceId: user.organizationId,
              userId: user.id,
              /* App-scoped requests only; PAT sessions carry the app id on the token itself */
              appId: extractAppIdFromPath(req.originalUrl || req.url) || payload.appId,
            });
          } catch (error) {
            // Don't let metrics tracking failures affect authentication
            console.error('Error tracking user activity:', error);
          }
        }
      }

      return user;
    } finally {
      this.transactionLogger.log(
        `JwtStrategy validate completed at ${new Date().toISOString()} after ${Date.now() - startTime}ms`
      );
    }
  }

  /**
   * Resolves the active Git branch id for a request, and whether it was explicit. Precedence:
   *   1. The `branch_id` query param.
   *   2. The `x-branch-id` header — fallback for clients not using the query param (cached SPAs,
   *      mobile, external API callers).
   *   3. The user's last-active branch for this workspace, if it still exists.
   *   4. The organization's default branch.
   * `explicit` is true only for tiers 1-2 (a deep link / URL-carried branch) — callers that
   * persist a last-active-branch pointer must skip that write when explicit is true, only
   * writing for tiers 3-4. Returns { branchId: null, explicit: false } when none are available.
   */
  private async resolveBranchId(req: Request, organizationId?: string, userId?: string): Promise<BranchResolution> {
    // Callers that want the NULL branch (workflows, non-git contexts) send an empty/`null`
    // value and read the raw query/header themselves; normalize those to "absent" here so
    // user.branchId is never the literal string "null".
    const normalize = (value?: string): string | undefined => {
      const v = value?.trim();
      return v && v !== 'null' && v !== 'undefined' ? v : undefined;
    };

    const rawQuery = req.query?.['branch_id'];
    const queryBranchId = normalize(typeof rawQuery === 'string' ? rawQuery : undefined);
    if (queryBranchId) {
      return { branchId: await this.checkWorkspaceBranch(queryBranchId, organizationId), explicit: true };
    }

    const rawHeader = req.headers['x-branch-id'];
    const headerBranchId = normalize(Array.isArray(rawHeader) ? rawHeader[0] : rawHeader);
    if (headerBranchId) {
      return { branchId: await this.checkWorkspaceBranch(headerBranchId, organizationId), explicit: true };
    }

    if (!organizationId) return { branchId: null, explicit: false };
    const branchId = await this.sessionUtilService.getActiveOrDefaultBranchId(organizationId, userId);
    return { branchId, explicit: false };
  }

  private async checkWorkspaceBranch(branchId: string, organizationId?: string): Promise<string | null> {
    if (!organizationId) return null;
    if (await this.sessionUtilService.isForeignBranch(branchId, organizationId)) {
      throw new BadRequestException('Branch not found in this workspace');
    }
    return branchId;
  }

  /**
   * Resolves an authenticated user from the `tj-admin-api-key` header without a real session.
   *
   * Re-verifies the key against TJ_ADMIN_API_KEY (defence in depth), reads the target workspace
   * from the `tj-workspace-id` header, loads that workspace's admin user and returns a simulated
   * session for them. The regular `validateUserSession` check is intentionally skipped here.
   */
  private async validateAdminApiKeySession(req: Request): Promise<User | false> {
    const adminApiKey = getHeader(req, ADMIN_API_KEY_HEADER);
    const expectedKey = this.configService.get<string>('TJ_ADMIN_API_KEY');
    if (!safeCompare(adminApiKey, expectedKey)) {
      throw new UnauthorizedException('Invalid admin API key');
    }

    const organizationId = getHeader(req, WORKSPACE_ID_HEADER);
    if (!organizationId) {
      throw new BadRequestException(`${WORKSPACE_ID_HEADER} header is required for admin API key authentication`);
    }

    /* Validates the workspace exists and is active */
    await this.sessionUtilService.findOrganization(organizationId);

    const adminUser = await this.userRepository.getUserWithAdminRole(organizationId);
    if (!adminUser) {
      throw new UnauthorizedException('No admin user found for the requested workspace');
    }

    /* Re-fetch with the workspace context so organizationUsers relations are populated,
       matching the shape produced by the regular JWT flow. */
    const user = await this.userRepository.findByEmail(adminUser.email, organizationId, WORKSPACE_USER_STATUS.ACTIVE);
    if (!user) {
      throw new UnauthorizedException('No admin user found for the requested workspace');
    }

    /* Simulate a user session — no UserSessions row is created or validated */
    user.organizationId = organizationId;
    user.organizationIds = [organizationId];
    user.sessionId = uuid.v4();
    user.isPasswordLogin = false;
    user.isSSOLogin = false;

    if (user.organizationId && user.id) {
      try {
        trackUserActivity({
          workspaceId: user.organizationId,
          userId: user.id,
          appId: extractAppIdFromPath(req.originalUrl || req.url),
        });
      } catch (error) {
        console.error('Error tracking user activity:', error);
      }
    }

    return user;
  }
}
