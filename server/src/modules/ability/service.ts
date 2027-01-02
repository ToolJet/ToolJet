import { Injectable } from '@nestjs/common';
import { User } from 'src/entities/user.entity';
import { EntityManager } from 'typeorm';
import { dbTransactionWrap, getConnectionInstance } from '@helpers/database.helper';
import { GroupPermissions } from 'src/entities/group_permissions.entity';
import {
  DEFAULT_USER_DATA_SOURCE_PERMISSIONS,
  DEFAULT_USER_FOLDER_PERMISSIONS,
  DEFAULT_USER_PERMISSIONS,
} from './constants';
import {
  ResourcePermissionQueryObject,
  UserDataSourcePermissions,
  UserFolderPermissions,
  UserPermissions,
} from './types';
import { GranularPermissions } from 'src/entities/granular_permissions.entity';
import { MODULES } from '@modules/app/constants/modules';
import { ResourceType, USER_ROLE } from '@modules/group-permissions/constants';
import { AbilityUtilService } from './util.service';
import { AbilityService as IAbilityService } from './interfaces/IService';
import { skipAppEditingVersionHydration } from '@modules/apps/subscribers/apps.subscriber';

@Injectable()
export class AbilityService extends IAbilityService {
  constructor(protected readonly abilityUtilService: AbilityUtilService) {
    super();
  }

  async getResourcePermission(
    user: User,
    resourcePermissionsObject: ResourcePermissionQueryObject,
    manager?: EntityManager
  ): Promise<GroupPermissions[]> {
    return await dbTransactionWrap(async (manager: EntityManager) => {
      const resources = resourcePermissionsObject.resources;
      if (resources?.length === 2 && resources.every((item) => !item.resourceId)) {
        const [{ resource }, { resource: folder }] = resources;
        if (
          (resource === MODULES.APP && folder === MODULES.FOLDER) ||
          (resource === MODULES.MODULES && folder === MODULES.MODULE_FOLDER) ||
          (resource === MODULES.WORKFLOWS && folder === MODULES.WORKFLOW_FOLDER)
        ) {
          return this.abilityUtilService.getListPermissions(user.id, resourcePermissionsObject, manager);
        }
      }
      return await this.abilityUtilService
        .getUserPermissionsQuery(user.id, resourcePermissionsObject, manager)
        .getMany();
    }, manager);
  }

  async resourceActionsPermission(
    user: User,
    resourcePermissionsObject: ResourcePermissionQueryObject,
    manager?: EntityManager
  ): Promise<UserPermissions> {
    // skipAppEditingVersionHydration: permissions load all org apps; afterLoad
    // would fire AppVersion N+1 per row. Read-only — no txn needed.
    const m = manager || getConnectionInstance().manager;
    return skipAppEditingVersionHydration.run(true, async () => {
      const permissions = await this.getResourcePermission(user, resourcePermissionsObject, m);

      const adminGroup = permissions.some((group) => group.name === USER_ROLE.ADMIN);
      const allGranularPermissions = permissions.flatMap((item) => item.groupGranularPermissions);

      // With no memberships reduce returns its seed. Role and grant assignments below must stay request-local.
      const userPermissions: UserPermissions = permissions.reduce(
        (acc, group) => {
          return {
            isSuperAdmin: false,
            isAdmin: false,
            isBuilder: false,
            isEndUser: false,
            appCreate: acc.appCreate || group.appCreate,
            appDelete: acc.appDelete || group.appDelete,
            appPromote: acc.appPromote || group.appPromote,
            appRelease: acc.appRelease || group.appRelease,
            patCreate: acc.patCreate || group.patCreate,
            patRevoke: acc.patRevoke || group.patRevoke,
            dataSourceCreate: acc.dataSourceCreate || group.dataSourceCreate,
            dataSourceDelete: acc.dataSourceDelete || group.dataSourceDelete,

            folderCreate: acc.folderCreate || group.folderCreate,
            folderDelete: acc.folderDelete || group.folderDelete,
            workflowFolderCreate: acc.workflowFolderCreate || group.workflowFolderCreate,
            workflowFolderDelete: acc.workflowFolderDelete || group.workflowFolderDelete,
            moduleFolderCreate: acc.moduleFolderCreate || group.moduleFolderCreate,
            moduleFolderDelete: acc.moduleFolderDelete || group.moduleFolderDelete,
            dataSourceFolderCreate: acc.dataSourceFolderCreate || group.dataSourceFolderCreate,
            dataSourceFolderDelete: acc.dataSourceFolderDelete || group.dataSourceFolderDelete,
            orgConstantCRUD: acc.orgConstantCRUD || group.orgConstantCRUD,
            tjdbCRUD: acc.tjdbCRUD || group.tjdbCRUD,
            orgVariableCRUD: acc.orgVariableCRUD,
            workflowCreate: acc.workflowCreate || group.workflowCreate,
            workflowDelete: acc.workflowDelete || group.workflowDelete,
            moduleCreate: acc.moduleCreate || group.moduleCreate,
            moduleDelete: acc.moduleDelete || group.moduleDelete,
          };
        },
        permissions.length ? DEFAULT_USER_PERMISSIONS : structuredClone(DEFAULT_USER_PERMISSIONS)
      );

      userPermissions.isAdmin = adminGroup;
      userPermissions.isSuperAdmin = false;

      if (!adminGroup) {
        const isBuilder = await this.abilityUtilService.isBuilder(user);
        if (isBuilder) {
          userPermissions.isBuilder = true;
        } else {
          userPermissions.isEndUser = true;
        }
      }

      const { resources } = resourcePermissionsObject;
      if (resources) {
        if (resources.some((item) => item.resource === MODULES.APP)) {
          const appsGranularPermissions = allGranularPermissions.filter((perm) => perm.type === ResourceType.APP);
          const foldersGranularPermissions = allGranularPermissions.filter((perm) => perm.type === ResourceType.FOLDER);
          userPermissions[MODULES.APP] = await this.abilityUtilService.createUserAppsPermissions(
            appsGranularPermissions,
            foldersGranularPermissions,
            user,
            m
          );
        }
        // Modules resolve via their own granular permissions (app_type='module'), kept separate
        // from the app bucket so module access never leaks into app-view resolution.
        if (resources.some((item) => item.resource === MODULES.MODULES)) {
          const moduleGranularPermissions = allGranularPermissions.filter((perm) => perm.type === ResourceType.MODULE);
          const moduleFolderGranularPermissions = allGranularPermissions.filter(
            (perm) => perm.type === ResourceType.MODULE_FOLDER
          );
          userPermissions[MODULES.MODULES] = await this.abilityUtilService.createUserModulesPermissions(
            moduleGranularPermissions,
            moduleFolderGranularPermissions,
            user,
            m
          );
        }
        if (resources.some((item) => item.resource === MODULES.GLOBAL_DATA_SOURCE)) {
          const dsGranularPermissions = allGranularPermissions.filter((perm) => perm.type === ResourceType.DATA_SOURCE);
          userPermissions[MODULES.GLOBAL_DATA_SOURCE] =
            await this.createUserDataSourcesPermissions(dsGranularPermissions);

          if (userPermissions.isBuilder) {
            /* in community edition. builder can use the datasources */
            userPermissions[MODULES.GLOBAL_DATA_SOURCE].isAllUsable = true;
          }
        }
        if (resources.some((item) => item.resource === MODULES.FOLDER)) {
          userPermissions[MODULES.FOLDER] = this.createUserContainerFolderPermissions(
            allGranularPermissions,
            ResourceType.FOLDER,
            userPermissions.isEndUser
          );
        }
        if (resources.some((item) => item.resource === MODULES.WORKFLOW_FOLDER)) {
          userPermissions[MODULES.WORKFLOW_FOLDER] = this.createUserContainerFolderPermissions(
            allGranularPermissions,
            ResourceType.WORKFLOW_FOLDER,
            userPermissions.isEndUser
          );
        }
        if (resources.some((item) => item.resource === MODULES.MODULE_FOLDER)) {
          userPermissions[MODULES.MODULE_FOLDER] = this.createUserContainerFolderPermissions(
            allGranularPermissions,
            ResourceType.MODULE_FOLDER,
            userPermissions.isEndUser
          );
        }
        if (resources.some((item) => item.resource === MODULES.DATA_SOURCE_FOLDER)) {
          userPermissions[MODULES.DATA_SOURCE_FOLDER] = this.createUserContainerFolderPermissions(
            allGranularPermissions,
            ResourceType.DATA_SOURCE_FOLDER,
            userPermissions.isEndUser
          );
        }
      }

      return userPermissions;
    });
  }

  createUserContainerFolderPermissions(
    allGranularPermissions: GranularPermissions[],
    resourceType: ResourceType,
    isEndUser = false
  ): UserFolderPermissions {
    const userFolderPermissions: UserFolderPermissions = {
      ...DEFAULT_USER_FOLDER_PERMISSIONS,
      editableFoldersId: [],
      viewableFoldersId: [],
      editAppsInFoldersId: [],
    };

    // Module folders and data-source folders are never end-user-assignable — resolve to no access
    // even if a granular permission already grants it (e.g. a user added later to that group).
    if (
      isEndUser &&
      (resourceType === ResourceType.MODULE_FOLDER || resourceType === ResourceType.DATA_SOURCE_FOLDER)
    ) {
      return userFolderPermissions;
    }

    const folderGranularPermissions = allGranularPermissions.filter((perm) => perm.type === resourceType);
    for (const gp of folderGranularPermissions) {
      const folderPerms = gp.foldersGroupPermissions;
      if (!folderPerms) continue;

      // Permission hierarchy: canEditFolder > canEditApps > canViewApps
      // Each higher permission implies all lower permissions
      const canEditFolder = folderPerms.canEditFolder;
      const canEditApps = folderPerms.canEditFolder || folderPerms.canEditApps;
      const canViewApps = folderPerms.canEditFolder || folderPerms.canEditApps || folderPerms.canViewApps;

      if (gp.isAll) {
        if (canEditFolder) userFolderPermissions.isAllEditable = true;
        if (canViewApps) userFolderPermissions.isAllViewable = true;
        if (canEditApps) userFolderPermissions.isAllEditApps = true;
      } else {
        const folderIds = folderPerms.groupFolders?.map((gf) => gf.folderId) || [];
        if (canEditFolder) {
          userFolderPermissions.editableFoldersId.push(...folderIds);
        }
        if (canViewApps) {
          userFolderPermissions.viewableFoldersId.push(...folderIds);
        }
        if (canEditApps) {
          userFolderPermissions.editAppsInFoldersId.push(...folderIds);
        }
      }
    }

    // Deduplicate folder IDs
    userFolderPermissions.editableFoldersId = [...new Set(userFolderPermissions.editableFoldersId)];
    userFolderPermissions.viewableFoldersId = [...new Set(userFolderPermissions.viewableFoldersId)];
    userFolderPermissions.editAppsInFoldersId = [...new Set(userFolderPermissions.editAppsInFoldersId)];

    return userFolderPermissions;
  }

  async createUserDataSourcesPermissions(
    dataSourcesGranularPermissions: GranularPermissions[]
  ): Promise<UserDataSourcePermissions> {
    const userDataSourcesPermissions: UserDataSourcePermissions = { ...DEFAULT_USER_DATA_SOURCE_PERMISSIONS };
    return userDataSourcesPermissions;
  }
}
