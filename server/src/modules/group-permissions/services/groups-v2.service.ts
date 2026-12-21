import {
  BadRequestException,
  ConflictException,
  HttpException,
  Injectable,
  Logger,
  NotFoundException,
  UnprocessableEntityException,
} from '@nestjs/common';
import { EntityManager } from 'typeorm';
import { plainToInstance } from 'class-transformer';
import { validate } from 'class-validator';
import { Organization } from '@entities/organization.entity';
import { GroupPermissions } from '@entities/group_permissions.entity';
import { GroupUsers } from '@entities/group_users.entity';
import { User } from '@entities/user.entity';
import { dbTransactionWrap } from '@helpers/database.helper';
import { actingUser } from '@modules/external-apis/helpers/acting-user';
import { httpErrorMessage } from '@modules/external-apis/helpers/http-error-message';
import { OrganizationUsersRepository } from '@modules/organization-users/repository';
import { UserRepository } from '@modules/users/repositories/repository';
import { USER_STATUS, WORKSPACE_USER_STATUS } from '@modules/users/constants/lifecycle';
import { GROUP_PERMISSIONS_TYPE, MAX_GROUP_USERS_BULK_ENTRIES, ResourceType } from '../constants';
import { DEFAULT_GRANULAR_PERMISSIONS_NAME } from '../constants/granular_permissions';
import { ERROR_HANDLER } from '../constants/error';
import { UpdateGroupPermissionDto } from '../dto';
import { CreateGranularPermissionDto, UpdateGranularPermissionDto } from '../dto/granular-permissions';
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
} from '../dto/v2';
import { GranularFlagsV2, planGranularUpsertsV2, toGranularFlagsV2 } from '../helpers/v2-granular';
import { GroupPermissionsRepository, GroupQueryV2 } from '../repository';
import { GroupPermissionsService } from '../service';
import { GranularPermissionsService } from './granular-permissions.service';
import { GroupPermissionLicenseUtilService } from '../util-services/license.util.service';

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

const environmentFlags = (environments: string[]) => ({
  canAccessDevelopment: environments.includes('development'),
  canAccessStaging: environments.includes('staging'),
  canAccessProduction: environments.includes('production'),
  canAccessReleased: environments.includes('release'),
});

/** The dashboard's `actions` for a permission combination. */
const toDashboardActions = (flags: GranularFlagsV2) => {
  switch (flags.type) {
    case ResourceType.APP:
      return {
        canEdit: flags.canEdit,
        canView: !flags.canEdit,
        hideFromDashboard: flags.hideFromDashboard,
        ...environmentFlags(flags.environments),
      };
    case ResourceType.WORKFLOWS:
      return { canEdit: flags.canBuild, canView: !flags.canBuild };
    case ResourceType.DATA_SOURCE:
      return { canConfigure: flags.canConfigure, canUse: !flags.canConfigure };
  }
};

const toResourceItems = (type: ResourceType, ids: string[]) =>
  type === ResourceType.DATA_SOURCE ? ids.map((dataSourceId) => ({ dataSourceId })) : ids.map((appId) => ({ appId }));

const toCreateResourcePermissionObject = (flags: GranularFlagsV2, resources: string[]) => {
  const resourcesToAdd = toResourceItems(flags.type, resources);
  return flags.type === ResourceType.DATA_SOURCE
    ? { action: toDashboardActions(flags), resourcesToAdd }
    : { ...toDashboardActions(flags), resourcesToAdd };
};

/**
 * External API v2 for workspace groups. Writes go through the dashboard's group and granular permission services;
 * this adds the identifier lookups, the v2-only rules and the v2 response shape.
 */
@Injectable()
export class GroupsV2Service {
  constructor(
    private readonly groupPermissionsService: GroupPermissionsService,
    private readonly granularPermissionsService: GranularPermissionsService,
    private readonly groupPermissionsRepository: GroupPermissionsRepository,
    private readonly licenseUtilService: GroupPermissionLicenseUtilService,
    private readonly userRepository: UserRepository,
    private readonly organizationUsersRepository: OrganizationUsersRepository
  ) {}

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
    await this.assertCustomGroupsLicensed(workspace.id);
    return dbTransactionWrap(async (manager: EntityManager) => {
      const actor = await actingUser(requestUser, workspace.id, this.groupPermissionsRepository, manager);
      await this.assertNameFree(dto.name, workspace.id, manager);
      const group = await this.groupPermissionsService.create(actor, dto.name, manager);
      const columns = toGroupColumnsV2(dto.permissions);
      if (Object.values(columns).some(Boolean)) {
        await asV2GroupError(() =>
          this.groupPermissionsService.updateGroup(group.id, actor, columns as UpdateGroupPermissionDto, manager)
        );
      }
      await this.applyGranularPermissionsV2(group, actor, dto.granularPermissions ?? [], manager);
      return this.getGroupV2(await this.reload(group, manager), manager);
    });
  }

  async updateGroupV2(
    workspace: Organization,
    group: GroupPermissions,
    dto: UpdateGroupV2Dto,
    requestUser?: User
  ): Promise<GroupV2ResponseDto> {
    const granular = dto.granularPermissions ?? [];
    if (granular.length) await this.assertCustomGroupsLicensed(workspace.id);
    return dbTransactionWrap(async (manager: EntityManager) => {
      const actor = await actingUser(requestUser, workspace.id, this.groupPermissionsRepository, manager);
      // Only what changes reaches the dashboard: a flag sent with its current value must not trip the End User check.
      const changes: Partial<UpdateGroupPermissionDto> = Object.fromEntries(
        Object.entries(toGroupColumnsV2(dto.permissions)).filter(([column, value]) => group[column] !== value)
      );
      if (dto.name !== undefined && dto.name !== group.name) {
        await this.assertNameFree(dto.name, workspace.id, manager);
        changes.name = dto.name;
      }
      if (Object.keys(changes).length) {
        await asV2GroupError(() =>
          this.groupPermissionsService.updateGroup(group.id, actor, changes as UpdateGroupPermissionDto, manager)
        );
      }
      await this.applyGranularPermissionsV2(group, actor, granular, manager);
      return this.getGroupV2(await this.reload(group, manager), manager);
    });
  }

  async deleteGroupV2(workspace: Organization, group: GroupPermissions, requestUser?: User): Promise<void> {
    await this.assertCustomGroupsLicensed(workspace.id);
    await dbTransactionWrap(async (manager: EntityManager) => {
      const actor = await actingUser(requestUser, workspace.id, this.groupPermissionsRepository, manager);
      await this.groupPermissionsService.deleteGroup(group.id, actor, manager);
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
    this.assertMembershipEditable(group);
    return dbTransactionWrap(async (manager: EntityManager) => {
      const actor = await actingUser(requestUser, workspace.id, this.groupPermissionsRepository, manager);
      const { user, status } = await this.findActiveMember(dto.user_identifier, workspace.id, manager);
      if (await this.groupPermissionsRepository.findGroupUserV2(group.id, user.id, manager)) {
        throw new ConflictException(ALREADY_MEMBER);
      }
      await asV2GroupError(() =>
        this.groupPermissionsService.addGroupUsers({ groupId: group.id, userIds: [user.id] }, actor, manager)
      );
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
    this.assertMembershipEditable(group);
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
    this.assertMembershipEditable(group);
    await dbTransactionWrap(async (manager: EntityManager) => {
      const actor = await actingUser(requestUser, workspace.id, this.groupPermissionsRepository, manager);
      await this.groupPermissionsService.deleteGroupUser(groupUser.id, actor, manager);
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
          name: this.freeName(step.type, names),
          groupId: group.id,
          isAll: step.applyToAll,
          type: step.type,
          createResourcePermissionObject: toCreateResourcePermissionObject(step.flags, step.resources),
        };
        await asV2GroupError(() => this.granularPermissionsService.create(actor, createDto, manager));
        continue;
      }
      const current = existingById.get(step.id);
      const flags = step.flags ?? toGranularFlagsV2(current.type, current.permissions);
      const updateDto = {
        actions: toDashboardActions(flags),
        resourcesToAdd: toResourceItems(step.type, step.resourcesToAdd),
      } as UpdateGranularPermissionDto<ResourceType.APP>;
      await asV2GroupError(() => this.granularPermissionsService.update(step.id, actor, updateDto, manager));
    }
  }

  // The dashboard's default name for the type, numbered when it's taken: granular names are unique per group.
  private freeName(type: ResourceType, names: Set<string>): string {
    const base = DEFAULT_GRANULAR_PERMISSIONS_NAME[type];
    let name = base;
    for (let n = 2; names.has(name); n++) name = `${base} ${n}`;
    names.add(name);
    return name;
  }

  private async assertCustomGroupsLicensed(organizationId: string): Promise<void> {
    if (!(await this.licenseUtilService.isFeatureEnabled(organizationId))) {
      throw new HttpException(LICENCE_REQUIRED_MESSAGE, 451);
    }
  }

  // Checked first: a duplicate would abort the surrounding transaction on the unique index.
  private async assertNameFree(name: string, organizationId: string, manager: EntityManager): Promise<void> {
    if (await this.groupPermissionsRepository.getGroup({ name, organizationId }, manager)) {
      throw new ConflictException('Group name should be unique in workspace');
    }
  }

  // Default group membership is a role; it changes through Workspace Users, not here.
  private assertMembershipEditable(group: GroupPermissions): void {
    if (group.type === GROUP_PERMISSIONS_TYPE.DEFAULT) {
      throw new UnprocessableEntityException(ERROR_HANDLER.ADD_GROUP_USER_DEFAULT_GROUP);
    }
  }

  private async findActiveMember(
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

  private async reload(group: GroupPermissions, manager: EntityManager): Promise<GroupPermissions> {
    return this.groupPermissionsRepository.getGroup({ id: group.id, organizationId: group.organizationId }, manager);
  }
}
