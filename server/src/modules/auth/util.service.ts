import { positiveMinutes } from '@helpers/account-links';
import { Injectable, UnauthorizedException } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import * as bcrypt from 'bcrypt';
import { User } from '../../entities/user.entity';
import { UserRepository } from '@modules/users/repositories/repository';
import { LicenseUserService } from '@modules/licensing/services/user.service';
import { RolesUtilService } from '@modules/roles/util.service';
import { OrganizationUser } from '../../entities/organization_user.entity';
import * as uuid from 'uuid';
import { Organization } from '../../entities/organization.entity';
import { EntityManager } from 'typeorm';
import {
  getUserErrorMessages,
  getUserStatusAndSource,
  USER_STATUS,
  lifecycleEvents,
  WORKSPACE_USER_STATUS,
  WORKSPACE_USER_SOURCE,
} from '@modules/users/constants/lifecycle';
import { INSTANCE_SYSTEM_SETTINGS } from '../instance-settings/constants';
import { OrganizationUsersUtilService } from '../organization-users/util.service';
import { GROUP_PERMISSIONS_TYPE, USER_ROLE } from '@modules/group-permissions/constants';
import { dbTransactionWrap } from 'src/helpers/database.helper';
import { DeepPartial } from 'typeorm';
import { SSOType } from '../../entities/sso_config.entity';
import { LicenseTermsService } from '../licensing/interfaces/IService';
import { GroupPermissionsUtilService } from '../group-permissions/util.service';
import { App } from '../../entities/app.entity';
import { In } from 'typeorm';
import UserResponse from './oauth/models/user_response';
import { SSOConfigs } from '../../entities/sso_config.entity';
import { OnboardingUtilService } from '@modules/onboarding/util.service';
import { InstanceSettingsUtilService } from '@modules/instance-settings/util.service';
import { OrganizationRepository } from '@modules/organizations/repository';
import { RolesRepository } from '@modules/roles/repository';
import { GroupPermissions } from '@entities/group_permissions.entity';
import { ProfileUtilService } from '@modules/profile/util.service';
import { OrganizationUsersRepository } from '@modules/organization-users/repository';
import { SessionUtilService } from '@modules/session/util.service';
import { OnboardingStatus } from '@modules/onboarding/constants';
import { isSuperAdmin } from '@helpers/utils.helper';
import { refuseOutsideSsoWorkspace } from '@helpers/sso-workspace-isolation.helper';
import { IAuthUtilService } from './interfaces/IUtilService';
import { SetupOrganizationsUtilService } from '@modules/setup-organization/util.service';
import { GroupPermissionsRepository } from '@modules/group-permissions/repository';
import { UserBanListRepository } from '@modules/users/repositories/user-ban-list.repository';

@Injectable()
export class AuthUtilService implements IAuthUtilService {
  constructor(
    protected readonly userRepository: UserRepository,
    protected readonly licenseUserService: LicenseUserService,
    protected readonly configService: ConfigService,
    protected readonly licenseTermsService: LicenseTermsService,
    protected readonly organizationUsersUtilService: OrganizationUsersUtilService,
    protected readonly organizationUsersRepository: OrganizationUsersRepository,
    protected readonly organizationRepository: OrganizationRepository,
    protected readonly sessionUtilService: SessionUtilService,
    protected readonly roleUtilService: RolesUtilService,
    protected readonly groupPermissionsUtilService: GroupPermissionsUtilService,
    protected readonly onboardingUtilService: OnboardingUtilService,
    protected readonly instanceSettingsUtilService: InstanceSettingsUtilService,
    protected readonly rolesRepository: RolesRepository,
    protected readonly profileUtilService: ProfileUtilService,
    protected readonly setupOrganizationsUtilService: SetupOrganizationsUtilService,
    protected readonly groupPermissionsRepository: GroupPermissionsRepository,
    protected readonly userBanListRepository: UserBanListRepository
  ) {}

  async checkUserBanned(email: string): Promise<void> {
    const bannedUser = await this.userBanListRepository.findByEmail(email);
    if (bannedUser) {
      throw new UnauthorizedException('This account has been suspended by ToolJet. Contact ToolJet support for help.');
    }
  }

  async validateLoginUser(email: string, password: string, organizationId?: string): Promise<User> {
    const user = await this.userRepository.findByEmail(email, organizationId, [
      WORKSPACE_USER_STATUS.ACTIVE,
      WORKSPACE_USER_STATUS.ARCHIVED,
    ]);

    if (!user) {
      throw new UnauthorizedException('Invalid credentials');
    }

    if (user.status !== USER_STATUS.ACTIVE) {
      throw new UnauthorizedException(getUserErrorMessages(user.status));
    }

    const bannedUser = await this.userBanListRepository.findByEmail(email);
    if (bannedUser) {
      throw new UnauthorizedException('This account has been suspended by ToolJet. Contact ToolJet support for help.');
    }

    if (organizationId) {
      const organizationUser = user.organizationUsers.find(
        (organizationUser) => organizationUser.organizationId === organizationId
      );
      if (organizationUser && organizationUser.status === WORKSPACE_USER_STATUS.ARCHIVED) {
        throw new UnauthorizedException(
          'You have been archived from this workspace. Sign in to another workspace or contact admin to know more.'
        );
      }
    }

    await this.checkPassword(user, password);
    return user;
  }

  async checkPassword(user: User, password: string): Promise<void> {
    const limit = Number(this.configService.get<string>('PASSWORD_RETRY_LIMIT') || 5);
    const retryLimit = Number.isInteger(limit) && limit > 0 && limit <= 32767 ? limit : 5;
    const enforceLimit = this.configService.get<string>('DISABLE_PASSWORD_RETRY_LIMIT') !== 'true';
    if (enforceLimit && user.passwordRetryCount >= retryLimit && user.passwordLockedUntil > new Date()) {
      throw new UnauthorizedException('Maximum password retry limit reached. Try again later or use Forgot Password.');
    }

    if (!(await bcrypt.compare(password, user.password))) {
      if (enforceLimit) {
        const minutes = positiveMinutes(this.configService.get<string>('PASSWORD_LOCKOUT_MINUTES'), 15);
        await this.userRepository.recordFailedPassword(user, retryLimit, minutes);
      }
      throw new UnauthorizedException('Invalid credentials');
    }
  }

  async getSignupUserOnboardingDetails(user: User) {
    return {
      ...(await this.onboardingUtilService.getCommonOnboardingDetails(user)),
      userId: user.id,
      resumeOnboardingSession: ![OnboardingStatus.NOT_STARTED, OnboardingStatus.ONBOARDING_COMPLETED].includes(
        user.onboardingStatus as OnboardingStatus
      ),
    };
  }

  verifyToken(token: string) {
    try {
      const signedJwt = this.sessionUtilService.verifyToken(token);
      return signedJwt;
    } catch {
      return null;
    }
  }

  /** A workspace-chosen identity provider signs in existing accounts only when they are active members there. */
  async checkSsoWorkspaceMembership(
    email: string,
    organizationId: string,
    configId: string,
    manager: EntityManager
  ): Promise<void> {
    const user = await manager.findOne(User, { where: { email: email.toLowerCase() } });
    if (!user || user.invitationToken) return;
    const context = { userId: user.id, organizationId, configId };
    if (isSuperAdmin(user)) return refuseOutsideSsoWorkspace('super admin', context);
    const isActiveMember = await manager.exists(OrganizationUser, {
      where: { userId: user.id, organizationId, status: WORKSPACE_USER_STATUS.ACTIVE },
    });
    if (!isActiveMember) refuseOutsideSsoWorkspace('not an active member', context);
  }

  async findOrCreateUser(
    { firstName, lastName, email, sso, groups: ssoGroups, profilePhoto }: any,
    organization: DeepPartial<Organization>,
    manager?: EntityManager
  ): Promise<User> {
    // User not exist in the workspace, creating
    let user: User;
    user = await this.userRepository.findByEmail(email);
    const organizationUser: OrganizationUser = user?.organizationUsers?.find(
      (ou) => ou.organizationId === organization.id
    );

    if (organizationUser?.status === WORKSPACE_USER_STATUS.ARCHIVED) {
      throw new UnauthorizedException('User is archived in the workspace');
    }

    const bannedUser = await this.userBanListRepository.findByEmail(email);
    if (bannedUser) {
      throw new UnauthorizedException('This account has been suspended by ToolJet. Contact ToolJet support for help.');
    }

    const isNewUser = !user;
    if (isNewUser) {
      const { source, status } = getUserStatusAndSource(lifecycleEvents.USER_SSO_ACTIVATE, sso);
      user = await this.userRepository.createOrUpdate(
        {
          firstName,
          lastName,
          email,
          source,
          status,
          /* Default password for sso-signed workspace user */
          password: uuid.v4(),
          role: USER_ROLE.END_USER,
          defaultOrganizationId: organization.id,
        },
        manager
      );
    }

    /* Create avatar if profilePhoto available */
    if (isNewUser && profilePhoto) {
      try {
        await this.profileUtilService.addAvatar(user.id, profilePhoto, `${email}.jpeg`);
      } catch (error) {
        /* Should not break the flow */
        console.log('Profile picture upload failed', error);
      }
    }

    // Setting up invited organization, organization user status should be invited if user status is invited
    await this.organizationUsersRepository.createOne(
      user,
      organization,
      !!user.invitationToken,
      manager,
      WORKSPACE_USER_SOURCE.SIGNUP
    );
    await this.organizationUsersUtilService.attachUserGroup(
      [USER_ROLE.END_USER],
      organization.id,
      user.id,
      false,
      manager
    );
    return user;
  }

  async getSSOConfigs(ssoType: SSOType.GOOGLE | SSOType.GIT): Promise<Partial<SSOConfigs>> {
    switch (ssoType) {
      case SSOType.GOOGLE:
        return {
          enabled: !!this.configService.get<string>('SSO_GOOGLE_OAUTH2_CLIENT_ID'),
          configs: { clientId: this.configService.get<string>('SSO_GOOGLE_OAUTH2_CLIENT_ID') },
        };
      case SSOType.GIT:
        return {
          enabled: !!this.configService.get<string>('SSO_GIT_OAUTH2_CLIENT_ID'),
          configs: {
            clientId: this.configService.get<string>('SSO_GIT_OAUTH2_CLIENT_ID'),
            clientSecret: this.configService.get<string>('SSO_GIT_OAUTH2_CLIENT_SECRET'),
            hostName: this.configService.get<string>('SSO_GIT_OAUTH2_HOST'),
          },
        };
      default:
        return;
    }
  }

  async getInstanceSSOConfigsOfType(ssoType: SSOType.GOOGLE | SSOType.GIT): Promise<DeepPartial<SSOConfigs>> {
    const instanceSettings = await this.instanceSettingsUtilService.getSettings([
      INSTANCE_SYSTEM_SETTINGS.ALLOWED_DOMAINS,
      INSTANCE_SYSTEM_SETTINGS.ENABLE_SIGNUP,
    ]);
    return {
      organization: {
        enableSignUp: instanceSettings?.ENABLE_SIGNUP === 'true',
        domain: instanceSettings?.ALLOWED_DOMAINS,
      },
      sso: ssoType,
      ...(await this.getSSOConfigs(ssoType)),
    };
  }

  syncUserAndGroups = async (
    userResponse: UserResponse,
    userId: string,
    organizationId: string,
    manager: EntityManager
  ) => {
    await dbTransactionWrap(async (manager) => {
      const { groups: ssoGroups, profilePhoto, email } = userResponse;
      const normalizedSsoGroups =
        ssoGroups?.map((group) => {
          switch (group.toLowerCase()) {
            case USER_ROLE.ADMIN:
            case USER_ROLE.BUILDER:
            case USER_ROLE.END_USER:
              return group.toLowerCase(); // Normalize these specific entries to lowercase
            default:
              return group;
          }
        }) || [];

      // groups contains all group details from idp
      const groups = normalizedSsoGroups
        ? await manager.find(GroupPermissions, {
            where: {
              name: In(normalizedSsoGroups),
              organizationId,
            },
          })
        : [];

      // Custom groups details
      const customGroups = groups.filter((group) => group.type === GROUP_PERMISSIONS_TYPE.CUSTOM_GROUP);
      const groupsIds = customGroups?.map((group) => group.id) || [];

      // Determine the highest order role (admin > builder > end-user)
      let newRole: USER_ROLE = null;
      const rolePriority = {
        [USER_ROLE.ADMIN]: 1,
        [USER_ROLE.BUILDER]: 2,
        [USER_ROLE.END_USER]: 3,
      };

      const roleGroups = groups.filter((group) => {
        return [USER_ROLE.ADMIN, USER_ROLE.END_USER, USER_ROLE.BUILDER].includes(group.name as USER_ROLE);
      });

      // Role is assigned
      if (roleGroups.length > 0) {
        // If only one role -> consider it
        if (roleGroups.length === 1) {
          newRole = roleGroups[0]?.name as USER_ROLE;
        } else {
          // Find higher order role
          newRole = roleGroups.reduce((highestRole, currentGroup) => {
            const currentRole = currentGroup.name as USER_ROLE;
            return rolePriority[currentRole] < rolePriority[highestRole] ? currentRole : highestRole;
          }, USER_ROLE.END_USER); // Default to END_USER if no higher role is found

          // Check if any custom group is editable
          const isEditableGroup = await Promise.all(
            customGroups.map((group) => this.roleUtilService.isEditableGroup(group, manager))
          );
          const hasEditableGroup = isEditableGroup.some((isEditable) => isEditable);

          // If any custom group is editable, ensure the role is at least 'builder' -> Not considering role mapping
          if (hasEditableGroup && rolePriority[newRole] > rolePriority[USER_ROLE.BUILDER]) {
            newRole = USER_ROLE.BUILDER;
          }
        }
      } else {
        // No explicit role group mapped from IdP — derive role from custom groups if present,
        // only elevating (never demoting). If no custom groups, preserve existing role.
        const existingRoleObj = await this.rolesRepository.getUserRole(userId, organizationId, manager);
        const existingRole = existingRoleObj?.name as USER_ROLE;

        if (existingRole) {
          if (customGroups.length > 0) {
            // Infer required role from custom groups. If it demands a higher privilege
            // than the user currently holds, elevate — never demote.
            const inferredRole = await this.findUserRoleFromGroups(customGroups, manager);
            newRole = rolePriority[inferredRole] < rolePriority[existingRole] ? inferredRole : existingRole;
          } else {
            newRole = existingRole;
          }
        } else {
          // New user with no existing role — infer from custom group permissions
          newRole = await this.findUserRoleFromGroups(customGroups, manager);
          if (newRole === USER_ROLE.END_USER) {
            // If new role is end user but user is app owner, assign editor role
            const appCounts = await manager.count(App, {
              where: {
                userId: userId,
                organizationId: organizationId,
              },
            });
            if (appCounts > 0) {
              newRole = USER_ROLE.END_USER;
            }
          }
        }
      }

      // Remove user from existing custom groups (will be re-added below from IdP mapping)
      await this.groupPermissionsUtilService.deleteFromAllCustomGroupUser(userId, organizationId);

      /* Sync LDAP / SAML / OIDC groups before signup to the workspace */
      const currentRoleObj = await this.rolesRepository.getUserRole(userId, organizationId, manager);

      const currentRole = currentRoleObj?.name as USER_ROLE;

      // IF current role is empty -> user not exist
      // IF new role not equals current one
      if (!currentRole || newRole !== currentRole) {
        const adminUser = await this.groupPermissionsRepository.getAdminUserForOrg(organizationId);
        await this.roleUtilService.editDefaultGroupUserRole(
          organizationId,
          { newRole, userId, currentRole: currentRoleObj, updatingUserId: adminUser.id },
          manager
        );
      }

      if (ssoGroups?.length) {
        await this.organizationUsersUtilService.attachUserGroup(groupsIds, organizationId, userId, true, manager);
        await this.licenseUserService.validateUser(manager, organizationId);
      }

      /* Create avatar if profilePhoto available */
      if (profilePhoto) {
        try {
          await this.profileUtilService.addAvatar(userId, profilePhoto, `${email}.jpeg`);
        } catch (error) {
          /* Should not break the flow */
          console.log('Profile picture upload failed', error);
        }
      }
    }, manager);
  };

  protected async findUserRoleFromGroups(groups: GroupPermissions[], manager: EntityManager): Promise<USER_ROLE> {
    return await dbTransactionWrap(async (manager) => {
      let builderLevelRole = false;

      await Promise.all(
        groups.map(async (group) => {
          const isBuilderGroup = await this.roleUtilService.isEditableGroup(group, group?.organizationId, manager);
          builderLevelRole = builderLevelRole || isBuilderGroup;
        })
      );

      return builderLevelRole ? USER_ROLE.BUILDER : USER_ROLE.END_USER;
    }, manager);
  }
}
