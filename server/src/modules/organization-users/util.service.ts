import { updateSecurityEntity } from '@modules/mcp-oauth/revocation';
import { User } from '@entities/user.entity';
import { dbTransactionWrap } from '@helpers/database.helper';
import { fullName, generateNextNameAndSlug, getTooljetEdition, passwordExpiryFromNow } from '@helpers/utils.helper';
import { EntityManager, In } from 'typeorm';
import {
  getUserStatusAndSource,
  lifecycleEvents,
  USER_STATUS,
  USER_TYPE,
  WORKSPACE_USER_SOURCE,
  WORKSPACE_USER_STATUS,
} from '@modules/users/constants/lifecycle';
import { BadRequestException, ConflictException, ForbiddenException, Injectable } from '@nestjs/common';
import { Organization } from '@entities/organization.entity';
import { InviteNewUserDto } from '@modules/organization-users/dto/invite-new-user.dto';
import { OrganizationUser } from '@entities/organization_user.entity';
import { EMAIL_EVENTS } from '@modules/email/constants';
import { OrganizationUsersRepository } from './repository';
import { RolesUtilService } from '../roles/util.service';
import { LicenseUserService } from '../licensing/services/user.service';
import { GROUP_PERMISSIONS_TYPE, USER_ROLE } from '../group-permissions/constants';
import { ConfigService } from '@nestjs/config';
import { LicenseTermsService } from '../licensing/interfaces/IService';
import { LICENSE_FIELD } from '../licensing/constants';
import { GroupPermissionsUtilService } from '../group-permissions/util.service';
import { RolesRepository } from '../roles/repository';
import { WORKSPACE_STATUS } from '@modules/users/constants/lifecycle';
import { InstanceSettingsUtilService } from '@modules/instance-settings/util.service';
import { UserRepository } from '@modules/users/repositories/repository';
import { UserDetailsService } from './services/user-details.service';
import { DirectActivation, FetchUserResponse, InvitedUserType, RoleUpdate, UserFilterOptions } from './types';
import { USER_ARCHIVED_IN_INSTANCE_MESSAGE } from './constants';
import { GroupPermissionsRepository } from '@modules/group-permissions/repository';
import { ERROR_HANDLER, ERROR_HANDLER_TITLE } from '@modules/organizations/constants';
import { INSTANCE_USER_SETTINGS } from '@modules/instance-settings/constants';
import { OrganizationRepository } from '@modules/organizations/repository';
import * as uuid from 'uuid';
import { LicenseOrganizationService } from '@modules/licensing/services/organization.service';
import { SessionUtilService } from '@modules/session/util.service';
import { SetupOrganizationsUtilService } from '@modules/setup-organization/util.service';
import { UserBanListRepository } from '@modules/users/repositories/user-ban-list.repository';
import { IOrganizationUsersUtilService } from './interfaces/IUtilService';
import { EventEmitter2 } from '@nestjs/event-emitter';
import { AUDIT_LOGS_REQUEST_CONTEXT_KEY, TOOLJET_EDITIONS } from '@modules/app/constants';
import { RequestContext } from '@modules/request-context/service';
import { MODULES } from '@modules/app/constants/modules';
import { UserDetails } from '@entities/user_details.entity';
import { WorkspaceUserV2ResponseDto, toWorkspaceUserV2Response } from './dto/v2';
import * as requestIp from 'request-ip';
@Injectable()
export class OrganizationUsersUtilService implements IOrganizationUsersUtilService {
  constructor(
    protected readonly rolesUtilService: RolesUtilService,
    protected readonly licenseUserService: LicenseUserService,
    protected readonly groupPermissionsUtilService: GroupPermissionsUtilService,
    protected readonly instanceSettingsUtilService: InstanceSettingsUtilService,
    protected readonly eventEmitter: EventEmitter2,
    protected readonly organizationUsersRepository: OrganizationUsersRepository,
    protected readonly configService: ConfigService,
    protected readonly licenseTermsService: LicenseTermsService,
    protected readonly rolesRepository: RolesRepository,
    protected readonly userRepository: UserRepository,
    protected readonly userDetailsService: UserDetailsService,
    protected readonly groupPermissionsRepository: GroupPermissionsRepository,
    protected readonly setupOrganizationsUtilService: SetupOrganizationsUtilService,
    protected readonly organizationRepository: OrganizationRepository,
    protected readonly sessionUtilsService: SessionUtilService,
    protected readonly licenseOrganizationService: LicenseOrganizationService,
    protected readonly userBanListRepository: UserBanListRepository
  ) {}

  updateUserMetadata(manager: EntityManager, userId: string, organizationId: string, userMetadata: any) {
    if (userMetadata) {
      return this.userDetailsService.updateUserMetadata(manager, userId, organizationId, userMetadata);
    }
    return;
  }

  async updateUserDetails(userId: string, basicDetails: Partial<User>, manager?: EntityManager) {
    const { firstName, lastName } = basicDetails;
    const userUpdatableParams = {
      firstName,
      lastName,
    };
    await this.userRepository.updateOne(userId, userUpdatableParams, manager);
  }

  async handleGroupsAndRoleChanges(
    user: Partial<User>,
    organizationId: string,
    roleUpdateObj: RoleUpdate,
    manager: EntityManager
  ) {
    await dbTransactionWrap(async (manager: EntityManager) => {
      const { addGroups, role, adminId } = roleUpdateObj;
      // Step 1 - Remove all custom groups
      if (addGroups !== undefined) {
        await this.groupPermissionsRepository.removeUserFromAllCustomGroupUser(user.id, organizationId, manager);
      }

      // Step 2 - Change the role if required
      if (role) {
        const currentRole = await this.rolesRepository.getUserRole(user.id, organizationId, manager);
        await this.rolesUtilService.editDefaultGroupUserRole(
          organizationId,
          { newRole: role, userId: user.id, updatingUserId: adminId, currentRole: currentRole },
          manager
        );
      }

      // Step 3 - Attach the new groups
      try {
        for (const addGroup of addGroups ?? []) {
          await this.groupPermissionsUtilService.addUsersToGroup(
            { allowRoleChange: false, userIds: [user.id], groupId: addGroup },
            organizationId,
            manager
          );
        }
      } catch (error: unknown) {
        if (error instanceof ConflictException) {
          throw new BadRequestException({
            message: {
              error:
                'End-users can only be granted permission to view apps. Kindly change the user role or custom group to continue.',
              title: 'Conflicting permissions',
            },
          });
        } else {
          throw error;
        }
      }

      // Step 4 - License check
      await this.licenseUserService.validateUser(manager, organizationId);
    }, manager);
  }

  async attachUserGroup(
    groups: string[],
    organizationId: string,
    userId: string,
    areGroupIds: boolean = false,
    manager?: EntityManager
  ): Promise<void> {
    if (!groups) return;
    await dbTransactionWrap(async (manager: EntityManager) => {
      if (!groups?.length) {
        return;
      }

      try {
        for (const addGroup of groups) {
          const groupQuery = areGroupIds
            ? { organizationId: organizationId, id: addGroup }
            : { organizationId: organizationId, name: addGroup };

          const orgGroupPermission = await this.groupPermissionsRepository.getGroup(groupQuery, manager);
          if (!orgGroupPermission) {
            throw new BadRequestException(`${addGroup} group does not exist for current organization`);
          }
          await this.groupPermissionsUtilService.addUsersToGroup(
            { allowRoleChange: false, userIds: [userId], groupId: orgGroupPermission.id },
            organizationId,
            manager
          );
        }
      } catch (error: unknown) {
        if (error instanceof ConflictException) {
          throw new BadRequestException({
            message: {
              error:
                'End-users can only be granted permission to view apps. Kindly change the user role or custom group to continue.',
              title: 'Conflicting permissions',
            },
          });
        } else {
          throw error;
        }
      }
    }, manager);
  }

  async updateUserStatus(userId: string, status: string, manager?: EntityManager) {
    await this.userRepository.updateOne(userId, { status }, manager);
  }

  async findInvitingUserByEmail(email: string, manager?: EntityManager): Promise<User> {
    return await dbTransactionWrap(async (manager: EntityManager) => {
      return await manager.findOne(User, {
        where: { email },
        relations: {
          organization: true,
        },
      });
    }, manager);
  }

  async validateInvitingUser(email: string, organizationId: string, manager: EntityManager): Promise<User> {
    const user = await this.findInvitingUserByEmail(email, manager);
    if (user?.status === USER_STATUS.ARCHIVED) {
      throw new BadRequestException(USER_ARCHIVED_IN_INSTANCE_MESSAGE);
    }
    if (user?.organizationUsers?.some((ou) => ou.organizationId === organizationId)) {
      throw new BadRequestException({
        message: {
          error: ERROR_HANDLER.DUPLICATE_EMAIL_PRESENT,
          title: ERROR_HANDLER_TITLE.DUPLICATE_EMAIL_PRESENT,
        },
      });
    }
    return user;
  }

  async createDefaultOrganization(manager: EntityManager) {
    const { name, slug } = generateNextNameAndSlug('My workspace');
    return await this.setupOrganizationsUtilService.create({ name, slug }, null, manager);
  }

  addUserAsAdmin(userId: string, organizationId: string, manager: EntityManager) {
    return this.rolesUtilService.addUserRole(organizationId, { role: USER_ROLE.ADMIN, userId }, manager);
  }

  async createOrUpdateUser(
    userParams: Partial<User>,
    existingUser: User,
    defaultOrganizationId: string,
    manager: EntityManager,
    activate = false
  ): Promise<User> {
    if (existingUser) {
      // A pending invite has no password yet; activating takes it over. An active account keeps its own.
      if (activate && existingUser.invitationToken) {
        await this.userRepository.updateOne(
          existingUser.id,
          {
            password: userParams.password,
            passwordExpiry: passwordExpiryFromNow(),
            status: USER_STATUS.ACTIVE,
            invitationToken: null,
            invitationTokenExpiry: null,
          },
          manager
        );
        return manager.findOneOrFail(User, { where: { id: existingUser.id } });
      }
      return existingUser;
    }
    const { email, firstName, lastName, password, source, status, onboardingStatus } = userParams;

    return await dbTransactionWrap(async (manager: EntityManager) => {
      const userType = (await manager.count(User)) === 0 ? USER_TYPE.INSTANCE : USER_TYPE.WORKSPACE;
      const expiresInvitation = getTooljetEdition() === 'cloud' && !activate;
      const linkExpiryMinutes = parseInt(process.env.LINK_EXPIRY_MINUTES || '0', 10);
      const invitationTokenExpiry =
        expiresInvitation && !isNaN(linkExpiryMinutes) && linkExpiryMinutes > 0
          ? new Date(Date.now() + linkExpiryMinutes * 60 * 1000)
          : null;

      return await this.userRepository.createOrUpdate(
        {
          email,
          firstName,
          lastName,
          password,
          onboardingStatus,
          source,
          status,
          userType,
          invitationToken: activate ? null : uuid.v4(),
          ...(activate && password && { passwordExpiry: passwordExpiryFromNow() }),
          ...(expiresInvitation && { invitationTokenExpiry }),
          defaultOrganizationId: defaultOrganizationId || null,
          createdAt: new Date(),
          updatedAt: new Date(),
        },
        manager
      );
    }, manager);
  }

  protected async mapOrganizationUserToResponse(
    orgUser: OrganizationUser,
    isBasicPlan: boolean,
    metadataFlag: boolean = false
  ): Promise<FetchUserResponse> {
    const userDetails = orgUser.user.userDetails.find((ud) => ud.organizationId === orgUser.organizationId);
    // Return custom groups for CE, skip for EE basic plan
    const isEnterpriseVersion = getTooljetEdition() === TOOLJET_EDITIONS.EE;
    let response: FetchUserResponse = {
      email: orgUser.user.email,
      firstName: orgUser.user.firstName ?? '',
      lastName: orgUser.user.lastName ?? '',
      name: fullName(orgUser.user.firstName, orgUser.user.lastName),
      id: orgUser.id,
      userId: orgUser.user.id,
      role: orgUser.role,
      status: orgUser.status,
      avatarId: orgUser.user.avatarId,
      groups:
        isBasicPlan && isEnterpriseVersion
          ? []
          : orgUser.user.userPermissions
              .filter((group) => group.type === GROUP_PERMISSIONS_TYPE.CUSTOM_GROUP)
              .map((groupPermission) => ({ name: groupPermission.name, id: groupPermission.id })),
      roleGroup: orgUser.user.userPermissions
        .filter((group) => group.type === GROUP_PERMISSIONS_TYPE.DEFAULT)
        .map((groupPermission) => ({ name: groupPermission.name, id: groupPermission.id })),
      ...(orgUser.invitationToken ? { invitationToken: orgUser.invitationToken } : {}),
      ...(orgUser.invitationTokenExpiry ? { invitationTokenExpiry: orgUser.invitationTokenExpiry } : {}),
      ...(this.configService.get<string>('HIDE_ACCOUNT_SETUP_LINK') !== 'true' && orgUser.user.invitationToken
        ? { accountSetupToken: orgUser.user.invitationToken }
        : {}),
    };

    if (metadataFlag) {
      const userMetadata = await this.sessionUtilsService.decryptUserMetadata(userDetails?.userMetadata);
      response = {
        ...response,
        userMetadata,
      };
    }

    return response;
  }

  async sendWelcomeEmail(
    user: User,
    organizationUser: OrganizationUser,
    organization: Organization,
    inviterName: string,
    isNewUser: boolean
  ): Promise<void> {
    if (isNewUser) {
      this.eventEmitter.emit('emailEvent', {
        type: EMAIL_EVENTS.SEND_WELCOME_EMAIL,
        payload: {
          to: user.email,
          name: user.firstName,
          invitationtoken: user.invitationToken,
          organizationInvitationToken: organizationUser.invitationToken,
          organizationId: organizationUser.organizationId,
          organizationName: organization.name,
          sender: inviterName,
          invitationTokenExpiry: organizationUser.invitationTokenExpiry,
        },
      });
    } else {
      this.eventEmitter.emit('emailEvent', {
        type: EMAIL_EVENTS.SEND_ORGANIZATION_USER_WELCOME_EMAIL,
        payload: {
          to: user.email,
          name: user.firstName,
          sender: inviterName,
          invitationtoken: organizationUser.invitationToken,
          organizationName: organization.name,
          organizationId: organizationUser.organizationId,
          invitationTokenExpiry: organizationUser.invitationTokenExpiry,
        },
      });
    }
  }

  async activateOrganization(organizationUser: OrganizationUser, manager?: EntityManager) {
    await dbTransactionWrap(async (manager: EntityManager) => {
      await updateSecurityEntity(manager, OrganizationUser, organizationUser.id, {
        status: WORKSPACE_USER_STATUS.ACTIVE,
        invitationToken: null,
        invitationTokenExpiry: null,
      });
    }, manager);
  }

  async personalWorkspaceCount(userId: string): Promise<number> {
    const personalWorkspacesCount = await this.personalWorkspaces(userId);
    return personalWorkspacesCount?.length;
  }

  async personalWorkspaces(userId: string): Promise<OrganizationUser[]> {
    const personalWorkspaces: Partial<OrganizationUser[]> = await this.organizationUsersRepository.find({
      select: ['organizationId', 'invitationToken', 'id'],
      where: { userId },
    });
    const personalWorkspaceArray: OrganizationUser[] = [];
    for (const workspace of personalWorkspaces) {
      const { organizationId } = workspace;
      const workspaceOwner = await this.organizationUsersRepository.find({
        where: { organizationId },
        order: { createdAt: 'ASC' },
        take: 1,
      });
      if (workspaceOwner[0]?.userId === userId) {
        /* First user of the workspace = created by the user */
        personalWorkspaceArray.push(workspace);
      }
    }

    return personalWorkspaceArray;
  }

  async getUser(token: string) {
    return await this.organizationUsersRepository.findOneOrFail({
      where: { invitationToken: token },
      relations: ['user'],
    });
  }

  prepareUserParams(inviteNewUserDto: InviteNewUserDto): Partial<User> {
    return {
      firstName: inviteNewUserDto.firstName,
      lastName: inviteNewUserDto.lastName,
      email: inviteNewUserDto.email,
      ...getUserStatusAndSource(lifecycleEvents.USER_INVITE),
    };
  }

  async checkPersonalWorkspaceAllowed(): Promise<boolean> {
    const isPersonalWorkspaceAllowedConfig = await this.instanceSettingsUtilService.getSettings(
      INSTANCE_USER_SETTINGS.ALLOW_PERSONAL_WORKSPACE
    );
    return isPersonalWorkspaceAllowedConfig === 'true';
  }

  async isAllWorkspacesArchivedBySuperAdmin(userId: string) {
    const archivedWorkspaceCount = await this.organizationUsersRepository.count({
      where: {
        userId,
        status: WORKSPACE_USER_STATUS.ARCHIVED,
      },
    });
    const allWorkspacesCount = await this.organizationUsersRepository.count({
      where: {
        userId,
      },
    });
    return allWorkspacesCount === archivedWorkspaceCount;
  }

  async fetchUsers(
    user: User,
    options: UserFilterOptions,
    page = 1
  ): Promise<{ organizationUsers: FetchUserResponse[]; total: number }> {
    const isBasicPlan = !(await this.licenseTermsService.getLicenseTerms(LICENSE_FIELD.VALID, user.organizationId));
    const pageSize = 10;

    const [organizationUsers, count] = await this.organizationUsersRepository.fetchUsersWithDetails(
      user.organizationId,
      options,
      page,
      pageSize
    );

    const result = await Promise.all(
      organizationUsers.map(async (orgUser) => this.mapOrganizationUserToResponse(orgUser, isBasicPlan, false))
    );

    return { organizationUsers: result, total: count };
  }

  async inviteUserswrapper(users, currentUser: User): Promise<void> {
    await dbTransactionWrap(async (manager) => {
      for (let i = 0; i < users.length; i++) {
        await this.inviteNewUser(currentUser, users[i], manager);
        // inviteNewUser sets one audit-log entry via RequestContext.setLocals, meant to be
        // read once by the response interceptor at the end of the request. That model can't
        // produce one entry per row in a loop, so emit and consume it here instead — one
        // 'auditLogEntry' event per invited user, same shape a single invite would produce.
        this.emitInviteAuditLogEntry();
      }
    });
  }

  private emitInviteAuditLogEntry(): void {
    const context = RequestContext.currentContext;
    const logsData = context?.res?.locals?.[AUDIT_LOGS_REQUEST_CONTEXT_KEY];
    if (!logsData?.userId) return;

    this.eventEmitter.emit('auditLogEntry', {
      ...logsData,
      ipAddress: requestIp.getClientIp(context.req),
      userAgent: context.req?.headers['user-agent'],
      resourceType: MODULES.ORGANIZATION_USER,
      actionType: 'USER_INVITE',
    });

    // Clear it so the interceptor's own end-of-request check (which would otherwise
    // still find whatever this loop last wrote here) doesn't emit a duplicate entry.
    delete context.res.locals[AUDIT_LOGS_REQUEST_CONTEXT_KEY];
  }

  // `currentUser` is the actor; its organizationId names the workspace the user joins.
  async inviteNewUser(
    currentUser: User,
    inviteNewUserDto: InviteNewUserDto,
    manager?: EntityManager,
    activation?: DirectActivation
  ): Promise<OrganizationUser> {
    return await dbTransactionWrap(async (manager: EntityManager) => {
      const userParams = {
        ...this.prepareUserParams(inviteNewUserDto),
        ...(activation && { password: activation.password, status: USER_STATUS.ACTIVE }),
      };

      const bannedUser = await this.userBanListRepository.findByEmail(userParams.email);
      if (bannedUser) {
        throw new ForbiddenException('This account has been suspended by ToolJet. Contact ToolJet support for help.');
      }

      const user = await this.validateInvitingUser(userParams.email, currentUser.organizationId, manager);

      if (user?.invitationToken) {
        await this.updateUserDetails(
          user.id,
          { firstName: userParams.firstName, lastName: userParams.lastName, source: userParams.source },
          manager
        );
      }
      const updatedUser = await this.createOrUpdateUser(
        userParams,
        user,
        currentUser.organizationId,
        manager,
        !!activation
      );
      if (inviteNewUserDto.userMetadata) {
        await this.updateUserMetadata(
          manager,
          updatedUser.id,
          currentUser.organizationId,
          inviteNewUserDto.userMetadata
        );
      }

      const currentOrganization = await this.organizationRepository.fetchOrganization(
        currentUser.organizationId,
        manager
      );

      const organizationUser = await this.organizationUsersRepository.createOne(
        updatedUser,
        currentOrganization,
        !activation,
        manager
      );

      /* Add role and groups to the user */
      if (inviteNewUserDto.role) {
        await this.rolesUtilService.addUserRole(
          currentOrganization.id,
          {
            role: inviteNewUserDto.role,
            userId: updatedUser.id,
          },
          manager
        );
      }

      await this.attachUserGroup(inviteNewUserDto.groups, currentOrganization.id, updatedUser.id, true, manager);

      await this.licenseUserService.validateUser(manager, currentOrganization.id);
      await this.licenseOrganizationService.validateOrganization(manager, currentOrganization.id);

      if (!activation) {
        const inviterName = fullName(currentUser.firstName, currentUser.lastName);
        await this.sendWelcomeEmail(
          updatedUser,
          organizationUser,
          currentOrganization,
          inviterName,
          !user || !!user.invitationToken
        );
      }
      this.eventEmitter.emit('CRM.Push', {
        email: updatedUser.email,
        firstName: updatedUser.firstName,
        lastName: updatedUser.lastName,
        role: updatedUser.role,
        isInvited: true,
      });

      const groupsArray = [];
      if (inviteNewUserDto.groups && inviteNewUserDto.groups.length > 0) {
        const groupQuery = {
          organizationId: currentOrganization.id,
          id: In(inviteNewUserDto.groups),
        };
        const orgGroupPermissions = await this.groupPermissionsRepository.find({
          where: groupQuery,
          select: ['id', 'name'],
        });
        groupsArray.push(...orgGroupPermissions.map((group) => group.name));
      }
      RequestContext.setLocals(AUDIT_LOGS_REQUEST_CONTEXT_KEY, {
        userId: currentUser.id,
        organizationId: currentOrganization.id,
        resourceId: updatedUser.id,
        resourceName: updatedUser.email,
        resourceData: {
          invited_user: {
            id: updatedUser.id,
            email: updatedUser.email,
            first_name: updatedUser.firstName,
            last_name: updatedUser.lastName,
            role: inviteNewUserDto.role,
            group: groupsArray,
          },
        },
      });

      return organizationUser;
    }, manager);
  }

  async getWorkspaceUsersV2(
    organizationUsers: OrganizationUser[],
    organizationId: string,
    manager?: EntityManager
  ): Promise<WorkspaceUserV2ResponseDto[]> {
    const m = manager ?? this.organizationUsersRepository.manager;
    const userIds = organizationUsers.map(({ userId }) => userId);
    const roles = await this.rolesRepository.getUserRoles(userIds, organizationId, m);
    const userDetails = userIds.length
      ? await m.find(UserDetails, { where: { userId: In(userIds), organizationId } })
      : [];
    const encryptedMetadata = new Map(userDetails.map((detail) => [detail.userId, detail.userMetadata]));
    const responses: WorkspaceUserV2ResponseDto[] = [];
    for (const organizationUser of organizationUsers) {
      const metadata = await this.sessionUtilsService.decryptUserMetadata(
        encryptedMetadata.get(organizationUser.userId)
      );
      responses.push(
        toWorkspaceUserV2Response(
          organizationUser.user,
          organizationUser,
          roles.get(organizationUser.userId) ?? null,
          metadata
        )
      );
    }
    return responses;
  }

  async getWorkspaceUserV2(
    userId: string,
    organizationId: string,
    manager?: EntityManager
  ): Promise<WorkspaceUserV2ResponseDto> {
    const organizationUser = await (manager ?? this.organizationUsersRepository.manager).findOneOrFail(
      OrganizationUser,
      { where: { userId, organizationId }, relations: { user: true } }
    );
    const [response] = await this.getWorkspaceUsersV2([organizationUser], organizationId, manager);
    return response;
  }

  createGroupsList(groups: string) {
    return groups?.length ? groups.split('|') : [];
  }

  convertUserRolesCasing(role: string) {
    switch (role) {
      case 'End User':
        return USER_ROLE.END_USER;
      case 'Builder':
        return USER_ROLE.BUILDER;
      case 'Admin':
        return USER_ROLE.ADMIN;
      default:
        break;
    }
  }

  async throwErrorIfUserIsLastActiveAdmin(user: User, organizationId: string) {
    const result = await this.rolesRepository.getRoleUsersList(USER_ROLE.ADMIN, organizationId);
    const allActiveAdmins = result.filter((admin) => admin.organizationUsers[0].status === USER_STATUS.ACTIVE);
    const isActiveAdmin = allActiveAdmins.some((userItem) => userItem.id === user.id);
    if (isActiveAdmin && allActiveAdmins.length == 1) {
      throw new BadRequestException('Atleast one active admin is required');
    }
  }

  async findByWorkspaceInviteToken(invitationToken: string): Promise<InvitedUserType> {
    const organizationUser = await this.organizationUsersRepository.findByInvitationToken(invitationToken);

    if (organizationUser?.organization?.status === WORKSPACE_STATUS.ARCHIVE) {
      /* Invited workspace is archive */
      const errorResponse = {
        message: {
          error: 'The workspace is archived. Please contact the super admin to get access.',
          isWorkspaceArchived: true,
        },
      };
      throw new BadRequestException(errorResponse);
    }

    const user: InvitedUserType = organizationUser?.user;
    /* Invalid organization token */
    if (!user) {
      const errorResponse = {
        message: {
          error: 'Invalid invitation token. Please ensure that you have a valid invite url',
          isInvalidInvitationUrl: true,
        },
      };
      throw new BadRequestException(errorResponse);
    }
    user.invitedOrganizationId = organizationUser.organizationId;
    user.organizationStatus = organizationUser.status;
    user.organizationUserSource = organizationUser.source;
    user.orgUserInvitationTokenExpiry = organizationUser.invitationTokenExpiry;
    return user;
  }

  addUserToWorkspace = async (user: User, workspace: Organization, manager?: EntityManager) => {
    return await dbTransactionWrap(async (manager: EntityManager) => {
      // Create organization user entry if not exists
      const existingOrgUser = await this.organizationUsersRepository.findOne({
        where: {
          userId: user.id,
          organizationId: workspace.id,
        },
      });

      if (existingOrgUser) {
        return existingOrgUser;
      }

      const organizationUser = await this.organizationUsersRepository.createOne(
        user,
        workspace,
        true,
        manager,
        WORKSPACE_USER_SOURCE.SIGNUP
      );

      // Add end-user role in default workspace if not already present
      await this.rolesUtilService.addUserRole(workspace.id, { role: USER_ROLE.END_USER, userId: user.id }, manager);

      return organizationUser;
    }, manager);
  };
}
