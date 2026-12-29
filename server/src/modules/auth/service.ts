import { withholdsUpstreamSso } from '@modules/session/sso-exposure';
import {
  BadRequestException,
  ForbiddenException,
  GoneException,
  Injectable,
  NotFoundException,
  UnauthorizedException,
} from '@nestjs/common';
import { User } from '@entities/user.entity';
import { Organization } from 'src/entities/organization.entity';
import { SSOConfigs } from 'src/entities/sso_config.entity';
import { EntityManager, IsNull } from 'typeorm';
import { USER_STATUS, WORKSPACE_USER_STATUS } from '@modules/users/constants/lifecycle';
import { isSuperAdmin, generateNextNameAndSlug, validatePasswordDomain } from 'src/helpers/utils.helper';
import { dbTransactionWrap, getConnectionInstance } from 'src/helpers/database.helper';
import { InstanceSettingsUtilService } from '@modules/instance-settings/util.service';
import { Response } from 'express';
import { AppAuthenticationDto } from './dto';
import * as uuid from 'uuid';
import { INSTANCE_USER_SETTINGS } from '@modules/instance-settings/constants';
import { EventEmitter2 } from '@nestjs/event-emitter';
import { OrganizationRepository } from '@modules/organizations/repository';
import { EMAIL_EVENTS } from '@modules/email/constants';
import { UserRepository } from '../users/repositories/repository';
import { AuthUtilService } from './util.service';
import { SessionUtilService } from '../session/util.service';
import { IAuthService } from './interfaces/IService';
import { SetupOrganizationsUtilService } from '@modules/setup-organization/util.service';
import { RequestContext } from '@modules/request-context/service';
import { AUDIT_LOGS_REQUEST_CONTEXT_KEY } from '@modules/app/constants';
import { decamelizeKeysExcept } from 'src/helpers/utils.helper';
import { validatePasswordServer } from 'src/helpers/utils.helper';
import * as bcrypt from 'bcrypt';

@Injectable()
export class AuthService implements IAuthService {
  constructor(
    protected userRepository: UserRepository,
    protected authUtilService: AuthUtilService,
    protected sessionUtilService: SessionUtilService,
    protected organizationRepository: OrganizationRepository,
    protected instanceSettingsUtilService: InstanceSettingsUtilService,
    protected setupOrganizationsUtilService: SetupOrganizationsUtilService,
    protected eventEmitter: EventEmitter2
  ) {}

  async login(
    response: Response,
    appAuthDto: AppAuthenticationDto,
    organizationId?: string | undefined,
    loggedInUser?: User
  ) {
    let organization: Organization;
    const { email, password, redirectTo } = appAuthDto;
    let invitingOrganizationId: string | undefined;

    const isInviteRedirect =
      redirectTo?.startsWith('/organization-invitations/') || redirectTo?.startsWith('/invitations/');

    let user: User;
    if (isInviteRedirect) {
      invitingOrganizationId = organizationId;
      /* give access to the default organization */
      user = await this.userRepository.findByEmail(email, organizationId, [WORKSPACE_USER_STATUS.INVITED]);
      if (!user || !user.password) {
        throw new UnauthorizedException('Invalid credentials');
      }
      const isPasswordMatching = await bcrypt.compare(password, user?.password);
      if (!isPasswordMatching) {
        throw new UnauthorizedException('Invalid credentials');
      }
      if (user.passwordExpiry && new Date() > user.passwordExpiry) {
        throw new ForbiddenException({ message: 'PASSWORD_EXPIRED', email: user.email });
      }
      organizationId = undefined;
    } else {
      user = await this.authUtilService.validateLoginUser(email, password, organizationId);

      if (user.passwordExpiry && new Date() > user.passwordExpiry) {
        throw new ForbiddenException({ message: 'PASSWORD_EXPIRED', email: user.email });
      }
    }

    const allowPersonalWorkspace =
      isSuperAdmin(user) ||
      (await this.instanceSettingsUtilService.getSettings(INSTANCE_USER_SETTINGS.ALLOW_PERSONAL_WORKSPACE)) === 'true';

    return await dbTransactionWrap(async (manager: EntityManager) => {
      if (!organizationId) {
        // Global login
        // Determine the organization to be loaded

        const organizationList: Organization[] = await this.organizationRepository.findOrganizationWithLoginSupport(
          user,
          'form'
        );

        const defaultOrgDetails: Organization = organizationList?.find((og) => og.id === user.defaultOrganizationId);
        const activeOrgs = organizationList?.filter((org) => org.status !== 'archived') || [];
        // Filter out archived organizations to get only active organizations available for login ---> Prevents users from being assigned to an archived organizations during login
        if (defaultOrgDetails && defaultOrgDetails?.status !== 'archived') {
          // default organization form login enabled
          organization = defaultOrgDetails;
        } else if (activeOrgs.length > 0) {
          // default organization form login not enabled, picking first one from form enabled list
          organization = activeOrgs[0];
        } else if (allowPersonalWorkspace && !isInviteRedirect) {
          // no form login enabled organization available for user - creating new one
          const { name, slug } = generateNextNameAndSlug('My workspace');
          organization = await this.setupOrganizationsUtilService.create({ name, slug }, user, manager);
        } else {
          if (!isInviteRedirect) throw new UnauthorizedException('User is not assigned to any workspaces');
        }

        if (organization) user.organizationId = organization.id;
        /* CASE: No active workspace. But one workspace with invited status. waiting for activation */
        if (isInviteRedirect && !organization) user.organizationId = invitingOrganizationId ?? '';

        // Validate password domain for global login (org overrides instance)
        if (organization && !isSuperAdmin(user)) {
          if (
            !(await validatePasswordDomain(
              email,
              organization.passwordAllowedDomains,
              organization.passwordRestrictedDomains,
              this.instanceSettingsUtilService
            ))
          ) {
            throw new UnauthorizedException(
              `This login method is not available for your domain. Please contact admin or try another method.`
            );
          }
        }
      } else {
        // organization specific login
        // No need to validate user status, validateUser() already covers it
        user.organizationId = organizationId;

        organization = await this.organizationRepository.get(user.organizationId);

        const formConfigs: SSOConfigs = organization?.ssoConfigs?.find((sso) => sso.sso === 'form');

        if (!formConfigs?.enabled && !isSuperAdmin(user)) {
          // no configurations in organization side or Form login disabled for the organization
          throw new UnauthorizedException('Password login is disabled for the organization');
        }

        // Validate password domain with org/instance hierarchy (org overrides instance)
        if (!isSuperAdmin(user)) {
          if (
            !(await validatePasswordDomain(
              email,
              organization.passwordAllowedDomains,
              organization.passwordRestrictedDomains,
              this.instanceSettingsUtilService
            ))
          ) {
            throw new UnauthorizedException(
              `This login method is not available for your domain. Please contact admin or try another method.`
            );
          }
        }
      }

      const shouldUpdateDefaultOrgId =
        user.defaultOrganizationId && user.organizationId && user.defaultOrganizationId !== user.organizationId;
      const updateData = {
        ...(shouldUpdateDefaultOrgId && { defaultOrganizationId: organization?.id }),
        passwordRetryCount: 0,
        forgotPasswordToken: null,
        forgotPasswordTokenExpiry: null,
      };

      await this.userRepository.updateOne(user.id, updateData, manager);

      if (!isInviteRedirect) {
        RequestContext.setLocals(AUDIT_LOGS_REQUEST_CONTEXT_KEY, {
          userId: user.id,
          organizationId: organization.id,
          resourceId: user.id,
          resourceName: user.email,
          resourceData: {
            auth_method: 'password',
          },
        });

        const mfaChallenge = await this.maybeRequireMfa(user);
        if (mfaChallenge) {
          return mfaChallenge;
        }
      }

      return await this.sessionUtilService.generateLoginResultPayload(
        response,
        user,
        organization,
        false,
        true,
        loggedInUser,
        manager,
        undefined,
        // Invitation login intentionally skips MFA; it cannot authorize a new OAuth connection.
        isInviteRedirect ? { oauthAuthenticationReset: true } : { oauthAuthenticationMethod: 'form' }
      );
    });
  }

  // Overridden on EE to gate login behind authenticator-app MFA. Returns null when MFA
  // isn't required (CE/Cloud never require it), in which case login proceeds as normal.
  // When MFA is required, returns the `{ mfa_required, mfa_token, ... }` payload to send
  // to the client instead of issuing a session.
  protected async maybeRequireMfa(_user: User): Promise<any | null> {
    return null;
  }

  async authorizeOrganization(user: User) {
    // No transaction: some of these reads take their own connection, and holding one while waiting for
    // another exhausts the pool under concurrency. The one write comes last, so a failed read skips it.
    return await dbTransactionWrap(async (manager: EntityManager) => {
      const organization = await this.organizationRepository.get(user.organizationId);

      const permissionData = await this.sessionUtilService.getPermissionDataToAuthorize(user, manager);

      // Matches the default this request started with, so a workspace switch made meanwhile is kept.
      if (!user.oauthAppId && !user.isPATLogin && user.defaultOrganizationId !== user.organizationId)
        await this.userRepository.updateOne(
          { id: user.id, defaultOrganizationId: user.defaultOrganizationId ?? IsNull() },
          { defaultOrganizationId: user.organizationId },
          manager
        );

      // This is a browser response boundary. Do not expose stored IdP tokens to a workspace token,
      // render or OAuth session (sso-exposure.ts), or mutate the shared permission data used by
      // server-side SSO query bindings.
      const responsePermissionData = withholdsUpstreamSso(user)
        ? { ...permissionData, ssoUserInfo: {} }
        : permissionData;

      return decamelizeKeysExcept(
        {
          currentOrganizationId: user.organizationId,
          currentOrganizationSlug: organization.slug,
          currentOrganizationName: organization.name,
          currentUser: {
            id: user.id,
            email: user.email,
            firstName: user.firstName,
            lastName: user.lastName,
            avatarId: user.avatarId,
            aiBuildNotificationsEnabled: user.aiBuildNotificationsEnabled,
            ssoUserInfo: responsePermissionData.ssoUserInfo,
            metadata: responsePermissionData.metadata,
            createdAt: user.createdAt,
          },
          ...responsePermissionData,
        },
        ['metadata']
      );
    }, getConnectionInstance().manager);
  }

  async switchOrganization(response: Response, newOrganizationId: string, user: User, isNewOrganization?: boolean) {
    return await this.sessionUtilService.switchOrganization(response, newOrganizationId, user, isNewOrganization);
  }

  async resetPassword(token: string, password: string) {
    validatePasswordServer(password);

    // Try forgot password token first
    let user = await this.userRepository.getUser({ forgotPasswordToken: token });
    let isExpiredPasswordFlow = false;

    if (!user) {
      // Try expired password token (no link expiry for this flow)
      user = await this.userRepository.getUser({ expiredPasswordToken: token });
      isExpiredPasswordFlow = true;
    }

    if (!user) {
      throw new NotFoundException(
        'Invalid Reset Password URL. Please ensure you have the correct URL for resetting your password.'
      );
    }

    if (!isExpiredPasswordFlow && user.forgotPasswordTokenExpiry && new Date() > user.forgotPasswordTokenExpiry) {
      throw new GoneException('Reset password link has expired. Please request a new one.');
    }

    if (isExpiredPasswordFlow) {
      const isSamePassword = await bcrypt.compare(password, user.password);
      if (isSamePassword) {
        throw new BadRequestException('New password must be different from your current password.');
      }
    }

    const rawExpiryDays = parseInt(process.env.PASSWORD_EXPIRY_DAYS || '0', 10);
    const passwordExpiry =
      !isNaN(rawExpiryDays) && rawExpiryDays > 0 ? new Date(Date.now() + rawExpiryDays * 24 * 60 * 60 * 1000) : null;

    await this.userRepository.updateOne(user.id, {
      password,
      forgotPasswordToken: null,
      forgotPasswordTokenExpiry: null,
      ...(isExpiredPasswordFlow && { expiredPasswordToken: null }),
      passwordRetryCount: 0,
      passwordExpiry,
    });

    await this.sessionUtilService.terminateAllSessions(user.id);

    RequestContext.setLocals(AUDIT_LOGS_REQUEST_CONTEXT_KEY, {
      userId: user.id,
      organizationId: user.defaultOrganizationId,
      resourceId: user.id,
      resourceName: user.email,
    });
  }

  async forgotPassword(email: string, redirectTo?: string, orgSlug?: string) {
    const user = await this.userRepository.findByEmail(email);
    if (!user) {
      // No need to throw error - To prevent Username Enumeration vulnerability
      return;
    }
    if (user.status === USER_STATUS.ARCHIVED) {
      throw new BadRequestException('You have been archived from this instance. Contact super admin to know more');
    }
    const forgotPasswordToken = uuid.v4();
    const linkExpiryMinutes = parseInt(process.env.LINK_EXPIRY_MINUTES || '0', 10);
    const forgotPasswordTokenExpiry =
      !isNaN(linkExpiryMinutes) && linkExpiryMinutes > 0 ? new Date(Date.now() + linkExpiryMinutes * 60 * 1000) : null;

    await this.userRepository.updateOne(user.id, { forgotPasswordToken, forgotPasswordTokenExpiry });

    RequestContext.setLocals(AUDIT_LOGS_REQUEST_CONTEXT_KEY, {
      userId: user.id,
      organizationId: user.defaultOrganizationId,
      resourceId: user.id,
      resourceName: user.email,
    });

    this.eventEmitter.emit('emailEvent', {
      type: EMAIL_EVENTS.SEND_PASSWORD_RESET_EMAIL,
      payload: {
        to: email,
        token: forgotPasswordToken,
        firstName: user.firstName,
        organizationId: user.defaultOrganizationId,
        forgotPasswordTokenExpiry,
        ...(redirectTo && { redirectTo }),
        ...(orgSlug && { orgSlug }),
      },
    });
  }

  async verifyResetToken(token: string): Promise<{ valid: boolean; reason?: string }> {
    // Check forgot password token (has expiry)
    const userByForgot = await this.userRepository.getUser({ forgotPasswordToken: token });
    if (userByForgot) {
      if (userByForgot.forgotPasswordTokenExpiry && new Date() > userByForgot.forgotPasswordTokenExpiry) {
        return { valid: false, reason: 'expired' };
      }
      return { valid: true };
    }

    // Check expired password token (no expiry)
    const userByExpired = await this.userRepository.getUser({ expiredPasswordToken: token });
    if (userByExpired) return { valid: true };

    // Token not found — already used or never existed
    return { valid: false, reason: 'invalid' };
  }

  async passwordExpiredReset(email: string, redirectTo?: string, orgSlug?: string): Promise<void> {
    const user = await this.userRepository.findByEmail(email);
    if (!user) {
      // Prevent username enumeration
      return;
    }

    // Re-use existing token if present to support re-send without invalidating the link
    let token = user.expiredPasswordToken;
    if (!token) {
      token = uuid.v4();
      await this.userRepository.updateOne(user.id, { expiredPasswordToken: token });
    }

    this.eventEmitter.emit('emailEvent', {
      type: EMAIL_EVENTS.SEND_PASSWORD_EXPIRED_RESET_EMAIL,
      payload: {
        to: email,
        token,
        firstName: user.firstName,
        organizationId: user.defaultOrganizationId,
        ...(redirectTo && { redirectTo }),
        ...(orgSlug && { orgSlug }),
      },
    });
  }

  async superAdminLogin(response: Response, appAuthDto: AppAuthenticationDto) {
    const { email } = appAuthDto;
    const user = await this.userRepository.findByEmail(email);

    if (!user || !isSuperAdmin(user)) {
      throw new UnauthorizedException('Only super admin can login through this url');
    }

    const defaultWorkspace = await this.organizationRepository.getDefaultWorkspaceOfInstance();
    return this.login(response, appAuthDto, defaultWorkspace?.id);
  }
}
