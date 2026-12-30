import { GroupPermissions } from '@entities/group_permissions.entity';
import { DATA_BASE_CONSTRAINTS, ERROR_HANDLER } from '../constants/error';
import { Injectable, BadRequestException, MethodNotAllowedException } from '@nestjs/common';
import { ResourceType, USER_ROLE } from '../constants';
import {
  CreateGranularPermissionObject,
  CreateResourcePermissionObject,
  GranularPermissionAddResourceItems,
  ResourceCreateValidation,
  ResourceGroupActions,
  TooljetDbTablesGroupPermissionsActions,
  UpdateGranularPermissionObject,
  UpdateResourceGroupPermissionsObject,
  ValidateResourceAction,
} from '../types/granular_permissions';
import { EntityManager, In } from 'typeorm';
import { AppBase } from '@entities/app_base.entity';
import { Folder } from '@entities/folder.entity';
import { DataSource as DataSourceEntity } from '@entities/data_source.entity';
import { dbTransactionWrap } from '@helpers/database.helper';
import { GranularPermissions } from '@entities/granular_permissions.entity';
import { catchDbException } from '@helpers/utils.helper';
import { AppsGroupPermissions } from '@entities/apps_group_permissions.entity';
import { GroupApps } from '@entities/group_apps.entity';
import { FoldersGroupPermissions } from '@entities/folders_group_permissions.entity';
import { GroupFolders } from '@entities/group_folders.entity';
import { TooljetDbTablesGroupPermissions } from '@entities/tooljet_db_tables_group_permissions.entity';
import { GroupTooljetDbTables } from '@entities/group_tooljet_db_tables.entity';
import { InternalTable } from '@entities/internal_table.entity';
import { RolesUtilService } from '@modules/roles/util.service';
import { GroupPermissionsRepository } from '../repository';
import * as _ from 'lodash';
import { DEFAULT_GRANULAR_PERMISSIONS_NAME } from '../constants/granular_permissions';
import { RolesRepository } from '@modules/roles/repository';
import { IGranularPermissionsUtilService } from '../interfaces/IUtilService';
import { APP_TYPES } from '@modules/apps/constants';
import { LicenseTermsService } from '@modules/licensing/interfaces/IService';
import { LICENSE_FIELD } from '@modules/licensing/constants';
import { isTooljetDbBuilderLevel, toStoredTooljetDbAccess } from '../helpers/tooljet-db-actions';
import { isUUID } from 'class-validator';

@Injectable()
export class GranularPermissionsUtilService implements IGranularPermissionsUtilService {
  constructor(
    protected roleUtilService: RolesUtilService,
    protected groupPermissionsRepository: GroupPermissionsRepository,
    protected roleRepository: RolesRepository,
    protected licenseTermsService: LicenseTermsService
  ) {}

  validateGranularPermissionCreateOperation(group: GroupPermissions) {
    if (group.name === USER_ROLE.ADMIN) {
      throw new BadRequestException(ERROR_HANDLER.ADMIN_DEFAULT_GROUP_GRANULAR_PERMISSIONS);
    }
  }

  validateGranularPermissionUpdateOperation(group: GroupPermissions, organizationId: string) {
    if (_.isEmpty(group)) {
      throw new BadRequestException();
    }
    if (group.organizationId !== organizationId) {
      throw new BadRequestException(ERROR_HANDLER.GROUP_NOT_EXIST);
    }
    if (group.name === USER_ROLE.ADMIN) {
      throw new BadRequestException(ERROR_HANDLER.ADMIN_DEFAULT_GROUP_GRANULAR_PERMISSIONS);
    }
  }

  protected validateAppResourcePermissionUpdateOperation(
    group: GroupPermissions,
    actions: ResourceGroupActions<ResourceType.APP | ResourceType.WORKFLOWS>,
    isModule = false
  ) {
    // Modules are never assignable to end-users — reject for Build-with (canView) too, not just Edit.
    if (group.name === USER_ROLE.END_USER && (actions.canEdit || isModule)) {
      throw new BadRequestException(ERROR_HANDLER.EDITOR_LEVEL_PERMISSION_NOT_ALLOWED_END_USER);
    }
  }

  protected validateDataSourceResourcePermissionUpdateOperation(
    group: GroupPermissions,
    actions?: ResourceGroupActions<ResourceType.DATA_SOURCE>
  ) {
    // End-user groups can only hold the query-run restriction, never builder-level access
    if (group.name === USER_ROLE.END_USER && (actions?.canConfigure || actions?.canUse)) {
      throw new BadRequestException(ERROR_HANDLER.EDITOR_LEVEL_PERMISSION_NOT_ALLOWED_END_USER);
    }
  }

  async create(
    createGranularPermissionObject: CreateGranularPermissionObject,
    createResourcePermissionsObj: CreateResourcePermissionObject<any>,
    manager?: EntityManager
  ) {
    return await dbTransactionWrap(async (manager: EntityManager) => {
      const { createGranularPermissionDto, organizationId } = createGranularPermissionObject;
      const { name, type, groupId, isAll } = createGranularPermissionDto;
      const granularPermissions: GranularPermissions = await catchDbException(async () => {
        const granularPermissions = manager.create(GranularPermissions, { name, type, groupId, isAll });
        return await manager.save(granularPermissions);
      }, [DATA_BASE_CONSTRAINTS.GRANULAR_PERMISSIONS_NAME_UNIQUE]);

      if (isAll) {
        // Making resourcesToAdd empty if isAll is true
        createResourcePermissionsObj.resourcesToAdd = [];
      }

      await this.createResourceGroupPermission(
        organizationId,
        granularPermissions,
        createResourcePermissionsObj,
        manager
      );
      return granularPermissions;
    }, manager);
  }

  async createResourceGroupPermission(
    organizationId: string,
    granularPermissions: GranularPermissions,
    createResourcePermissionsObj: CreateResourcePermissionObject<any>,
    manager?: EntityManager
  ): Promise<void> {
    const { type } = granularPermissions;

    await dbTransactionWrap(async (manager: EntityManager) => {
      switch (type) {
        case ResourceType.APP:
          await this.createAppGroupPermission(
            organizationId,
            granularPermissions,
            createResourcePermissionsObj as CreateResourcePermissionObject<ResourceType.APP>,
            manager
          );
          break;
        case ResourceType.FOLDER:
          await this.createFolderGroupPermission(
            organizationId,
            granularPermissions,
            createResourcePermissionsObj as CreateResourcePermissionObject<ResourceType.FOLDER>,
            manager
          );
          break;
        case ResourceType.WORKFLOW_FOLDER:
          await this.createFolderGroupPermission(
            organizationId,
            granularPermissions,
            createResourcePermissionsObj as CreateResourcePermissionObject<ResourceType.WORKFLOW_FOLDER>,
            manager
          );
          break;
        case ResourceType.MODULE_FOLDER:
          await this.createFolderGroupPermission(
            organizationId,
            granularPermissions,
            createResourcePermissionsObj as CreateResourcePermissionObject<ResourceType.MODULE_FOLDER>,
            manager
          );
          break;
        case ResourceType.DATA_SOURCE_FOLDER:
          await this.createFolderGroupPermission(
            organizationId,
            granularPermissions,
            createResourcePermissionsObj as CreateResourcePermissionObject<ResourceType.DATA_SOURCE_FOLDER>,
            manager
          );
          break;
        case ResourceType.TOOLJET_DB_TABLE:
          await this.createTooljetDbTablesGroupPermission(
            organizationId,
            granularPermissions,
            createResourcePermissionsObj as CreateResourcePermissionObject<ResourceType.TOOLJET_DB_TABLE>,
            manager
          );
          break;
        default:
          break;
      }
    }, manager);
  }

  protected async createTooljetDbTablesGroupPermission(
    organizationId: string,
    granularPermissions: GranularPermissions,
    tooljetDbPermissionsObj?: CreateResourcePermissionObject<ResourceType.TOOLJET_DB_TABLE>,
    manager?: EntityManager
  ): Promise<void> {
    const action = tooljetDbPermissionsObj?.action;
    const isBuilderPermissions = isTooljetDbBuilderLevel(action);
    await dbTransactionWrap(async (manager: EntityManager) => {
      if (isBuilderPermissions) {
        const group = await this.groupPermissionsRepository.getGroup(
          { id: granularPermissions.groupId, organizationId },
          manager
        );
        this.validateTooljetDbResourcePermissionUpdateOperation(group, action);
      }
      await this.validateResourceCreation(
        { groupId: granularPermissions.groupId, organizationId, isBuilderPermissions },
        manager
      );
      const tooljetDbTablesGroupPermissions = await manager.save(
        manager.create(TooljetDbTablesGroupPermissions, {
          ...toStoredTooljetDbAccess(action),
          canRunQuery: action?.canRunQuery ?? true,
          granularPermissionId: granularPermissions.id,
        })
      );
      await this.addGroupTooljetDbTables(
        organizationId,
        tooljetDbTablesGroupPermissions.id,
        tooljetDbPermissionsObj?.resourcesToAdd,
        manager
      );
      await this.assertTooljetDbRowHasTables(granularPermissions.id, tooljetDbTablesGroupPermissions.id, manager);
    }, manager);
  }

  // Read after the save, because update() writes the new isAll before the picks change.
  protected async assertTooljetDbRowHasTables(
    granularPermissionId: string,
    tooljetDbTablesGroupPermissionsId: string,
    manager: EntityManager
  ): Promise<void> {
    const { isAll } = await manager.findOneOrFail(GranularPermissions, {
      where: { id: granularPermissionId },
      select: ['id', 'isAll'],
    });
    if (isAll) return;
    const pickedTables = await manager.count(GroupTooljetDbTables, { where: { tooljetDbTablesGroupPermissionsId } });
    if (!pickedTables) {
      throw new BadRequestException('Choose at least one ToolJet Database table, or choose All tables');
    }
  }

  // Only live tables of this workspace can be picked; a foreign or dropped table id is refused.
  protected async addGroupTooljetDbTables(
    organizationId: string,
    tooljetDbTablesGroupPermissionsId: string,
    resourcesToAdd: GranularPermissionAddResourceItems<ResourceType.TOOLJET_DB_TABLE> | undefined,
    manager: EntityManager
  ): Promise<void> {
    const tableIds = [...new Set((resourcesToAdd ?? []).map((item) => item.tableId))];
    if (!tableIds.length) return;
    if (!tableIds.every((tableId) => isUUID(tableId))) {
      throw new BadRequestException('One or more ToolJet Database tables do not exist in this workspace');
    }
    const liveTableCount = await manager.count(InternalTable, { where: { id: In(tableIds), organizationId } });
    if (liveTableCount !== tableIds.length) {
      throw new BadRequestException('One or more ToolJet Database tables do not exist in this workspace');
    }
    await manager.insert(
      GroupTooljetDbTables,
      tableIds.map((tableId) => ({ tableId, tooljetDbTablesGroupPermissionsId }))
    );
  }

  protected async updateTooljetDbTablesGroupPermission(
    updateObject: UpdateResourceGroupPermissionsObject<ResourceType.TOOLJET_DB_TABLE>,
    organizationId: string,
    manager?: EntityManager
  ) {
    return await dbTransactionWrap(async (manager: EntityManager) => {
      const { granularPermissions, actions, group, allowRoleChange, resourcesToAdd, resourcesToDelete } = updateObject;
      this.validateTooljetDbResourcePermissionUpdateOperation(group, actions);
      const tooljetDbTablesGroupPermissions =
        granularPermissions.tooljetDbTablesGroupPermission ??
        (await manager.findOneOrFail(TooljetDbTablesGroupPermissions, {
          where: { granularPermissionId: granularPermissions.id },
        }));
      await this.validateResourceAction(
        {
          groupId: granularPermissions.groupId,
          organizationId,
          isBuilderPermissions: isTooljetDbBuilderLevel(actions ?? tooljetDbTablesGroupPermissions),
        },
        allowRoleChange,
        manager
      );
      if (actions) {
        await manager.update(TooljetDbTablesGroupPermissions, tooljetDbTablesGroupPermissions.id, {
          ...toStoredTooljetDbAccess({
            canEdit: actions.canEdit ?? tooljetDbTablesGroupPermissions.canEdit,
            canUse: actions.canUse ?? tooljetDbTablesGroupPermissions.canUse,
          }),
          ...(actions.canRunQuery !== undefined && { canRunQuery: actions.canRunQuery }),
        });
      }
      if (resourcesToDelete?.length) {
        // Scoped to this row, so another group's picks can't be removed through it.
        await manager.delete(GroupTooljetDbTables, {
          id: In(resourcesToDelete.map((item) => item.id)),
          tooljetDbTablesGroupPermissionsId: tooljetDbTablesGroupPermissions.id,
        });
      }
      await this.addGroupTooljetDbTables(organizationId, tooljetDbTablesGroupPermissions.id, resourcesToAdd, manager);
      await this.assertTooljetDbRowHasTables(granularPermissions.id, tooljetDbTablesGroupPermissions.id, manager);
    }, manager);
  }

  protected validateTooljetDbResourcePermissionUpdateOperation(
    group: { name?: string } | null,
    actions?: TooljetDbTablesGroupPermissionsActions
  ) {
    if (group?.name === USER_ROLE.END_USER && isTooljetDbBuilderLevel(actions)) {
      throw new BadRequestException(ERROR_HANDLER.EDITOR_LEVEL_PERMISSION_NOT_ALLOWED_END_USER);
    }
  }

  // Resource ids arrive in the request body. Resolving them inside the caller's workspace means an id
  // that belongs to another workspace simply does not resolve, and the whole request is refused.
  protected async assertIdsInOrganization(
    entity: typeof AppBase | typeof Folder | typeof DataSourceEntity,
    ids: string[],
    organizationId: string,
    manager: EntityManager
  ): Promise<void> {
    const uniqueIds = [...new Set(ids)];
    if (!uniqueIds.length) return;
    const found = await manager.find(entity, { where: { id: In(uniqueIds), organizationId }, select: ['id'] });
    if (found.length !== uniqueIds.length) {
      throw new BadRequestException('One or more resources do not belong to this workspace');
    }
  }

  protected async createAppGroupPermission(
    organizationId: string,
    granularPermissions: GranularPermissions,
    createAppPermissionsObj?: CreateResourcePermissionObject<
      ResourceType.APP | ResourceType.WORKFLOWS | ResourceType.MODULE
    >,
    manager?: EntityManager
  ): Promise<void> {
    const { resourcesToAdd, canEdit } = createAppPermissionsObj;
    // Modules are never assignable to end-users — reject for BOTH Edit and Build-with,
    // unlike apps where only Edit (builder-level) triggers the end-user guard.
    const isModule = granularPermissions.type === ResourceType.MODULE;
    return await dbTransactionWrap(async (manager: EntityManager) => {
      await this.validateResourceCreation(
        {
          groupId: granularPermissions.groupId,
          organizationId,
          isBuilderPermissions: canEdit || isModule,
        },
        manager
      );

      // Validate environment permissions for end-users (only for APP type, not WORKFLOWS)
      if (granularPermissions.type === ResourceType.APP) {
        const appPermissions = createAppPermissionsObj as CreateResourcePermissionObject<ResourceType.APP>;
        await this.validateEnvironmentPermissions(
          {
            groupId: granularPermissions.groupId,
            organizationId,
            isBuilderPermissions: canEdit,
          },
          {
            canAccessDevelopment: appPermissions.canAccessDevelopment,
            canAccessStaging: appPermissions.canAccessStaging,
            canAccessProduction: appPermissions.canAccessProduction,
          },
          manager
        );
      }

      await this.assertIdsInOrganization(
        AppBase,
        (resourcesToAdd ?? []).map((app) => app.appId),
        organizationId,
        manager
      );

      createAppPermissionsObj.appType = this.getAppTypeFromResourceType(granularPermissions.type);

      const appGroupPermissions = await manager.save(
        manager.create(AppsGroupPermissions, {
          ...createAppPermissionsObj,
          granularPermissionId: granularPermissions.id,
        })
      );

      if (resourcesToAdd?.length) {
        await manager.insert(
          GroupApps,
          resourcesToAdd.map((app) => ({ appId: app.appId, appsGroupPermissionsId: appGroupPermissions.id }))
        );
      }
    }, manager);
  }

  protected async createFolderGroupPermission(
    organizationId: string,
    granularPermissions: GranularPermissions,
    createFolderPermissionsObj: CreateResourcePermissionObject<ResourceType.FOLDER>,
    manager: EntityManager
  ): Promise<void> {
    const { resourcesToAdd, canEditFolder, canEditApps, canViewApps, canRunQuery } = createFolderPermissionsObj;
    // Module folders are never end-user-assignable — reject for view too, unlike plain/workflow
    // folders where end-users can be granted view-only access.
    const isModuleFolder = granularPermissions.type === ResourceType.MODULE_FOLDER;
    // Data-source folders cascade configure/build-with onto the folder's data sources, so (unlike
    // plain/workflow folders, where view-only stays end-user-safe) canViewApps is builder-level
    // too. canRunQuery ("Restrict query run") is deliberately excluded — it's the one flag meant
    // to apply TO end users, matching checkIfGroupHasBuilderGranularPermissions.
    const isDataSourceFolder = granularPermissions.type === ResourceType.DATA_SOURCE_FOLDER;
    const isBuilderLevelGrant = isModuleFolder || canEditFolder || canEditApps || (isDataSourceFolder && canViewApps);

    return await dbTransactionWrap(async (manager: EntityManager) => {
      // Validate end-user constraints: can only have canViewApps (module folders: none at all)
      await this.validateFolderResourceCreation(
        {
          groupId: granularPermissions.groupId,
          organizationId,
          isBuilderPermissions: isBuilderLevelGrant,
        },
        manager,
        granularPermissions.type
      );
      await this.assertIdsInOrganization(
        Folder,
        (resourcesToAdd ?? []).map((folder) => folder.folderId),
        organizationId,
        manager
      );
      const foldersGroupPermissions = await manager.save(
        manager.create(FoldersGroupPermissions, {
          canEditFolder: canEditFolder ?? false,
          canEditApps: canEditApps ?? false,
          canViewApps: canViewApps ?? false,
          // Defaults true (no restriction) — only data-source folders send/consume this.
          canRunQuery: canRunQuery ?? true,
          granularPermissionId: granularPermissions.id,
        })
      );

      if (resourcesToAdd?.length) {
        await manager.insert(
          GroupFolders,
          resourcesToAdd.map((folder) => ({
            folderId: folder.folderId,
            foldersGroupPermissionsId: foldersGroupPermissions.id,
          }))
        );
      }
    }, manager);
  }

  protected async validateFolderResourceCreation(
    params: ResourceCreateValidation,
    manager: EntityManager,
    folderResourceType?: ResourceType
  ): Promise<void> {
    const { groupId, organizationId, isBuilderPermissions } = params;
    if (!isBuilderPermissions) {
      return;
    }

    const usersInGroup = await this.groupPermissionsRepository.getUsersInGroup(groupId, organizationId, null, manager);

    if (!usersInGroup?.length) {
      return;
    }

    const endUsers = await this.roleRepository.getRoleUsersList(
      USER_ROLE.END_USER,
      organizationId,
      usersInGroup.map((groupUser) => groupUser.userId),
      manager
    );

    if (endUsers.length) {
      const permissionLabel =
        folderResourceType === ResourceType.MODULE_FOLDER
          ? 'Module folder permissions'
          : folderResourceType === ResourceType.DATA_SOURCE_FOLDER
            ? 'Data source folder permissions'
            : 'Edit Folder or Edit Apps permissions';
      throw new BadRequestException({
        message: {
          error: `End-users cannot have ${permissionLabel}. If you wish to add this permission, kindly change the following users role from end-user to builder.`,
          data: endUsers.map((user) => user.email),
          title: 'Cannot add this permission to the group',
          type: 'USER_ROLE_CHANGE_ADD_PERMISSIONS',
        },
      });
    }
  }

  private getAppTypeFromResourceType(type: ResourceType) {
    switch (type) {
      case ResourceType.APP:
        return APP_TYPES.FRONT_END;
      case ResourceType.WORKFLOWS:
        return APP_TYPES.WORKFLOW;
      case ResourceType.MODULE:
        return APP_TYPES.MODULE;
      default:
        throw new BadRequestException('Invalid resource type');
    }
  }

  async validateResourceCreation(params: ResourceCreateValidation, manager: EntityManager) {
    const { groupId, organizationId, isBuilderPermissions } = params;
    if (!isBuilderPermissions) {
      return;
    }
    const usersInGroup = await this.groupPermissionsRepository.getUsersInGroup(groupId, organizationId, null, manager);

    if (!usersInGroup?.length) {
      return;
    }

    const endUsers = await this.roleRepository.getRoleUsersList(
      USER_ROLE.END_USER,
      organizationId,
      usersInGroup.map((groupUser) => groupUser.userId),
      manager
    );
    if (endUsers.length)
      throw new BadRequestException({
        message: {
          error: ERROR_HANDLER.EDITOR_LEVEL_PERMISSIONS_NOT_ALLOWED,
          data: endUsers.map((user) => user.email),
          title: 'Cannot add this permission to the group',
          type: 'USER_ROLE_CHANGE_ADD_PERMISSIONS',
        },
      });
  }

  async validateEnvironmentPermissions(
    params: ResourceCreateValidation,
    environmentPermissions: {
      canAccessDevelopment?: boolean;
      canAccessStaging?: boolean;
      canAccessProduction?: boolean;
    },
    manager: EntityManager
  ) {
    const { groupId, organizationId } = params;
    const hasBuilderEnvironments =
      environmentPermissions.canAccessDevelopment ||
      environmentPermissions.canAccessStaging ||
      environmentPermissions.canAccessProduction;

    if (!hasBuilderEnvironments) {
      return;
    }

    const hasMultiEnvironment = await this.licenseTermsService.getLicenseTerms(
      LICENSE_FIELD.MULTI_ENVIRONMENT,
      organizationId
    );

    if (hasMultiEnvironment) {
      return;
    }

    const usersInGroup = await this.groupPermissionsRepository.getUsersInGroup(groupId, organizationId, null, manager);

    if (!usersInGroup?.length) {
      return;
    }

    const endUsers = await this.roleRepository.getRoleUsersList(
      USER_ROLE.END_USER,
      organizationId,
      usersInGroup.map((groupUser) => groupUser.userId),
      manager
    );

    if (endUsers.length) {
      throw new BadRequestException({
        message: {
          error: ERROR_HANDLER.EDITOR_LEVEL_PERMISSIONS_NOT_ALLOWED,
          data: endUsers.map((user) => user.email),
          title: 'Cannot add this permission to the group',
          type: 'USER_ROLE_CHANGE_ADD_PERMISSIONS',
        },
      });
    }
  }

  getBasicPlanGranularPermissions(role: USER_ROLE): GranularPermissions[] {
    const appGranularPermission = new GranularPermissions();
    const appGroupPermissions = new AppsGroupPermissions();
    appGranularPermission.appsGroupPermissions = appGroupPermissions;

    const folderGranularPermission = new GranularPermissions();
    const folderGroupPermissions = new FoldersGroupPermissions();
    folderGranularPermission.foldersGroupPermissions = folderGroupPermissions;

    // Modules are never end-user-assignable, so module folders have no default-permission
    // spec for END_USER either — only constructed for ADMIN/BUILDER below.
    const moduleFolderGranularPermission = new GranularPermissions();
    const moduleFolderGroupPermissions = new FoldersGroupPermissions();
    moduleFolderGranularPermission.foldersGroupPermissions = moduleFolderGroupPermissions;
    moduleFolderGranularPermission.name = DEFAULT_GRANULAR_PERMISSIONS_NAME[ResourceType.MODULE_FOLDER];
    moduleFolderGranularPermission.isAll = true;
    moduleFolderGranularPermission.type = ResourceType.MODULE_FOLDER;
    moduleFolderGroupPermissions.canEditFolder = true;
    moduleFolderGroupPermissions.canEditApps = false;
    moduleFolderGroupPermissions.canViewApps = false;

    // Data source folders, like module folders, are never end-user-assignable — constructed only
    // for ADMIN/BUILDER below, with no END_USER spec.
    const dataSourceFolderGranularPermission = new GranularPermissions();
    const dataSourceFolderGroupPermissions = new FoldersGroupPermissions();
    dataSourceFolderGranularPermission.foldersGroupPermissions = dataSourceFolderGroupPermissions;
    dataSourceFolderGranularPermission.name = DEFAULT_GRANULAR_PERMISSIONS_NAME[ResourceType.DATA_SOURCE_FOLDER];
    dataSourceFolderGranularPermission.isAll = true;
    dataSourceFolderGranularPermission.type = ResourceType.DATA_SOURCE_FOLDER;
    dataSourceFolderGroupPermissions.canEditFolder = true;
    dataSourceFolderGroupPermissions.canEditApps = false;
    dataSourceFolderGroupPermissions.canViewApps = false;

    // Workflow folders follow the plain FOLDER visibility rule (all roles), unlike module folders.
    const workflowFolderGranularPermission = new GranularPermissions();
    const workflowFolderGroupPermissions = new FoldersGroupPermissions();
    workflowFolderGranularPermission.foldersGroupPermissions = workflowFolderGroupPermissions;
    workflowFolderGranularPermission.name = DEFAULT_GRANULAR_PERMISSIONS_NAME[ResourceType.WORKFLOW_FOLDER];
    workflowFolderGranularPermission.isAll = true;
    workflowFolderGranularPermission.type = ResourceType.WORKFLOW_FOLDER;

    switch (role) {
      case USER_ROLE.ADMIN:
        appGranularPermission.name = DEFAULT_GRANULAR_PERMISSIONS_NAME[ResourceType.APP];
        appGranularPermission.isAll = true;
        appGranularPermission.type = ResourceType.APP;
        appGroupPermissions.canEdit = true;
        appGroupPermissions.appType = APP_TYPES.FRONT_END;
        appGroupPermissions.canAccessDevelopment = true;
        appGroupPermissions.canAccessStaging = true;
        appGroupPermissions.canAccessProduction = true;
        appGroupPermissions.canAccessReleased = true;

        folderGranularPermission.name = DEFAULT_GRANULAR_PERMISSIONS_NAME[ResourceType.FOLDER];
        folderGranularPermission.isAll = true;
        folderGranularPermission.type = ResourceType.FOLDER;
        folderGroupPermissions.canEditApps = false;
        folderGroupPermissions.canViewApps = false;

        workflowFolderGroupPermissions.canEditApps = false;
        workflowFolderGroupPermissions.canViewApps = false;

        return [
          appGranularPermission,
          folderGranularPermission,
          moduleFolderGranularPermission,
          workflowFolderGranularPermission,
          dataSourceFolderGranularPermission,
        ];

      case USER_ROLE.BUILDER:
        appGranularPermission.name = DEFAULT_GRANULAR_PERMISSIONS_NAME[ResourceType.APP];
        appGranularPermission.isAll = true;
        appGranularPermission.type = ResourceType.APP;
        appGroupPermissions.canEdit = true;
        appGroupPermissions.appType = APP_TYPES.FRONT_END;
        appGroupPermissions.canAccessDevelopment = true;
        appGroupPermissions.canAccessStaging = true;
        appGroupPermissions.canAccessProduction = false;
        appGroupPermissions.canAccessReleased = true;

        folderGranularPermission.name = DEFAULT_GRANULAR_PERMISSIONS_NAME[ResourceType.FOLDER];
        folderGranularPermission.isAll = true;
        folderGranularPermission.type = ResourceType.FOLDER;
        // Radio button selection: Builder has "Edit folder" permission
        // Only set the selected permission level to true; implied permissions are derived at runtime
        folderGroupPermissions.canEditFolder = true;
        folderGroupPermissions.canEditApps = false;
        folderGroupPermissions.canViewApps = false;

        workflowFolderGroupPermissions.canEditFolder = true;
        workflowFolderGroupPermissions.canEditApps = false;
        workflowFolderGroupPermissions.canViewApps = false;

        return [
          appGranularPermission,
          folderGranularPermission,
          moduleFolderGranularPermission,
          workflowFolderGranularPermission,
          dataSourceFolderGranularPermission,
        ];

      case USER_ROLE.END_USER: {
        appGranularPermission.name = DEFAULT_GRANULAR_PERMISSIONS_NAME[ResourceType.APP];
        appGranularPermission.isAll = true;
        appGranularPermission.type = ResourceType.APP;
        appGroupPermissions.canView = true;
        appGroupPermissions.canAccessDevelopment = false;
        appGroupPermissions.canAccessStaging = false;
        appGroupPermissions.canAccessProduction = false;
        appGroupPermissions.canAccessReleased = true;

        folderGranularPermission.name = DEFAULT_GRANULAR_PERMISSIONS_NAME[ResourceType.FOLDER];
        folderGranularPermission.isAll = true;
        folderGranularPermission.type = ResourceType.FOLDER;
        folderGroupPermissions.canEditFolder = false;
        folderGroupPermissions.canEditApps = false;
        folderGroupPermissions.canViewApps = true;

        workflowFolderGroupPermissions.canEditFolder = false;
        workflowFolderGroupPermissions.canEditApps = false;
        workflowFolderGroupPermissions.canViewApps = true;

        // Data source folders: end users get a no-access row (canEditFolder/EditApps/ViewApps all
        // false, all non-editable in the UI) so only the per-group "restrict query run" control
        // (canRunQuery, default true = open) is meaningful for them. The shared
        // dataSourceFolderGranularPermission above is builder/admin-facing (canEditFolder = true), so
        // end users need their own instance.
        const endUserDataSourceFolderGranularPermission = new GranularPermissions();
        const endUserDataSourceFolderGroupPermissions = new FoldersGroupPermissions();
        endUserDataSourceFolderGranularPermission.foldersGroupPermissions = endUserDataSourceFolderGroupPermissions;
        endUserDataSourceFolderGranularPermission.name =
          DEFAULT_GRANULAR_PERMISSIONS_NAME[ResourceType.DATA_SOURCE_FOLDER];
        endUserDataSourceFolderGranularPermission.isAll = true;
        endUserDataSourceFolderGranularPermission.type = ResourceType.DATA_SOURCE_FOLDER;
        endUserDataSourceFolderGroupPermissions.canEditFolder = false;
        endUserDataSourceFolderGroupPermissions.canEditApps = false;
        endUserDataSourceFolderGroupPermissions.canViewApps = false;

        return [
          appGranularPermission,
          folderGranularPermission,
          workflowFolderGranularPermission,
          endUserDataSourceFolderGranularPermission,
        ];
      }

      default:
        return [];
    }
  }

  async update(id: string, updateGranularPermissionsObj: UpdateGranularPermissionObject, manager?: EntityManager) {
    return await dbTransactionWrap(async (manager: EntityManager) => {
      const { organizationId, updateGranularPermissionDto, group } = updateGranularPermissionsObj;
      const granularPermissions = await this.groupPermissionsRepository.getGranularPermission(
        id,
        organizationId,
        manager
      );
      const { isAll, name, resourcesToAdd, resourcesToDelete, actions, allowRoleChange } = updateGranularPermissionDto;
      const updateGranularPermission = {
        isAll: isAll ?? granularPermissions.isAll,
        ...(name && { name }),
      };
      const updateResource: UpdateResourceGroupPermissionsObject<typeof granularPermissions.type> = {
        group,
        granularPermissions,
        actions,
        resourcesToDelete,
        resourcesToAdd,
        allowRoleChange,
      };

      await catchDbException(async () => {
        if (Object.keys(updateGranularPermission).length > 0)
          await manager.update(GranularPermissions, id, updateGranularPermission);
      }, [DATA_BASE_CONSTRAINTS.GRANULAR_PERMISSIONS_NAME_UNIQUE]);

      await this.updateResourcePermissions(updateResource, organizationId, manager);
    }, manager);
  }

  async updateResourcePermissions(
    updateResourceGroupPermissionsObject: UpdateResourceGroupPermissionsObject<any>,
    organizationId: string,
    manager?: EntityManager
  ) {
    const { granularPermissions } = updateResourceGroupPermissionsObject;
    return await dbTransactionWrap(async (manager: EntityManager) => {
      switch (granularPermissions.type) {
        case ResourceType.APP:
        case ResourceType.MODULE:
          await this.updateAppsGroupPermission(updateResourceGroupPermissionsObject, organizationId, manager);
          break;
        case ResourceType.FOLDER:
          await this.updateFoldersGroupPermission(updateResourceGroupPermissionsObject, organizationId, manager);
          break;
        case ResourceType.WORKFLOW_FOLDER:
          await this.updateFoldersGroupPermission(updateResourceGroupPermissionsObject, organizationId, manager);
          break;
        case ResourceType.MODULE_FOLDER:
          await this.updateFoldersGroupPermission(updateResourceGroupPermissionsObject, organizationId, manager);
          break;
        case ResourceType.DATA_SOURCE_FOLDER:
          await this.updateFoldersGroupPermission(updateResourceGroupPermissionsObject, organizationId, manager);
          break;
        case ResourceType.TOOLJET_DB_TABLE:
          await this.updateTooljetDbTablesGroupPermission(
            updateResourceGroupPermissionsObject,
            organizationId,
            manager
          );
          break;
        default:
          break;
      }
    }, manager);
  }

  protected async updateFoldersGroupPermission(
    updateResourceGroupPermissionsObject: UpdateResourceGroupPermissionsObject<ResourceType.FOLDER>,
    organizationId: string,
    manager?: EntityManager
  ) {
    return await dbTransactionWrap(async (manager: EntityManager) => {
      const { granularPermissions, actions, resourcesToDelete, resourcesToAdd } = updateResourceGroupPermissionsObject;
      const foldersGroupPermissions = granularPermissions.foldersGroupPermissions;

      // Module folders are never end-user-assignable — reject for view too.
      const isModuleFolder = granularPermissions.type === ResourceType.MODULE_FOLDER;
      // Data-source folders cascade configure/build-with onto the folder's data sources, so (unlike
      // plain/workflow folders, where view-only stays end-user-safe) canViewApps is builder-level
      // too. canRunQuery ("Restrict query run") is deliberately excluded — it's the one flag meant
      // to apply TO end users, matching checkIfGroupHasBuilderGranularPermissions. Resulting
      // (post-update) values, not just the raw patch, so an unrelated field left untouched by
      // this update still counts if it was already builder-level.
      const isDataSourceFolder = granularPermissions.type === ResourceType.DATA_SOURCE_FOLDER;
      const resultingCanEditFolder = actions?.canEditFolder ?? foldersGroupPermissions?.canEditFolder;
      const resultingCanEditApps = actions?.canEditApps ?? foldersGroupPermissions?.canEditApps;
      const resultingCanViewApps = actions?.canViewApps ?? foldersGroupPermissions?.canViewApps;
      const isBuilderLevelGrant =
        isModuleFolder ||
        resultingCanEditFolder ||
        resultingCanEditApps ||
        (isDataSourceFolder && resultingCanViewApps);

      // Validate end-user constraints
      if (actions && isBuilderLevelGrant) {
        await this.validateFolderResourceCreation(
          {
            groupId: granularPermissions.groupId,
            organizationId,
            isBuilderPermissions: true,
          },
          manager,
          granularPermissions.type
        );
      }

      // Update permission flags
      if (actions) {
        await manager.update(FoldersGroupPermissions, foldersGroupPermissions.id, {
          canEditFolder: actions.canEditFolder ?? foldersGroupPermissions.canEditFolder,
          canEditApps: actions.canEditApps ?? foldersGroupPermissions.canEditApps,
          canViewApps: actions.canViewApps ?? foldersGroupPermissions.canViewApps,
          canRunQuery: actions.canRunQuery ?? foldersGroupPermissions.canRunQuery,
        });
      }

      // Delete removed folders — only rows that belong to this permission
      if (resourcesToDelete?.length) {
        await manager.delete(GroupFolders, {
          id: In(resourcesToDelete.map((item) => item.id)),
          foldersGroupPermissionsId: foldersGroupPermissions.id,
        });
      }

      // Add new folders
      if (resourcesToAdd?.length) {
        await this.assertIdsInOrganization(
          Folder,
          resourcesToAdd.map((folder) => folder.folderId),
          organizationId,
          manager
        );
        await manager.insert(
          GroupFolders,
          resourcesToAdd.map((folder) => ({
            folderId: folder.folderId,
            foldersGroupPermissionsId: foldersGroupPermissions.id,
          }))
        );
      }
    }, manager);
  }

  protected async updateAppsGroupPermission(
    UpdateResourceGroupPermissionsObject: UpdateResourceGroupPermissionsObject<
      ResourceType.APP | ResourceType.WORKFLOWS | ResourceType.MODULE
    >,
    organizationId: string,
    manager?: EntityManager
  ) {
    return await dbTransactionWrap(async (manager: EntityManager) => {
      const { granularPermissions, actions, resourcesToDelete, resourcesToAdd, group, allowRoleChange } =
        UpdateResourceGroupPermissionsObject;

      const isModule = granularPermissions.type === ResourceType.MODULE;
      this.validateAppResourcePermissionUpdateOperation(
        group,
        actions as ResourceGroupActions<ResourceType.APP | ResourceType.WORKFLOWS>,
        isModule
      );

      const canEdit = actions.canEdit;
      const canAccessProduction = (actions as any).canAccessProduction;
      const canAccessDevelopment = (actions as any).canAccessDevelopment;
      const canAccessStaging = (actions as any).canAccessStaging;

      const hasBuilderLevelEnvironments =
        canAccessProduction === true || canAccessDevelopment === true || canAccessStaging === true;

      // Module updates are always builder-level so the end-user scan runs for Build-with too.
      const isBuilderLevelUpdate = canEdit === true || isModule;

      await this.validateResourceAction(
        {
          groupId: granularPermissions.groupId,
          organizationId,
          isBuilderPermissions: isBuilderLevelUpdate,
          isEnvironmentPermissions: hasBuilderLevelEnvironments,
        },
        allowRoleChange,
        manager
      );

      const appsGroupPermissions = await manager.findOne(AppsGroupPermissions, {
        where: {
          granularPermissionId: granularPermissions.id,
        },
      });

      if (actions) {
        if (actions.canEdit) actions.canView = false;
        else if (actions.canView) actions.canEdit = false;
        await manager.update(AppsGroupPermissions, appsGroupPermissions.id, actions);
      }
      if (resourcesToDelete?.length) {
        await manager.delete(GroupApps, {
          id: In(resourcesToDelete.map((groupApp) => groupApp.id)),
          appsGroupPermissionsId: appsGroupPermissions.id,
        });
      }
      if (resourcesToAdd?.length) {
        await this.assertIdsInOrganization(
          AppBase,
          resourcesToAdd.map((app) => app.appId),
          organizationId,
          manager
        );
        for (const app of resourcesToAdd) {
          await manager.save(
            manager.create(GroupApps, {
              appId: app.appId,
              appsGroupPermissionsId: appsGroupPermissions.id,
            })
          );
        }
      }
    }, manager);
  }

  protected async validateResourceAction(
    params: ValidateResourceAction,
    allowRoleChange: boolean,
    manager: EntityManager
  ) {
    const { organizationId, groupId, isBuilderPermissions, isEnvironmentPermissions } = params;

    if (isEnvironmentPermissions && !isBuilderPermissions) {
      const hasMultiEnvironment = await this.licenseTermsService.getLicenseTerms(
        LICENSE_FIELD.MULTI_ENVIRONMENT,
        organizationId
      );

      if (hasMultiEnvironment) {
        return;
      }
    }

    if (!isBuilderPermissions && !isEnvironmentPermissions) {
      return;
    }

    const groupUsers = await this.groupPermissionsRepository.getUsersInGroup(groupId, organizationId, null, manager);

    if (!groupUsers?.length) {
      // No users present in the group
      return;
    }

    const endUsersList = await this.roleRepository.getRoleUsersList(
      USER_ROLE.END_USER,
      organizationId,
      groupUsers.map((groupUser) => groupUser.userId),
      manager
    );
    if (endUsersList.length) {
      // Group has builder permissions (o non-released env in basic plan) and end users are present
      if (!allowRoleChange) {
        // If role change is not allowed
        throw new MethodNotAllowedException({
          message: {
            error: ERROR_HANDLER.UPDATE_EDITABLE_PERMISSION_END_USER_GROUP,
            data: endUsersList?.map((user) => user.email),
            title: 'Cannot add this permission to the group',
            type: 'USER_ROLE_CHANGE',
          },
        });
      }
      // Change end users to builders
      await this.roleUtilService.changeEndUserToEditor(
        organizationId,
        endUsersList.map((user) => user.id),
        manager
      );
    }
  }
}
