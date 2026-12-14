import { updateSecurityEntity } from '@modules/mcp-oauth/revocation';
import { Injectable } from '@nestjs/common';
import { User } from '../../entities/user.entity';
import { EntityManager } from 'typeorm';
import { OrganizationUser } from 'src/entities/organization_user.entity';
import { BadRequestException, ConflictException, NotAcceptableException } from '@nestjs/common';
import { USER_STATUS, WORKSPACE_USER_SOURCE, WORKSPACE_USER_STATUS } from '@modules/users/constants/lifecycle';
import { dbTransactionWrap } from '@helpers/database.helper';
import { USER_ROLE } from '@modules/group-permissions/constants';
import { GroupPermissionsUtilService } from '@modules/group-permissions/util.service';
import { OrganizationUsersRepository } from '@modules/organization-users/repository';
import { isSuperAdmin } from '@helpers/utils.helper';
import { EventEmitter2 } from '@nestjs/event-emitter';
import { InviteNewUserDto } from '@modules/organization-users/dto/invite-new-user.dto';
import * as uuid from 'uuid';
import * as csv from 'fast-csv';
import { EMAIL_EVENTS } from '@modules/email/constants';
import { LicenseUserService } from '@modules/licensing/services/user.service';
import { LicenseOrganizationService } from '@modules/licensing/services/organization.service';
import { OrganizationUsersUtilService } from './util.service';
import { UserRepository } from '@modules/users/repositories/repository';
import { MAX_ROW_COUNT } from './constants';
import { isPlural } from '@helpers/utils.helper';
import { Response } from 'express';
import { UserCsvRow } from './interfaces';
import { IOrganizationUsersService } from './interfaces/IService';
import { UpdateOrgUserDto } from './dto';
import { RequestContext } from '@modules/request-context/service';
import { AUDIT_LOGS_REQUEST_CONTEXT_KEY } from '@modules/app/constants';
import { Organization } from '@entities/organization.entity';
import { decamelizeKeys } from 'humps';
import { UsersService } from '@modules/users/service';
import { UpdateUserV2Dto, UserV2ResponseDto, toUserV2Response } from '@modules/users/dto/v2';

// The dashboard answers 406 for a refused archive (archiving yourself); the v2 contract answers 409.
const asV2Conflict = async <T>(work: () => Promise<T>): Promise<T> => {
  try {
    return await work();
  } catch (error) {
    if (error instanceof NotAcceptableException) throw new ConflictException(error.message);
    throw error;
  }
};

@Injectable()
export class OrganizationUsersService implements IOrganizationUsersService {
  constructor(
    protected organizationUsersRepository: OrganizationUsersRepository,
    protected userRepository: UserRepository,
    protected licenseUserService: LicenseUserService,
    protected licenseOrganizationService: LicenseOrganizationService,
    protected groupPermissionsUtilService: GroupPermissionsUtilService,
    protected eventEmitter: EventEmitter2,
    protected organizationUsersUtilService: OrganizationUsersUtilService,
    protected usersService: UsersService
  ) {}

  async updateOrgUser(organizationUserId: string, user: User, updateOrgUserDto: UpdateOrgUserDto) {
    const { firstName, lastName, addGroups, role, userMetadata } = updateOrgUserDto;
    const organizationUser = await this.organizationUsersRepository.findOne({
      where: { id: organizationUserId, organizationId: user.organizationId },
      relations: ['user'],
    });
    return dbTransactionWrap(async (manager: EntityManager) => {
      // Step 1 - Update user details - Only super admin can
      if (isSuperAdmin(user)) {
        await this.organizationUsersUtilService.updateUserDetails(
          organizationUser.userId,
          { firstName, lastName },
          manager
        );
      }

      // Step 2 - Roles and groups update
      await this.organizationUsersUtilService.handleGroupsAndRoleChanges(
        {
          id: organizationUser.userId,
        },
        user.organizationId,
        {
          addGroups,
          role,
          adminId: user.id,
        },
        manager
      );

      // Step 3 - Update user metadata
      await this.organizationUsersUtilService.updateUserMetadata(
        manager,
        organizationUser.userId,
        organizationUser.organizationId,
        userMetadata
      );

      // Step 4 - validate license
      await this.licenseUserService.validateUser(manager, organizationUser.organizationId);

      const updatedUser: Record<string, unknown> = {
        id: organizationUser.userId,
        email: organizationUser.user.email,
      };
      if (firstName !== undefined) updatedUser.first_name = firstName;
      if (lastName !== undefined) updatedUser.last_name = lastName;
      if (role !== undefined) updatedUser.role = role;
      if (addGroups !== undefined) updatedUser.groups = addGroups;
      if (userMetadata !== undefined) updatedUser.metadata = userMetadata;

      const auditLogEntry = {
        userId: user.id,
        organizationId: organizationUser.organizationId,
        resourceId: organizationUser.userId,
        resourceName: organizationUser.user.email,
        resourceData: {
          updated_user: updatedUser,
        },
      };
      RequestContext.setLocals(AUDIT_LOGS_REQUEST_CONTEXT_KEY, auditLogEntry);

      return;
    });
  }

  // Also reused by ee/organization-users/service.ts's archive() override.
  protected buildMembershipAuditLogEntry(
    user: User,
    organizationUser: OrganizationUser,
    organization: Organization,
    action: 'archived' | 'unarchived'
  ) {
    return {
      userId: user.id,
      organizationId: organizationUser.organizationId,
      resourceId: user.id,
      resourceName: organizationUser.user.email,
      resourceData: {
        [`${action}_user`]: {
          id: organizationUser.userId,
          email: organizationUser.user.email,
          first_name: organizationUser.user.firstName,
          last_name: organizationUser.user.lastName,
        },
        [`${action}_user_workspace`]: {
          workspace_name: organization.name,
          workspace_id: organization.id,
        },
      },
    };
  }

  async archive(id: string, organizationId: string, user?: User): Promise<void> {
    await dbTransactionWrap(async (manager: EntityManager) => {
      const organizationUser = await manager.findOneOrFail(OrganizationUser, {
        where: { id, organizationId },
        relations: ['user'],
      });

      await this.organizationUsersUtilService.throwErrorIfUserIsLastActiveAdmin(organizationUser?.user, organizationId);
      await updateSecurityEntity(manager, OrganizationUser, id, {
        status: WORKSPACE_USER_STATUS.ARCHIVED,
        invitationToken: null,
      });
      const organization = await manager.findOne(Organization, {
        where: { id: organizationUser.organizationId },
      });

      RequestContext.setLocals(
        AUDIT_LOGS_REQUEST_CONTEXT_KEY,
        this.buildMembershipAuditLogEntry(user, organizationUser, organization, 'archived')
      );
    });
  }

  // `user` is the actor: it can't archive itself and is recorded in the legacy audit log.
  async archiveFromAll(userId: string, user?: User, manager?: EntityManager): Promise<void> {
    if (user?.id === userId) {
      throw new NotAcceptableException('Self archive not allowed');
    }
    await dbTransactionWrap(async (manager: EntityManager) => {
      const archivedUserWorkspaces = await manager.find(OrganizationUser, {
        where: { userId },
        relations: ['user'],
      });
      await updateSecurityEntity(
        manager,
        OrganizationUser,
        { userId },
        { status: WORKSPACE_USER_STATUS.ARCHIVED, invitationToken: null }
      );
      await this.organizationUsersUtilService.updateUserStatus(userId, USER_STATUS.ARCHIVED, manager);
      const organizationIds = archivedUserWorkspaces.map((user) => user.organizationId);
      await this.onArchiveFromAll(userId, organizationIds, manager);
      if (!user) return;
      const auditLogEntry = {
        userId: user.id,
        organizationIds: organizationIds,
        resourceId: user.id,
        resourceName: archivedUserWorkspaces[0].user.email,
        resourceData: {
          archived_user: {
            id: archivedUserWorkspaces[0].userId,
            email: archivedUserWorkspaces[0].user.email,
            first_name: archivedUserWorkspaces[0].user.firstName,
            last_name: archivedUserWorkspaces[0].user.lastName,
          },
        },
      };
      RequestContext.setLocals(AUDIT_LOGS_REQUEST_CONTEXT_KEY, auditLogEntry);
    }, manager);
  }

  protected async onArchiveFromAll(userId: string, organizationIds: string[], manager: EntityManager): Promise<void> {}

  // Restores the user only; their workspace memberships stay archived.
  async unarchiveUser(userId: string, user?: User, manager?: EntityManager): Promise<void> {
    await dbTransactionWrap(async (manager: EntityManager) => {
      const targetUser = await manager.findOneOrFail(User, {
        where: { id: userId },
        select: ['id', 'status', 'invitationToken', 'source'],
      });
      const unarchivedUserWorkspaces = await manager.find(OrganizationUser, {
        where: { userId },
        relations: ['user'],
      });
      const { status, invitationToken } = targetUser;
      /* Special case. what if the user is archived when the status is invited. we were changing status to active before */
      const updatedStatus =
        !!invitationToken && status === USER_STATUS.ARCHIVED ? USER_STATUS.INVITED : USER_STATUS.ACTIVE;
      await this.organizationUsersUtilService.updateUserStatus(userId, updatedStatus, manager);
      await this.licenseUserService.validateUser(manager, unarchivedUserWorkspaces[0].organizationId);
      await this.licenseOrganizationService.validateOrganization(
        manager,
        user?.organizationId ?? unarchivedUserWorkspaces[0].organizationId
      );
      if (!user) return;
      const organizationIds = unarchivedUserWorkspaces.map((user) => user.organizationId);
      const auditLogEntry = {
        userId: user.id,
        organizationIds: organizationIds,
        resourceId: user.id,
        resourceName: unarchivedUserWorkspaces[0].user.email,
        resourceData: {
          unarchived_user: {
            id: unarchivedUserWorkspaces[0].userId,
            email: unarchivedUserWorkspaces[0].user.email,
            first_name: unarchivedUserWorkspaces[0].user.firstName,
            last_name: unarchivedUserWorkspaces[0].user.lastName,
          },
        },
      };
      RequestContext.setLocals(AUDIT_LOGS_REQUEST_CONTEXT_KEY, auditLogEntry);
    }, manager);
  }

  async updateUserV2(target: User, dto: UpdateUserV2Dto, actor?: User): Promise<UserV2ResponseDto> {
    return dbTransactionWrap(async (manager: EntityManager) => {
      if (dto.name !== undefined && dto.name !== [target.firstName, target.lastName].filter(Boolean).join(' ')) {
        const [firstName, ...rest] = dto.name.split(/\s+/);
        await this.organizationUsersUtilService.updateUserDetails(
          target.id,
          { firstName, lastName: rest.join(' ') },
          manager
        );
      }
      if (dto.password !== undefined) {
        await this.usersService.updatePassword(target.id, actor, dto.password, manager);
      }
      if (dto.status === USER_STATUS.ARCHIVED && target.status !== USER_STATUS.ARCHIVED) {
        await asV2Conflict(() => this.archiveFromAll(target.id, actor, manager));
      }
      if (dto.status === USER_STATUS.ACTIVE && target.status === USER_STATUS.ARCHIVED) {
        await this.unarchiveUser(target.id, actor, manager);
      }
      return toUserV2Response(await manager.findOneOrFail(User, { where: { id: target.id } }));
    });
  }

  async archiveUserV2(target: User, actor?: User): Promise<void> {
    if (target.status === USER_STATUS.ARCHIVED) {
      throw new ConflictException('User is already archived');
    }
    await dbTransactionWrap((manager: EntityManager) =>
      asV2Conflict(() => this.archiveFromAll(target.id, actor, manager))
    );
  }

  async unarchiveUserV2(target: User, actor?: User): Promise<void> {
    if (target.status !== USER_STATUS.ARCHIVED) {
      throw new ConflictException('User is not archived');
    }
    await dbTransactionWrap((manager: EntityManager) => this.unarchiveUser(target.id, actor, manager));
  }

  async unarchive(user: User, id: string, organizationId: string): Promise<void> {
    const organizationUser = await this.organizationUsersRepository.findOne({
      where: { id, organizationId },
      relations: ['user', 'organization'],
    });

    if (!(organizationUser && organizationUser.organization && organizationUser.user)) {
      throw new BadRequestException('User not exist');
    }
    if (organizationUser.status !== WORKSPACE_USER_STATUS.ARCHIVED) {
      throw new BadRequestException('User status must be archived to unarchive');
    }

    const invitationToken = uuid.v4();
    const linkExpiryMinutes = parseInt(process.env.LINK_EXPIRY_MINUTES || '0', 10);
    const invitationTokenExpiry =
      !isNaN(linkExpiryMinutes) && linkExpiryMinutes > 0 ? new Date(Date.now() + linkExpiryMinutes * 60 * 1000) : null;

    await dbTransactionWrap(async (manager: EntityManager) => {
      await updateSecurityEntity(manager, OrganizationUser, id, {
        status: WORKSPACE_USER_STATUS.INVITED,
        source: WORKSPACE_USER_SOURCE.INVITE,
        invitationToken,
        invitationTokenExpiry,
      });

      await this.licenseUserService.validateUser(manager, organizationUser.organizationId);
      await this.licenseOrganizationService.validateOrganization(manager, organizationUser.organizationId);
      const organization = await manager.findOne(Organization, {
        where: { id: organizationUser.organizationId },
      });

      RequestContext.setLocals(
        AUDIT_LOGS_REQUEST_CONTEXT_KEY,
        this.buildMembershipAuditLogEntry(user, organizationUser, organization, 'unarchived')
      );
    });

    if (organizationUser.user.invitationToken) {
      /* User is not activated in instance level. Send setup/welcome email */
      this.eventEmitter.emit('emailEvent', {
        type: EMAIL_EVENTS.SEND_WELCOME_EMAIL,
        payload: {
          to: organizationUser.user.email,
          name: organizationUser.user.firstName,
          invitationtoken: organizationUser.user.invitationToken,
          organizationInvitationToken: invitationToken,
          organizationId: organizationUser.organizationId,
          organizationName: organizationUser.organization.name,
          sender: user.firstName,
          invitationTokenExpiry: invitationTokenExpiry,
        },
      });

      return;
    }

    this.eventEmitter.emit('emailEvent', {
      type: EMAIL_EVENTS.SEND_ORGANIZATION_USER_WELCOME_EMAIL,
      payload: {
        to: organizationUser.user.email,
        name: organizationUser.user.firstName,
        sender: user.firstName,
        invitationtoken: invitationToken,
        organizationName: organizationUser.organization.name,
        organizationId: organizationUser.organizationId,
        invitationTokenExpiry: invitationTokenExpiry,
      },
    });

    return;
  }

  async inviteNewUser(currentUser: User, inviteNewUserDto: InviteNewUserDto) {
    return await dbTransactionWrap(async (manager: EntityManager) => {
      return await this.organizationUsersUtilService.inviteNewUser(currentUser, inviteNewUserDto, manager);
    });
  }

  async bulkUploadUsers(currentUser: User, fileStream, res: Response) {
    const users = [];
    const existingUsers = [];
    const archivedUsers = [];
    const invalidRows = [];
    const invalidFields = new Set();
    let invalidGroups = [];
    const emailPattern = /^[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,4}$/i;
    const invalidRoles = [];
    const allowedColumns = ['first name', 'last name', 'email', 'user role', 'group'];
    const groupPermissions = (
      await this.groupPermissionsUtilService.getAllGroupByOrganization(currentUser.organizationId)
    ).groupPermissions?.filter((gp) => !gp.disabled);
    const existingGroups = groupPermissions.map((groupPermission) => groupPermission.name);

    const csvData = fileStream.toString();
    const firstLine = csvData.split('\n')[0];
    const actualColumns = firstLine.split(',').map((col) => col.trim().toLowerCase());
    const extraColumns = actualColumns.filter((col) => !allowedColumns.includes(col));
    if (extraColumns.length > 0) {
      throw new BadRequestException(`${extraColumns.join(', ')} ${extraColumns.length > 1 ? 'are' : 'is'} not allowed`);
    }
    // Wrapped in a Promise so this method's returned promise only resolves once the
    // 'end'/'error' handler actually finishes — otherwise the controller's `await`
    // (and therefore RequestContext.setLocals(...) inside inviteUserswrapper, which the
    // audit-log interceptor depends on) resolves before the CSV stream is even parsed.
    await new Promise<void>((resolve) => {
      csv
        .parseString(fileStream.toString(), {
          headers: ['first_name', 'last_name', 'email', 'user_role', 'groups'],
          renameHeaders: true,
          ignoreEmpty: true,
        })
        .transform((row: UserCsvRow, next) => {
          const groupNames = this.organizationUsersUtilService.createGroupsList(row?.groups);
          invalidGroups = [...invalidGroups, ...groupNames.filter((group) => !existingGroups.includes(group))];
          const groups = groupPermissions.filter((group) => groupNames.includes(group.name)).map((group) => group.id);
          return next(null, {
            ...row,
            groups: groups,
            user_role: this.organizationUsersUtilService.convertUserRolesCasing(row?.user_role),
            email: row?.email?.toLowerCase(),
          });
        })
        .validate(async (data: UserCsvRow, next) => {
          await dbTransactionWrap(async (manager: EntityManager) => {
            //Check for existing users
            let isInvalidRole = false;

            const user = await this.userRepository.findByEmail(data?.email, undefined, undefined, manager);

            if (user?.status === USER_STATUS.ARCHIVED) {
              archivedUsers.push(data?.email);
            } else if (user?.organizationUsers?.some((ou) => ou.organizationId === currentUser.organizationId)) {
              existingUsers.push(data?.email);
            } else {
              const user = {
                firstName: data?.first_name,
                lastName: data?.last_name,
                email: data?.email,
                role: data?.user_role,
                groups: data?.groups,
              };
              users.push(user);
            }

            //Check for invalid groups

            if (!Object.values(USER_ROLE).includes(data?.user_role as USER_ROLE)) {
              invalidRoles.push(data?.user_role);
              isInvalidRole = true;
            }

            data.first_name = data.first_name?.trim();
            data.last_name = data.last_name?.trim();

            const isValidName = data.first_name !== '' || data.last_name !== '';
            return next(null, isValidName && emailPattern.test(data.email) && !isInvalidRole);
          });
        })
        .on('data', function () {})
        .on('data-invalid', (row, rowNumber) => {
          const invalidField = Object.keys(row).filter((key) => {
            if (Array.isArray(row[key])) {
              return row[key].length === 0;
            }
            return !row[key] || row[key] === '';
          });
          invalidRows.push(rowNumber);
          invalidFields.add(invalidField);
        })
        .on('end', async (rowCount: number) => {
          try {
            if (rowCount > MAX_ROW_COUNT) {
              throw new BadRequestException('Row count cannot be greater than 500');
            }

            if (invalidRows.length) {
              const invalidFieldsArray = invalidFields.entries().next().value[1];
              const errorMsg = `Missing ${[invalidFieldsArray.join(',')]} information in ${
                invalidRows.length
              } row(s);. No users were uploaded, please update and try again.`;
              throw new BadRequestException(errorMsg);
            }

            if (invalidGroups.length) {
              throw new BadRequestException(
                `${invalidGroups.length} group${isPlural(invalidGroups)} doesn't exist. No users were uploaded`
              );
            }

            if (invalidRoles.length > 0) {
              throw new BadRequestException('Invalid role present for the users');
            }

            if (archivedUsers.length) {
              throw new BadRequestException(
                `User${isPlural(archivedUsers)} with email ${archivedUsers.join(
                  ', '
                )} is archived. No users were uploaded`
              );
            }

            if (existingUsers.length) {
              throw new BadRequestException(
                `${existingUsers.length} users with same email already exist. No users were uploaded `
              );
            }

            if (users.length === 0) {
              throw new BadRequestException('No users were uploaded');
            }

            if (users.length > 250) {
              throw new BadRequestException(`You can only invite 250 users at a time`);
            }

            await this.organizationUsersUtilService.inviteUserswrapper(users, currentUser);
            res.status(201).send({ message: `${rowCount} user${isPlural(users)} are being added` });
          } catch (error) {
            const { status, response } = error;
            if (status === 451) {
              res.status(status).send({ message: response, statusCode: status });
              return;
            }
            res.status(status).send(JSON.stringify(response));
          } finally {
            resolve();
          }
        })
        .on('error', (error) => {
          resolve();
          throw error.message;
        });
    });
  }

  async fetchUsersByValue(organizationId: string, searchInput: string) {
    return await this.organizationUsersRepository.fetchUsersByValue(organizationId, searchInput);
  }

  async getUsers(user, query) {
    const { page, searchText, status } = query;
    const filterOptions = {
      ...(searchText && { searchText }),
      ...(status && { status }),
    };

    const { organizationUsers: users, total: usersCount } = await this.organizationUsersUtilService.fetchUsers(
      user,
      filterOptions,
      page
    );

    const meta = {
      total_pages: Math.ceil(usersCount / 10),
      total_count: usersCount,
      current_page: parseInt(page || 1),
    };

    return this.decamelizeUsersResponse(meta, users);
  }

  async decamelizeUsersResponse(
    meta: {
      total_pages: number;
      total_count: number;
      current_page: number;
    },
    users: any[]
  ): Promise<{
    meta: {
      total_pages: number;
      total_count: number;
      current_page: number;
    };
    users: any[];
  }> {
    const decamelizedUsers = users.map((user) => {
      const { userMetadata, ...restUser } = user;
      return {
        ...decamelizeKeys(restUser),
        user_metadata: userMetadata, // keep nested metadata untouched
      };
    });

    return {
      meta,
      users: decamelizedUsers,
    };
  }
}
