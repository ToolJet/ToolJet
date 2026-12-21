import {
  BadRequestException,
  ConflictException,
  HttpException,
  Injectable,
  Logger,
  NotFoundException,
  UnprocessableEntityException,
} from '@nestjs/common';
import { GroupPermissions } from 'src/entities/group_permissions.entity';
import { dbTransactionWrap } from '@helpers/database.helper';
import { EntityManager } from 'typeorm';
import { GroupUsers } from 'src/entities/group_users.entity';
import * as _ from 'lodash';
import { GroupPermissionsRepository, GroupQueryV2 } from './repository';
import { GroupPermissionsUtilService } from './util.service';
import { GetUsersResponse } from './types';
import { RolesUtilService } from '@modules/roles/util.service';
import { LicenseUserService } from '@modules/licensing/services/user.service';
import { GroupPermissionsDuplicateService } from './services/duplicate.service';
import { AddGroupUserDto, DuplicateGroupDtoBase, UpdateGroupPermissionDto } from './dto';
import { CreateGranularPermissionDto, UpdateGranularPermissionDto } from './dto/granular-permissions';
import {
  AddGroupUserV2Dto,
  BulkAddGroupUsersV2ResponseDto,
  CreateGroupV2Dto,
  GranularPermissionV2Dto,
  GranularPermissionV2ResponseDto,
  GroupUserV2ResponseDto,
  GroupV2ResponseDto,
  ListGroupUsersV2QueryDto,
  ListGroupUsersV2ResponseDto,
  ListGroupsV2QueryDto,
  ListGroupsV2ResponseDto,
  UpdateGroupV2Dto,
  toGranularPermissionV2,
  toGroupColumnsV2,
  toGroupUserV2Response,
  toGroupV2Response,
} from './dto/v2';
import {
  planGranularUpsertsV2,
  toCreateResourcePermissionObjectV2,
  toDashboardActionsV2,
  toGranularFlagsV2,
  toResourceItemsV2,
} from './helpers/v2-granular';
import { DEFAULT_GRANULAR_PERMISSIONS_NAME } from './constants/granular_permissions';
import { ERROR_HANDLER } from './constants/error';
import { GranularPermissionsService } from './services/granular-permissions.service';
import { plainToInstance } from 'class-transformer';
import { validate } from 'class-validator';
import { Organization } from '@entities/organization.entity';
import { actingUser } from '@modules/external-apis/helpers/acting-user';
import { httpErrorMessage } from '@modules/external-apis/helpers/http-error-message';
import { OrganizationUsersRepository } from '@modules/organization-users/repository';
import { UserRepository } from '@modules/users/repositories/repository';
import { USER_STATUS, WORKSPACE_USER_STATUS } from '@modules/users/constants/lifecycle';
import { GROUP_PERMISSIONS_TYPE, MAX_GROUP_USERS_BULK_ENTRIES, ResourceType, USER_ROLE } from './constants';
import { isSuperAdmin } from '@helpers/utils.helper';
import { RolesRepository } from '@modules/roles/repository';
import { IGroupPermissionsService } from './interfaces/IService';
import { GroupPermissionLicenseUtilService } from './util-services/license.util.service';
import { RequestContext } from '@modules/request-context/service';
import { AUDIT_LOGS_REQUEST_CONTEXT_KEY } from '@modules/app/constants';
import { User } from '@entities/user.entity';
import { skipAppEditingVersionHydration } from '@modules/apps/subscribers/apps.subscriber';

const logger = new Logger('WorkspaceGroupsV2');

const LICENCE_REQUIRED_MESSAGE =
  "Oops! Your current plan doesn't have access to this feature. Please upgrade your plan now to use this.";
const NOT_IN_WORKSPACE = { message: 'User is not a member of this workspace.', code: 'NOT_IN_WORKSPACE' };
const ALREADY_MEMBER = { message: 'User is already a member of this group.', code: 'ALREADY_MEMBER' };
const BULK_ERROR_CODES: Record<number, string> = {
  400: 'BAD_REQUEST',
  403: 'FORBIDDEN',
  404: 'NOT_FOUND',
  409: 'CONFLICT',
  422: 'UNPROCESSABLE_ENTITY',
  451: 'LICENSE_LIMIT_REACHED',
};

// The dashboard asks an admin to confirm a role change (405 on update, 400 on a new permission, 409 on add);
// v2 never changes a role implicitly, so each one is a 409 naming the End Users in the way.
const asV2GroupError = async <T>(work: () => Promise<T>): Promise<T> => {
  try {
    return await work();
  } catch (error) {
    const detail = error instanceof HttpException ? (error.getResponse() as { message?: unknown })?.message : null;
    const roleChange = detail as { error?: string; data?: string[]; type?: string } | null;
    if (typeof roleChange?.type === 'string' && roleChange.type.startsWith('USER_ROLE_CHANGE')) {
      throw new ConflictException(`${roleChange.error ?? ''}${(roleChange.data ?? []).join(', ')}`.trim());
    }
    throw error;
  }
};

const isLicenceLimit = (error: unknown): boolean => error instanceof HttpException && error.getStatus() === 451;

const bulkEntryError = (error: unknown): { code: string; message: string } => {
  if (error instanceof HttpException) {
    const code = (error.getResponse() as { code?: unknown })?.code;
    const mapped = typeof code === 'string' ? code : BULK_ERROR_CODES[error.getStatus()];
    if (mapped) return { code: mapped, message: httpErrorMessage(error) };
  }
  logger.error(`Bulk group member entry failed: ${(error as Error)?.message}`, (error as Error)?.stack);
  return { code: 'ERROR', message: 'Failed to add user' };
};

@Injectable()
export class GroupPermissionsService implements IGroupPermissionsService {
  constructor(
    protected readonly groupPermissionsUtilService: GroupPermissionsUtilService,
    protected readonly licenseUserService: LicenseUserService,
    protected readonly groupPermissionsRepository: GroupPermissionsRepository,
    protected readonly roleUtilService: RolesUtilService,
    protected readonly groupPermissionsDuplicateService: GroupPermissionsDuplicateService,
    protected readonly roleRepository: RolesRepository,
    protected readonly licenseUtilService: GroupPermissionLicenseUtilService,
    protected readonly granularPermissionsService: GranularPermissionsService,
    protected readonly userRepository: UserRepository,
    protected readonly organizationUsersRepository: OrganizationUsersRepository
  ) {}

  async create(user: User, name: string, manager?: EntityManager): Promise<GroupPermissions> {
    const groupPermissionResponse = await this.groupPermissionsUtilService.create(user, name, manager);
    //GROUP_PERMISSION_CREATE audit
    const auditLogsData = {
      userId: user.id,
      organizationId: user.organizationId,
      resourceId: groupPermissionResponse.id,
      resourceName: name,
      resourceData: {
        group_details: {
          name: name,
        },
      },
    };
    RequestContext.setLocals(AUDIT_LOGS_REQUEST_CONTEXT_KEY, auditLogsData);
    return groupPermissionResponse;
  }

  getGroup(organizationId: string, id: string): Promise<{ group: GroupPermissions; isBuilderLevel: boolean }> {
    return this.groupPermissionsUtilService.getGroupWithBuilderLevel(id, organizationId);
  }

  getAllGroup(organizationId: string, _user?: User): Promise<GetUsersResponse> {
    return this.groupPermissionsUtilService.getAllGroupByOrganization(organizationId);
  }

  async updateGroup(
    id: string,
    user: User,
    updateGroupPermissionDto: UpdateGroupPermissionDto,
    manager?: EntityManager
  ) {
    return await dbTransactionWrap(async (manager: EntityManager) => {
      return await this.groupPermissionsUtilService.updateGroup(id, user, updateGroupPermissionDto, manager);
    }, manager);
  }

  async deleteGroup(id: string, user: User, manager?: EntityManager): Promise<void> {
    return await this.groupPermissionsUtilService.deleteGroup(id, user, manager);
  }

  async duplicateGroup(
    groupId: string,
    user: User,
    duplicateGroupDto: DuplicateGroupDtoBase
  ): Promise<GroupPermissions> {
    const { addApps, addPermission, addUsers } = duplicateGroupDto;
    const organizationId = user.organizationId;
    return await dbTransactionWrap(async (manager: EntityManager) => {
      const group = await this.groupPermissionsRepository.getGroup({ id: groupId, organizationId }, manager);
      const groupCopy = JSON.parse(JSON.stringify(group));
      // Create new Group
      const newGroup = await this.groupPermissionsDuplicateService.duplicateGroup(group, addPermission, manager);

      if (addUsers) {
        // Add Users
        const groupUsers = await this.groupPermissionsRepository.getUsersInGroup(
          groupId,
          organizationId,
          null,
          manager
        );

        manager.insert(
          GroupUsers,
          groupUsers.map((user) => ({ userId: user.user.id, groupId: newGroup.id }))
        );
      }
      if (addApps) {
        const allGranularPermissions = await this.groupPermissionsRepository.getAllGranularPermissions(
          { groupId },
          organizationId,
          manager
        );

        if (addApps) {
          const appsGranularPermission = allGranularPermissions.filter((perm) => perm.type == ResourceType.APP);
          await Promise.all(
            appsGranularPermission.map(async (permissions) => {
              //Deep cloning here cause the object will be updated in the function
              const permissionsToDuplicate = _.cloneDeep(permissions);
              const granularPermission = await this.groupPermissionsDuplicateService.duplicateGranularPermissions(
                permissionsToDuplicate,
                newGroup.id,
                manager
              );
              await this.groupPermissionsDuplicateService.duplicateResourcePermissions(
                permissions,
                granularPermission.id,
                manager
              );
            })
          );
        }
        // CE - EE changes - removed data source
      }

      await this.licenseUserService.validateUser(manager, organizationId);

      //GROUP_PERMISSION_DUPLICATE audit
      const auditLogsData = {
        userId: user.id,
        organizationId: organizationId,
        resourceId: groupCopy.id,
        resourceName: groupCopy.name,
      };
      RequestContext.setLocals(AUDIT_LOGS_REQUEST_CONTEXT_KEY, auditLogsData);
      return newGroup;
    });
  }

  async addGroupUsers(addGroupUserDto: AddGroupUserDto, user: User, manager?: EntityManager) {
    const { userIds } = addGroupUserDto;
    const organizationId = user.organizationId;

    if (!userIds && userIds.length === 0) {
      return;
    }

    await dbTransactionWrap(async (manager: EntityManager) => {
      // Only workspace admins may promote end-users (via allowRoleChange) to satisfy a builder-level group
      const canChangeRole = isSuperAdmin(user) || user.roleGroup === USER_ROLE.ADMIN;
      await this.groupPermissionsUtilService.addUsersToGroup(addGroupUserDto, organizationId, manager, canChangeRole);
      await this.licenseUserService.validateUser(manager, organizationId);
      const group = await this.groupPermissionsRepository.getGroup(
        { id: addGroupUserDto.groupId, organizationId: organizationId },
        manager
      );
      //USER_ADD_TO_GROUP audit
      const auditLogsData = {
        userId: user.id,
        organizationId: organizationId,
        resourceId: group.id,
        resourceName: group.name,
      };
      RequestContext.setLocals(AUDIT_LOGS_REQUEST_CONTEXT_KEY, auditLogsData);
    }, manager);
  }

  async getAllGroupUsers(group: GroupPermissions, organizationId: string, searchInput?: string): Promise<GroupUsers[]> {
    // Muzzle AppsSubscriber in case the user/permission joins fan out to App rows.
    return skipAppEditingVersionHydration.run(true, () =>
      this.groupPermissionsRepository.getUsersInGroup(group.id, organizationId, searchInput)
    );
  }

  async deleteGroupUser(id: string, user: User, manager?: EntityManager): Promise<void> {
    return await this.groupPermissionsUtilService.deleteGroupUser(id, user, manager);
  }

  async getAddableUser(groupId: string, organizationId: string, searchInput?: string) {
    return skipAppEditingVersionHydration.run(true, () =>
      this.groupPermissionsRepository.addableUsersToGroup(groupId, organizationId, searchInput)
    );
  }

  // External API v2 (`/api/v2/ext/workspaces/:w/groups`). Writes go through the dashboard functions above.

  async findGroupV2(identifier: string, organizationId: string): Promise<GroupPermissions> {
    const group = await this.groupPermissionsRepository.findByIdentifierV2(identifier, organizationId);
    if (!group) throw new NotFoundException('Group not found');
    return group;
  }

  /** The group membership a route names by user id or email. */
  async findGroupMemberV2(group: GroupPermissions, identifier: string): Promise<{ user: User; groupUser: GroupUsers }> {
    const user = await this.userRepository.findByIdentifier(identifier).catch((): null => null);
    const groupUser = user && (await this.groupPermissionsRepository.findGroupUserV2(group.id, user.id));
    if (!groupUser) throw new NotFoundException('User is not a member of this group.');
    return { user, groupUser };
  }

  async getGroupV2(group: GroupPermissions, manager?: EntityManager): Promise<GroupV2ResponseDto> {
    const granular = await this.groupPermissionsRepository.getAllGranularPermissions(
      { groupId: group.id },
      group.organizationId,
      manager
    );
    return toGroupV2Response(group, granular);
  }

  async listGroupsV2(
    workspace: Organization,
    query: ListGroupsV2QueryDto,
    visible?: GroupQueryV2['visible']
  ): Promise<ListGroupsV2ResponseDto> {
    const page = query.page ?? 1;
    const perPage = query.per_page ?? 20;
    const { groups, totalCount } = await this.groupPermissionsRepository.queryGroupsV2({
      organizationId: workspace.id,
      search: query.search,
      page,
      perPage,
      visible,
    });
    const data = await Promise.all(groups.map((group) => this.getGroupV2(group)));
    return plainToInstance(ListGroupsV2ResponseDto, {
      data,
      pagination: { page, per_page: perPage, total_count: totalCount },
    });
  }

  async createGroupV2(workspace: Organization, dto: CreateGroupV2Dto, requestUser?: User): Promise<GroupV2ResponseDto> {
    await this.assertCustomGroupsLicensedV2(workspace.id);
    return dbTransactionWrap(async (manager: EntityManager) => {
      const actor = await actingUser(requestUser, workspace.id, this.groupPermissionsRepository, manager);
      await this.assertGroupNameFreeV2(dto.name, workspace.id, manager);
      const group = await this.create(actor, dto.name, manager);
      const columns = toGroupColumnsV2(dto.permissions);
      if (Object.values(columns).some(Boolean)) {
        await asV2GroupError(() => this.updateGroup(group.id, actor, columns as UpdateGroupPermissionDto, manager));
      }
      await this.applyGranularPermissionsV2(group, actor, dto.granularPermissions ?? [], manager);
      return this.getGroupV2(await this.reloadGroupV2(group, manager), manager);
    });
  }

  async updateGroupV2(
    workspace: Organization,
    group: GroupPermissions,
    dto: UpdateGroupV2Dto,
    requestUser?: User
  ): Promise<GroupV2ResponseDto> {
    const granular = dto.granularPermissions ?? [];
    if (granular.length) await this.assertCustomGroupsLicensedV2(workspace.id);
    return dbTransactionWrap(async (manager: EntityManager) => {
      const actor = await actingUser(requestUser, workspace.id, this.groupPermissionsRepository, manager);
      // Only what changes reaches the dashboard: a flag sent with its current value must not trip the End User check.
      const changes: Partial<UpdateGroupPermissionDto> = Object.fromEntries(
        Object.entries(toGroupColumnsV2(dto.permissions)).filter(([column, value]) => group[column] !== value)
      );
      if (dto.name !== undefined && dto.name !== group.name) {
        await this.assertGroupNameFreeV2(dto.name, workspace.id, manager);
        changes.name = dto.name;
      }
      if (Object.keys(changes).length) {
        await asV2GroupError(() => this.updateGroup(group.id, actor, changes as UpdateGroupPermissionDto, manager));
      }
      await this.applyGranularPermissionsV2(group, actor, granular, manager);
      return this.getGroupV2(await this.reloadGroupV2(group, manager), manager);
    });
  }

  async deleteGroupV2(workspace: Organization, group: GroupPermissions, requestUser?: User): Promise<void> {
    await this.assertCustomGroupsLicensedV2(workspace.id);
    await dbTransactionWrap(async (manager: EntityManager) => {
      const actor = await actingUser(requestUser, workspace.id, this.groupPermissionsRepository, manager);
      await this.deleteGroup(group.id, actor, manager);
    });
  }

  async listGroupUsersV2(
    group: GroupPermissions,
    query: ListGroupUsersV2QueryDto
  ): Promise<ListGroupUsersV2ResponseDto> {
    const page = query.page ?? 1;
    const perPage = query.per_page ?? 20;
    const { members, totalCount } = await this.groupPermissionsRepository.queryGroupUsersV2(
      group.id,
      group.organizationId,
      { search: query.search, page, perPage }
    );
    return plainToInstance(ListGroupUsersV2ResponseDto, {
      data: members.map(({ groupUser, organizationUser }) =>
        toGroupUserV2Response(groupUser.user, organizationUser.status)
      ),
      pagination: { page, per_page: perPage, total_count: totalCount },
    });
  }

  async addGroupUserV2(
    workspace: Organization,
    group: GroupPermissions,
    dto: AddGroupUserV2Dto,
    requestUser?: User
  ): Promise<GroupUserV2ResponseDto> {
    this.assertMembershipEditableV2(group);
    return dbTransactionWrap(async (manager: EntityManager) => {
      const actor = await actingUser(requestUser, workspace.id, this.groupPermissionsRepository, manager);
      const { user, status } = await this.findActiveWorkspaceMemberV2(dto.user_identifier, workspace.id, manager);
      if (await this.groupPermissionsRepository.findGroupUserV2(group.id, user.id, manager)) {
        throw new ConflictException(ALREADY_MEMBER);
      }
      await asV2GroupError(() => this.addGroupUsers({ groupId: group.id, userIds: [user.id] }, actor, manager));
      return toGroupUserV2Response(user, status);
    });
  }

  // Not atomic: each entry commits on its own. A licence limit stops the batch; the rest are reported, not tried.
  async bulkAddGroupUsersV2(
    workspace: Organization,
    group: GroupPermissions,
    identifiers: string[],
    requestUser?: User
  ): Promise<BulkAddGroupUsersV2ResponseDto> {
    if (identifiers.length > MAX_GROUP_USERS_BULK_ENTRIES) {
      throw new BadRequestException(`A maximum of ${MAX_GROUP_USERS_BULK_ENTRIES} users can be added per request`);
    }
    this.assertMembershipEditableV2(group);
    const added: GroupUserV2ResponseDto[] = [];
    const errors: { index: number; user_identifier: string; code: string; message: string }[] = [];
    let licenceLimit: { code: string; message: string } | null = null;
    for (const [index, identifier] of identifiers.entries()) {
      if (licenceLimit) {
        errors.push({ index, user_identifier: identifier, ...licenceLimit });
        continue;
      }
      try {
        const dto = plainToInstance(AddGroupUserV2Dto, { user_identifier: identifier });
        if ((await validate(dto)).length) throw new BadRequestException('user_identifier must be a string');
        added.push(await this.addGroupUserV2(workspace, group, dto, requestUser));
      } catch (error) {
        const entryError = bulkEntryError(error);
        if (isLicenceLimit(error)) licenceLimit = entryError;
        errors.push({ index, user_identifier: identifier, ...entryError });
      }
    }
    return plainToInstance(BulkAddGroupUsersV2ResponseDto, { added, errors });
  }

  async removeGroupUserV2(
    workspace: Organization,
    group: GroupPermissions,
    groupUser: GroupUsers,
    requestUser?: User
  ): Promise<void> {
    this.assertMembershipEditableV2(group);
    await dbTransactionWrap(async (manager: EntityManager) => {
      const actor = await actingUser(requestUser, workspace.id, this.groupPermissionsRepository, manager);
      await this.deleteGroupUser(groupUser.id, actor, manager);
    });
  }

  private async applyGranularPermissionsV2(
    group: GroupPermissions,
    actor: User,
    incoming: GranularPermissionV2Dto[],
    manager: EntityManager
  ): Promise<void> {
    if (!incoming.length) return;
    if (incoming.some(({ applyToAll, resources }) => !applyToAll && !resources?.length)) {
      throw new BadRequestException('resources is required when applyToAll is false');
    }
    const stored = await this.groupPermissionsRepository.getAllGranularPermissions(
      { groupId: group.id },
      group.organizationId,
      manager
    );
    const existing = stored.map(toGranularPermissionV2).filter(Boolean);
    const existingById = new Map<string, GranularPermissionV2ResponseDto>(existing.map((entry) => [entry.id, entry]));
    const names = new Set(stored.map(({ name }) => name));

    for (const step of planGranularUpsertsV2(existing, incoming)) {
      if (step.kind === 'create') {
        const createDto: CreateGranularPermissionDto = {
          name: this.freeGranularNameV2(step.type, names),
          groupId: group.id,
          isAll: step.applyToAll,
          type: step.type,
          createResourcePermissionObject: toCreateResourcePermissionObjectV2(step.flags, step.resources),
        };
        await asV2GroupError(() => this.granularPermissionsService.create(actor, createDto, manager));
        continue;
      }
      const current = existingById.get(step.id);
      const flags = step.flags ?? toGranularFlagsV2(current.type, current.permissions);
      const updateDto = {
        actions: toDashboardActionsV2(flags),
        resourcesToAdd: toResourceItemsV2(step.type, step.resourcesToAdd),
      } as UpdateGranularPermissionDto<ResourceType.APP>;
      await asV2GroupError(() => this.granularPermissionsService.update(step.id, actor, updateDto, manager));
    }
  }

  // The dashboard's default name for the type, numbered when it's taken: granular names are unique per group.
  private freeGranularNameV2(type: ResourceType, names: Set<string>): string {
    const base = DEFAULT_GRANULAR_PERMISSIONS_NAME[type];
    let name = base;
    for (let n = 2; names.has(name); n++) name = `${base} ${n}`;
    names.add(name);
    return name;
  }

  private async assertCustomGroupsLicensedV2(organizationId: string): Promise<void> {
    if (!(await this.licenseUtilService.isFeatureEnabled(organizationId))) {
      throw new HttpException(LICENCE_REQUIRED_MESSAGE, 451);
    }
  }

  // Checked first: a duplicate would abort the surrounding transaction on the unique index.
  private async assertGroupNameFreeV2(name: string, organizationId: string, manager: EntityManager): Promise<void> {
    if (await this.groupPermissionsRepository.getGroup({ name, organizationId }, manager)) {
      throw new ConflictException('Group name should be unique in workspace');
    }
  }

  // Default group membership is a role; it changes through Workspace Users, not here.
  private assertMembershipEditableV2(group: GroupPermissions): void {
    if (group.type === GROUP_PERMISSIONS_TYPE.DEFAULT) {
      throw new UnprocessableEntityException(ERROR_HANDLER.ADD_GROUP_USER_DEFAULT_GROUP);
    }
  }

  private async findActiveWorkspaceMemberV2(
    identifier: string,
    organizationId: string,
    manager: EntityManager
  ): Promise<{ user: User; status: string }> {
    const user = await this.userRepository.findByIdentifier(identifier, manager).catch((): null => null);
    const membership =
      user && (await this.organizationUsersRepository.findWorkspaceMember(user.id, organizationId, manager));
    if (!membership || user.status === USER_STATUS.ARCHIVED || membership.status === WORKSPACE_USER_STATUS.ARCHIVED) {
      throw new NotFoundException(NOT_IN_WORKSPACE);
    }
    return { user, status: membership.status };
  }

  private async reloadGroupV2(group: GroupPermissions, manager: EntityManager): Promise<GroupPermissions> {
    return this.groupPermissionsRepository.getGroup({ id: group.id, organizationId: group.organizationId }, manager);
  }
}
