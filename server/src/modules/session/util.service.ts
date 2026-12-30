import { withholdsUpstreamSso } from '@modules/session/sso-exposure';
import { supportsMcpOAuth } from '@modules/mcp-oauth/http-security';
import { invalidateUserCredentials } from '@modules/mcp-oauth/revocation';
import { McpOAuthService } from '@modules/mcp-oauth/service';
import { BadRequestException, Inject, Injectable, UnauthorizedException } from '@nestjs/common';
import { DeepPartial, EntityManager, MoreThanOrEqual, Not } from 'typeorm';
import { dbTransactionWrap } from '@helpers/database.helper';
import { UserSessions } from '@entities/user_sessions.entity';
import { ConfigService } from '@nestjs/config';
import * as requestIp from 'request-ip';
import { User } from '@entities/user.entity';
import { GroupPermissions } from '@entities/group_permissions.entity';
import { Organization } from '@entities/organization.entity';
import { WorkspaceBranch } from '@entities/workspace_branch.entity';
import { isUUID } from 'class-validator';
import { OrganizationUser } from '@entities/organization_user.entity';
import { WORKSPACE_STATUS, USER_STATUS, WORKSPACE_USER_STATUS, USER_TYPE } from '@modules/users/constants/lifecycle';
import { applyCustomDomainCookieOptions, isHttpsEnabled, isSuperAdmin } from '@helpers/utils.helper';
import { checkSsoSessionWorkspace } from '@helpers/sso-workspace-isolation.helper';
import { CookieOptions } from 'express';
import { decamelizeKeys } from 'humps';
import { JWTPayload } from '@modules/session/interfaces/IService';
import { Response } from 'express';
import { UserRepository } from '@modules/users/repositories/repository';
import * as _ from 'lodash';
import { OrganizationRepository } from '@modules/organizations/repository';
import { GroupPermissionsRepository } from '@modules/group-permissions/repository';
import { OrganizationUsersRepository } from '@modules/organization-users/repository';
import { SSOConfigs } from '@entities/sso_config.entity';
import { MetadataUtilService } from '@modules/meta/util.service';
import { AbilityService } from '@modules/ability/interfaces/IService';
import { MODULES } from '@modules/app/constants/modules';
import {
  UserAppsPermissions,
  UserDataSourcePermissions,
  UserFolderPermissions,
  UserPermissions,
} from '@modules/ability/types';
import { JwtService } from '@nestjs/jwt';
import { RolesRepository } from '@modules/roles/repository';
import { EncryptionService } from '@modules/encryption/service';
import { OnboardingStatus } from '@modules/onboarding/constants';
import { RequestContext } from '@modules/request-context/service';
import { SessionType } from '@modules/external-apis/constants';

const DEFAULT_IDLE_MINUTES = 14400;
const TWO_YEARS_MS = 2 * 365 * 24 * 60 * 60 * 1000;
const MAX_TRACKED_UA_SESSIONS = 10000;
const MAX_MINUTES = 2 * 365 * 24 * 60; // longer than the cookie's 2-year ceiling, and a valid Date

const warnedEnvVars = new Set<string>();
const uaChangeReportedSessions = new Set<string>();

// Positive number of minutes, capped at two years. Undefined (with one warning per process) when unset/invalid.
function parseMinutes(name: string, raw: unknown): number | undefined {
  if (raw === undefined || raw === null || raw === '') return undefined;
  const value = Number(raw);
  if (Number.isFinite(value) && value > 0 && value <= MAX_MINUTES) return value;
  const tooLarge = value > MAX_MINUTES;
  if (!warnedEnvVars.has(name)) {
    warnedEnvVars.add(name);
    console.warn(
      tooLarge
        ? `${name} is above the 2 year maximum; using 2 years.`
        : `${name} is not a positive number of minutes; ignoring it and using the default.`
    );
  }
  return tooLarge ? MAX_MINUTES : undefined;
}

function uaFromDevice(device?: string): string | undefined {
  const ua = device?.split(' UA: ')[1];
  return ua && ua !== 'unknown' ? ua : undefined;
}

@Injectable()
export class SessionUtilService {
  @Inject(McpOAuthService)
  protected readonly mcpOAuthService: McpOAuthService;

  constructor(
    protected readonly configService: ConfigService,
    protected readonly userRepository: UserRepository,
    protected readonly organizationRepository: OrganizationRepository,
    protected readonly groupPermissionsRepository: GroupPermissionsRepository,
    protected readonly organizationUsersRepository: OrganizationUsersRepository,
    protected readonly abilityService: AbilityService,
    protected readonly metadataUtilService: MetadataUtilService,
    protected readonly rolesRepository: RolesRepository,
    protected readonly encryptionService: EncryptionService,
    protected readonly jwtService: JwtService
  ) {}

  /** The live (unexpired) session row of this user, or null. */
  async getLiveSession(sessionId: string, userId: string): Promise<UserSessions | null> {
    const session = await dbTransactionWrap((manager: EntityManager) =>
      manager.findOne(UserSessions, { where: { id: sessionId, userId, expiry: MoreThanOrEqual(new Date()) } })
    );
    const absoluteMinutes = this.getAbsoluteMinutes();
    if (session && absoluteMinutes && session.createdAt.getTime() + absoluteMinutes * 60000 <= Date.now()) return null;
    return session;
  }

  async terminateAllSessions(userId: string, exceptSessionId?: string, manager?: EntityManager): Promise<void> {
    await dbTransactionWrap(async (manager: EntityManager) => {
      // Administrative termination also invalidates external credentials for supported editions.
      // Ordinary logout uses its separate session-only path.
      if (supportsMcpOAuth(this.configService.get<string>('TOOLJET_EDITION'))) {
        await invalidateUserCredentials(manager, userId);
      }
      await manager.delete(UserSessions, { userId, ...(exceptSessionId ? { id: Not(exceptSessionId) } : {}) });
    }, manager);
  }

  sign(JWTPayload: any): string {
    return this.jwtService.sign(JWTPayload);
  }

  getClearCookieOptions(): CookieOptions {
    const cookieOptions: CookieOptions = {
      httpOnly: true,
      secure: isHttpsEnabled(),
      sameSite: 'strict',
    };
    if (this.configService.get<string>('ENABLE_PRIVATE_APP_EMBED') === 'true') {
      cookieOptions.sameSite = 'none';
      cookieOptions.secure = true;
    }
    applyCustomDomainCookieOptions(cookieOptions, this.configService);
    return cookieOptions;
  }

  async generateLoginResultPayload(
    response: Response,
    user: User,
    organization: DeepPartial<Organization>,
    isInstanceSSO: boolean,
    isPasswordLogin: boolean,
    loggedInUser?: User,
    manager?: EntityManager,
    invitedOrganizationId?: string,
    extraData?: any,
    isPatLogin?: boolean
  ): Promise<any> {
    return await dbTransactionWrap(async (manager: EntityManager) => {
      const request = RequestContext?.currentContext?.req;
      const organizationIds = new Set([
        ...(loggedInUser?.id === user.id ? loggedInUser?.organizationIds || [] : []),
        ...(organization ? [organization.id] : []),
      ]);
      let sessionId = isPatLogin ? user.sessionId : loggedInUser?.sessionId; // logged in user and new user are different -> creating session
      if (loggedInUser?.id !== user.id && !isPatLogin) {
        const clientIp = (request as any)?.clientIp;
        const session: UserSessions = await this.createSession(
          user.id,
          `IP: ${clientIp || (request && requestIp.getClientIp(request)) || 'unknown'} UA: ${
            request?.headers['user-agent'] || 'unknown'
          }`,
          manager,
          user.passwordExpiry,
          extraData?.sessionCreatedAt
        );
        sessionId = session.id;
      }

      // Only actual login callers set this marker; workspace switching never invents new proof.
      const {
        oauthAuthenticationMethod,
        oauthAuthenticationProviderId,
        oauthAuthenticationMcpVerified,
        oauthAuthenticationMfaVerified,
        oauthAuthenticationReset: explicitReset,
        ssoOrganizationId: loginSsoOrganizationId,
        ssoType: loginSsoType,
        // eslint-disable-next-line @typescript-eslint/no-unused-vars -- stripped so it is never echoed to the client
        sessionCreatedAt,
        ...publicExtraData
      } = extraData || {};
      // Each SSO login sets or clears it; re-issues keep the session's value.
      const ssoOrganizationId =
        extraData && 'ssoOrganizationId' in extraData
          ? loginSsoOrganizationId
          : loggedInUser?.id === user.id
            ? loggedInUser.ssoOrganizationId
            : undefined;
      // Newest SSO login wins; a workspace switch or same-user re-login keeps it.
      const ssoType: string | undefined = isPatLogin
        ? undefined
        : (loginSsoType ?? (loggedInUser?.id === user.id ? loggedInUser?.ssoType : undefined));
      // Legacy OIDC may use a configured verifier; its browser login cannot authorize MCP consent.
      const oauthAuthenticationReset =
        explicitReset || (oauthAuthenticationMethod === 'openid' && oauthAuthenticationMcpVerified !== true);
      let workspaceAuthentication =
        !isPatLogin && !oauthAuthenticationReset && loggedInUser?.id === user.id
          ? loggedInUser.workspaceAuthentication
          : undefined;
      if (!isPatLogin && !oauthAuthenticationReset && oauthAuthenticationMethod) {
        try {
          workspaceAuthentication = await this.mcpOAuthService.captureAuthentication(
            organization?.id,
            oauthAuthenticationMethod,
            oauthAuthenticationProviderId
          );
          if (workspaceAuthentication && oauthAuthenticationMfaVerified === true) {
            workspaceAuthentication = { ...workspaceAuthentication, mfaVerified: true };
          }
        } catch {
          // Ordinary login remains available; OAuth fails closed without its signed evidence.
          workspaceAuthentication = undefined;
        }
      }
      const JWTPayload: JWTPayload = {
        ...(workspaceAuthentication ? { workspaceAuthentication } : {}),
        sessionId: sessionId,
        username: user.id,
        sub: user.email,
        organizationIds: [...organizationIds],
        isSSOLogin: isPatLogin ? false : loggedInUser?.isSSOLogin || isInstanceSSO,
        ...(!isPatLogin && ssoOrganizationId ? { ssoOrganizationId } : {}),
        isPasswordLogin: isPatLogin ? false : loggedInUser?.isPasswordLogin || isPasswordLogin,
        ...(ssoType ? { ssoType } : {}),
        ...(invitedOrganizationId ? { invitedOrganizationId } : {}),
        ...(isPatLogin ? { isPATLogin: true } : {}),
        ...(isPatLogin && extraData?.token ? { token: extraData?.token } : {}),
        ...(isPatLogin && extraData?.appId ? { appId: extraData?.appId, scope: 'App' } : {}),
        ...(isPatLogin && extraData?.patScope ? { patScope: extraData.patScope } : {}),
        ...(isPatLogin && extraData?.aiAppId ? { aiAppId: extraData.aiAppId } : {}),
        ...(isPatLogin && extraData?.fixedExpiry ? { fixedExpiry: true } : {}),
        ...(extraData?.tj_api_source ? { tj_api_source: extraData.tj_api_source } : {}),
      };

      if (organization) {
        user.organizationId = organization.id;
        // Unconditional update on login — low frequency event
        await manager.update(Organization, { id: organization.id }, { lastAccessedAt: new Date() });
      }

      const cookieOptions = this.authCookieOptions();
      let signedPat;
      if (isPatLogin) {
        signedPat = this.sign(JWTPayload);
      } else {
        response.cookie('tj_auth_token', this.sign(JWTPayload), cookieOptions);
      }
      const isCurrentOrganizationArchived = organization?.status === WORKSPACE_STATUS.ARCHIVE;

      const permissionData = await this.getPermissionDataToAuthorize(user, manager);
      const noActiveWorkspaces = await this.checkUserWorkspaceStatus(user.id, manager);

      const responsePayload = {
        organizationId: organization?.id,
        organization: organization?.name,
        isCurrentOrganizationArchived,
        ...(organization
          ? { currentOrganizationId: organization.id, currentOrganizationSlug: organization.slug }
          : { noWorkspaceAttachedInTheSession: true }),
        ...permissionData,
        // A workspace token or render login returns a machine credential without the owner's upstream
        // SSO data; an embed login keeps the viewer's own (sso-exposure.ts).
        ...((isPatLogin &&
          withholdsUpstreamSso({ isPATLogin: true, patScope: extraData?.patScope, patAppId: extraData?.appId })) ||
        withholdsUpstreamSso(user) ||
        withholdsUpstreamSso(loggedInUser)
          ? { ssoUserInfo: {} }
          : {}),
        noActiveWorkspaces,
        ...publicExtraData,
        ...(isPatLogin ? { signedPat } : {}),
      };

      return decamelizeKeys(responsePayload);
    }, manager);
  }

  async getPermissionDataToAuthorize(
    user: User,
    manager: EntityManager
  ): Promise<{
    id: string;
    email: string;
    firstName: string;
    lastName: string;
    avatar_id: string;
    admin: boolean;
    superAdmin: boolean;
    metadata: any;
    ssoUserInfo: any;
    appGroupPermissions: UserAppsPermissions;
    dataSourceGroupPermissions: UserDataSourcePermissions;
    folderGroupPermissions?: UserFolderPermissions;
    dataSourceFolderGroupPermissions?: UserFolderPermissions;
    role: GroupPermissions;
    groupPermissions: GroupPermissions[];
    userPermissions: UserPermissions;
    hasOwnPats?: boolean;
  }> {
    const groupPermissions = await this.getAllGroupsOfUser(user, manager);
    const userPermissions = await this.abilityService.resourceActionsPermission(
      user,
      {
        organizationId: user.organizationId,
        resources: [
          { resource: MODULES.APP },
          { resource: MODULES.GLOBAL_DATA_SOURCE },
          { resource: MODULES.FOLDER },
          // Renaming a data-source folder is authorized per folder by the granular "Edit folder"
          // grant, so the client needs the resolved id lists to gate the affordance.
          { resource: MODULES.DATA_SOURCE_FOLDER },
        ],
      },
      manager
    );

    let role = await this.rolesRepository.getUserRole(user.id, user.organizationId, manager);
    const isAdmin = userPermissions.isAdmin;
    const superAdmin = userPermissions.isSuperAdmin;
    const appGroupPermissions = userPermissions?.[MODULES.APP];
    const dataSourceGroupPermissions = userPermissions?.[MODULES.GLOBAL_DATA_SOURCE];
    const folderGroupPermissions = userPermissions?.[MODULES.FOLDER];
    const dataSourceFolderGroupPermissions = userPermissions?.[MODULES.DATA_SOURCE_FOLDER];
    const userDetails = await this.userRepository.getUserDetails(user.id, user.organizationId, manager);

    if (superAdmin && !role) {
      // If role is not found, fetch the admin role - Super admin not part of the organization
      role = await this.rolesRepository.getAdminRoleOfOrganization(user.organizationId, manager);
    }

    const metadata = userDetails?.userMetadata || '';
    const ssoUserInfo = userDetails?.ssoUserInfo || {};
    // Decrypt metadata values
    const decryptedMetadata = await this.decryptUserMetadata(metadata);

    return {
      id: user.id,
      email: user.email,
      firstName: user.firstName,
      lastName: user.lastName,
      avatar_id: user.avatarId,
      admin: isAdmin,
      superAdmin,
      appGroupPermissions,
      dataSourceGroupPermissions,
      folderGroupPermissions,
      dataSourceFolderGroupPermissions,
      ssoUserInfo,
      metadata: decryptedMetadata,
      role,
      groupPermissions,
      userPermissions,
    };
  }

  async decryptUserMetadata(metadata: string) {
    try {
      if (!metadata || metadata === '') {
        return {};
      }

      const decryptedMetadata = await this.encryptionService.decryptColumnValue(
        'user_details',
        'userMetadata',
        metadata
      );

      return JSON.parse(decryptedMetadata);
    } catch {
      return {};
    }
  }

  getAllGroupsOfUser(user: User, manager: EntityManager): Promise<GroupPermissions[]> {
    return this.groupPermissionsRepository.getAllUserGroups(user.id, user.organizationId, manager);
  }

  // Resolves the org's default branch id. Applies to git and non-git workspaces alike:
  // git-sync-disabled orgs show no branch on the client, but the server still resolves the
  // default branch so reads land on the default-branch rows (every org has exactly one default
  // branch, seeded on creation / backfilled). folder_apps is unaffected — it reads the raw query
  // param (absent → IS NULL for non-git), not user.branchId.
  async getDefaultBranchId(organizationId: string, manager?: EntityManager): Promise<string | null> {
    if (!organizationId) return null;
    return dbTransactionWrap(async (manager: EntityManager) => {
      const branch = await manager.findOne(WorkspaceBranch, {
        where: { organizationId, isDefault: true },
        select: ['id'],
      });
      return branch?.id ?? null;
    }, manager);
  }

  async isForeignBranch(branchId: string, organizationId: string): Promise<boolean> {
    if (!isUUID(branchId)) return true;
    return dbTransactionWrap(
      async (manager: EntityManager) =>
        (await manager.count(WorkspaceBranch, { where: { id: branchId, organizationId: Not(organizationId) } })) > 0
    );
  }

  // Restores a user's last-active branch only if it still exists and belongs to this org;
  // otherwise falls back to the org default. Used by the JWT strategy's fallback tier.
  async getActiveOrDefaultBranchId(
    organizationId: string,
    userId?: string,
    manager?: EntityManager
  ): Promise<string | null> {
    if (!organizationId) return null;
    return dbTransactionWrap(async (manager: EntityManager) => {
      if (userId) {
        const orgUser = await manager.findOne(OrganizationUser, {
          where: { userId, organizationId },
          select: ['lastBranchId'],
        });
        if (orgUser?.lastBranchId) {
          const branch = await manager.findOne(WorkspaceBranch, {
            where: { id: orgUser.lastBranchId, organizationId },
            select: ['id'],
          });
          if (branch) return branch.id;
        }
      }
      return this.getDefaultBranchId(organizationId, manager);
    }, manager);
  }

  async checkUserWorkspaceStatus(userId: string, manager?: EntityManager): Promise<boolean> {
    // Return true if user has no active workspaces
    return dbTransactionWrap(async (manager: EntityManager) => {
      return _.isEmpty(
        await this.userRepository.getUser(
          {
            id: userId,
            organizationUsers: {
              status: WORKSPACE_USER_STATUS.ACTIVE,
              organization: {
                status: WORKSPACE_STATUS.ACTIVE,
              },
            },
          },
          null,
          ['organizationUsers', 'organizationUsers.organization'],
          { id: true },
          manager
        )
      );
    }, manager);
  }

  async createSession(
    userId: string,
    device: string,
    manager?: EntityManager,
    passwordExpiry?: Date | null,
    signedInAt: Date = new Date()
  ): Promise<UserSessions> {
    return await dbTransactionWrap(async (manager: EntityManager) => {
      const session = await manager.save(
        manager.create(UserSessions, {
          userId,
          device,
          createdAt: signedInAt,
          expiry: this.getSessionExpiry(passwordExpiry, signedInAt),
          lastLoggedIn: new Date(),
        })
      );

      return session;
    }, manager);
  }

  private getIdleMinutes(): number {
    return (
      parseMinutes('USER_SESSION_EXPIRY', this.configService.get<string>('USER_SESSION_EXPIRY')) ?? DEFAULT_IDLE_MINUTES
    );
  }

  // Optional hard cap on a session's total life, measured from sign-in. Unset = sessions only expire when idle.
  protected getAbsoluteMinutes(): number | undefined {
    return parseMinutes('USER_SESSION_ABSOLUTE_EXPIRY', this.configService.get<string>('USER_SESSION_ABSOLUTE_EXPIRY'));
  }

  // Earliest of: idle window, sign-in time + absolute limit, password expiry.
  getSessionExpiry(passwordExpiry?: Date | null, createdAt: Date = new Date()): Date {
    let expiryMs = Date.now() + this.getIdleMinutes() * 60000;
    const absoluteMinutes = this.getAbsoluteMinutes();
    if (absoluteMinutes) {
      expiryMs = Math.min(expiryMs, createdAt.getTime() + absoluteMinutes * 60000);
    }
    const expiry = new Date(expiryMs);
    // A session must never outlive the user's password. Users without a password expiry are uncapped.
    return passwordExpiry && passwordExpiry < expiry ? passwordExpiry : expiry;
  }

  protected authCookieOptions(): CookieOptions {
    const absoluteMinutes = this.getAbsoluteMinutes();
    const cookieOptions: CookieOptions = {
      httpOnly: true,
      secure: isHttpsEnabled(),
      sameSite: 'strict',
      maxAge: absoluteMinutes ? absoluteMinutes * 60000 : TWO_YEARS_MS,
    };
    if (this.configService.get<string>('ENABLE_PRIVATE_APP_EMBED') === 'true') {
      // disable cookie security
      cookieOptions.sameSite = 'none';
      cookieOptions.secure = true;
    }
    applyCustomDomainCookieOptions(cookieOptions, this.configService);
    return cookieOptions;
  }

  async generateInviteSignupPayload(
    response: Response,
    user: User,
    source: string,
    manager?: EntityManager,
    ssoType?: string
  ): Promise<any> {
    const request = RequestContext?.currentContext?.req;
    const clientIp = (request as any)?.clientIp;
    const { id, email, firstName, lastName } = user;

    const session: UserSessions = await this.createSession(
      user.id,
      `IP: ${clientIp || requestIp.getClientIp(request) || 'unknown'} UA: ${
        request?.headers['user-agent'] || 'unknown'
      }`,
      manager,
      user.passwordExpiry
    );
    const sessionId = session.id;

    const JWTPayload: JWTPayload = {
      sessionId,
      username: id,
      sub: email,
      organizationIds: [],
      isSSOLogin: source === 'sso',
      isPasswordLogin: source === 'signup',
      ...(source === 'sso' && ssoType ? { ssoType } : {}),
    };

    const cookieOptions = this.authCookieOptions();
    response.cookie('tj_auth_token', this.sign(JWTPayload), cookieOptions);

    return decamelizeKeys({
      id,
      email,
      firstName,
      lastName,
    });
  }

  async generateSessionPayload(user: User, currentOrganization: Organization, appData?: any, aiCookies?: any) {
    return dbTransactionWrap(async (manager: EntityManager) => {
      const currentOrganizationId = currentOrganization?.id
        ? currentOrganization?.id
        : user?.organizationIds?.includes(user?.defaultOrganizationId)
          ? user.defaultOrganizationId
          : user?.organizationIds?.[0];
      const organizationDetails = currentOrganizationId
        ? currentOrganization
          ? currentOrganization
          : await manager.findOneOrFail(Organization, {
              where: { id: currentOrganizationId },
              select: ['slug', 'name', 'id'],
            })
        : null;

      const noWorkspaceAttachedInTheSession = (await this.checkUserWorkspaceStatus(user.id)) && !isSuperAdmin(user);
      const isAllWorkspacesArchived = await this.#isAllWorkspacesArchivedBySuperAdmin(user.id);
      const onboardingFlags = await this.#onboardingFlags(user);
      const metadata = await this.metadataUtilService.fetchMetadata();
      return decamelizeKeys({
        id: user.id,
        email: user.email,
        firstName: user.firstName,
        lastName: user.lastName,
        aiBuildNotificationsEnabled: user.aiBuildNotificationsEnabled,
        noWorkspaceAttachedInTheSession,
        isAllWorkspacesArchived,
        currentOrganizationId,
        currentOrganizationSlug: organizationDetails?.slug,
        currentOrganizationName: organizationDetails?.name,
        consulationBannerDate: metadata?.createdAt,
        ...onboardingFlags,
        ...(appData && { appData }),
        ...(user.tjApiSource && { tjApiSource: user.tjApiSource }),
        ...(aiCookies && { aiCookies }),
      });
    });
  }

  async #isAllWorkspacesArchivedBySuperAdmin(userId: string) {
    // return true if all users workspaces are archived
    const activeWorkspaces = await this.organizationUsersRepository.count({
      where: {
        userId,
        status: Not(WORKSPACE_USER_STATUS.ARCHIVED),
      },
    });
    return activeWorkspaces === 0;
  }

  async #onboardingFlags(user: User) {
    let isFirstUserOnboardingCompleted = true;
    const isOnboardingCompleted = true;
    // const isOnboardingQuestionsEnabled =
    //   this.configService.get<string>('ENABLE_ONBOARDING_QUESTIONS_FOR_ALL_SIGN_UPS') === 'true';

    const instanceUsersCount = await this.userRepository.count({
      where: { status: USER_STATUS.ACTIVE },
    });

    /* Superadmin / First user check */
    const metadata = await this.metadataUtilService.fetchMetadata();
    if (instanceUsersCount === 1 && user.userType === USER_TYPE.INSTANCE && !metadata?.onboarded) {
      /* User is only one super admin in the instance & first user */
      isFirstUserOnboardingCompleted = user.onboardingStatus === OnboardingStatus.ONBOARDING_COMPLETED;
    }

    /* Signed up user check */
    // if (
    //   instanceUsersCount > 1 &&
    //   isOnboardingQuestionsEnabled &&
    //   user.onboardingStatus !== OnboardingStatus.ONBOARDING_COMPLETED
    // ) {
    //   /* Signed up user went through onboarding flow, didn't complete */
    //   isOnboardingCompleted = false;
    // }

    return { isFirstUserOnboardingCompleted, isOnboardingCompleted };
  }

  async switchOrganization(response: Response, newOrganizationId: string, user: User, isNewOrganization?: boolean) {
    if (!(isNewOrganization || user.isPasswordLogin || user.isSSOLogin)) {
      throw new UnauthorizedException();
    }
    const newUser = await this.userRepository.findByEmail(user.email, newOrganizationId, WORKSPACE_USER_STATUS.ACTIVE);

    /* User doesn't have access to this workspace */
    if (!newUser && !isSuperAdmin(newUser)) {
      throw new UnauthorizedException("User doesn't have access to this workspace");
    }
    newUser.organizationId = newOrganizationId;

    if (!isNewOrganization) checkSsoSessionWorkspace(user, newOrganizationId);

    const organization: Organization = await this.organizationRepository.get(newUser.organizationId);

    const formConfigs: SSOConfigs = organization?.ssoConfigs?.find((sso) => sso.sso === 'form');

    if (
      !isSuperAdmin(newUser) && // bypassing login mode checks for super admin
      ((user.isPasswordLogin && !formConfigs?.enabled) || (user.isSSOLogin && !organization.inheritSSO))
    ) {
      // no configurations in organization side or Form login disabled for the organization
      throw new UnauthorizedException('Please log in to continue');
    }

    return await dbTransactionWrap(async (manager: EntityManager) => {
      // Updating default organization Id
      await this.userRepository.updateOne(newUser.id, { defaultOrganizationId: newUser.organizationId }, manager);

      return await this.generateLoginResultPayload(
        response,
        user,
        organization,
        user.isSSOLogin,
        user.isPasswordLogin,
        user
      );
    });
  }

  verifyToken(payload: string): any {
    return this.jwtService.verify(payload);
  }

  findActiveUser(email: string): Promise<User> {
    return this.userRepository.getUser({ email, status: USER_STATUS.ACTIVE });
  }

  async validateUserSession(
    userId: string,
    sessionId: string,
    organizationId?: string,
    options?: { fixedExpiry?: boolean }
  ): Promise<void> {
    // TypeORM ignores undefined where-values, so a token without these would match any live session
    if (!userId || !sessionId) throw new UnauthorizedException();
    await dbTransactionWrap(async (manager: EntityManager) => {
      const session: UserSessions = await manager.findOne(UserSessions, {
        where: {
          id: sessionId,
          expiry: MoreThanOrEqual(new Date()),
          user: {
            id: userId,
            status: USER_STATUS.ACTIVE,
          },
        },
        relations: [SessionType.USER, SessionType.PAT], // Include PAT relation
      });

      if (!session) {
        throw new UnauthorizedException();
      }

      const now = new Date();

      // ✅ Check for PAT session
      if (session.sessionType === SessionType.PAT) {
        if (!session.pat) {
          throw new UnauthorizedException('Invalid PAT session');
        }

        if (session.pat.expiresAt < now) {
          throw new UnauthorizedException('PAT token expired');
        }

        if (session.expiry < now) {
          throw new UnauthorizedException('PAT session expired');
        }

        // Extend PAT session expiry
        if (!options?.fixedExpiry) {
          session.expiry = new Date(Date.now() + session.pat.sessionExpiryMinutes * 60 * 1000);
        }
      } else {
        // Regular session extension
        if (session.expiry < now) {
          throw new UnauthorizedException('User session expired');
        }

        // Password expired while the session was live (e.g. expiry shortened after login)
        const passwordExpiry = session.user?.passwordExpiry;
        if (passwordExpiry && new Date(passwordExpiry) < now) {
          throw new UnauthorizedException('Password expired');
        }

        const absoluteMinutes = this.getAbsoluteMinutes();
        if (absoluteMinutes && session.createdAt.getTime() + absoluteMinutes * 60000 <= now.getTime()) {
          throw new UnauthorizedException('User session reached its maximum lifetime');
        }

        this.reportUserAgentChange(session);

        session.expiry = this.getSessionExpiry(passwordExpiry ? new Date(passwordExpiry) : null, session.createdAt);
      }

      // Update last_logged_in
      session.lastLoggedIn = new Date();

      manager.save(session).catch((err) => {
        console.error('error while extending session expiry', err);
      });

      // Fire-and-forget: update workspace last_accessed_at at most once per interval
      if (organizationId) {
        this.organizationRepository.touchLastAccessedAt(organizationId);
      }
    });
  }

  // Detection only: a changed User-Agent never blocks the request. Logs the event name, no user or session data.
  private reportUserAgentChange(session: UserSessions): void {
    const currentUa = RequestContext?.currentContext?.req?.headers?.['user-agent'];
    const originalUa = uaFromDevice(session.device);
    if (!currentUa || !originalUa || currentUa === originalUa) return;
    if (uaChangeReportedSessions.has(session.id)) return;
    if (uaChangeReportedSessions.size >= MAX_TRACKED_UA_SESSIONS) uaChangeReportedSessions.clear();
    uaChangeReportedSessions.add(session.id);
    console.warn('session_ua_changed');
  }

  findOrganization(slug: string, manager?: EntityManager): Promise<Organization> {
    return dbTransactionWrap(async (manager: EntityManager) => {
      const organization = await manager.findOneOrFail(Organization, {
        where: { id: slug },
        select: ['id', 'slug', 'name', 'status'],
      });
      if (organization && organization.status !== WORKSPACE_STATUS.ACTIVE)
        throw new BadRequestException('Organization is Archived');
      return organization;
    }, manager);
  }

  protected fetchJWTErrorType(options: { userStatusInOrganization: string }): string {
    switch (true) {
      case options.userStatusInOrganization === 'NOT_EXISTED':
        return 'USER_NOT_EXISTED';
      case options.userStatusInOrganization === WORKSPACE_USER_STATUS.ARCHIVED:
        return 'USER_ARCHIVED_IN_ORGANIZATION';
      case options.userStatusInOrganization === WORKSPACE_USER_STATUS.INVITED:
        return 'USER_INVITED_IN_ORGANIZATION';
      default:
        return 'SOMETHING_WENT_WRONG';
    }
  }

  async handleUnauthorizedUser(payload: any, organizationId: string): Promise<any> {
    /* Can create a seperate repository function later */
    const archivedUser = await this.userRepository.findByEmail(payload.sub, organizationId, [
      WORKSPACE_USER_STATUS.ARCHIVED,
      WORKSPACE_USER_STATUS.INVITED,
    ]);
    const status = archivedUser?.organizationUsers?.[0]?.status;
    throw new UnauthorizedException(
      JSON.stringify({
        organizationId,
        errorType: this.fetchJWTErrorType({
          userStatusInOrganization: status,
        }),
      })
    );
  }
}
