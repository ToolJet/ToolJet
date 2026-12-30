import { Injectable } from '@nestjs/common';
import {
  ResourcePermissionQueryObject,
  ResourcesItem,
  UserAppsPermissions,
  EnvironmentPermissionSet,
  UserTooljetDbPermissions,
} from './types';
import { Brackets, EntityManager, SelectQueryBuilder } from 'typeorm';
import { GroupPermissions } from '@entities/group_permissions.entity';
import { MODULES } from '@modules/app/constants/modules';
import { GranularPermissions } from '@entities/granular_permissions.entity';
import { AppBase } from '@entities/app_base.entity';
import { FolderApp } from '@entities/folder_app.entity';
import { User } from '@entities/user.entity';
import { dbTransactionWrap, getConnectionInstance } from '@helpers/database.helper';
import { ResourceType, USER_ROLE } from '@modules/group-permissions/constants';
import { InternalTable } from '@entities/internal_table.entity';
import { RESOURCE_TO_APP_TYPE_MAP } from './constants';
import { RolesRepository } from '@modules/roles/repository';
import { APP_TYPES } from '@modules/apps/constants';

export function resolveTooljetDbPermissions(
  granularPermissions: GranularPermissions[],
  ownedTableIds: string[]
): UserTooljetDbPermissions {
  const editable = new Set(ownedTableIds);
  const usable = new Set(ownedTableIds);
  let isAllEditable = false;
  let isAllUsable = false;

  for (const permission of granularPermissions) {
    const tablesPermission = permission.tooljetDbTablesGroupPermission;
    if (permission.type !== ResourceType.TOOLJET_DB_TABLE || !tablesPermission) continue;

    const canEdit = tablesPermission.canEdit;
    const canUse = canEdit || tablesPermission.canUse;
    if (permission.isAll) {
      isAllEditable = isAllEditable || canEdit;
      isAllUsable = isAllUsable || canUse;
      continue;
    }
    for (const { tableId } of tablesPermission.groupTooljetDbTables ?? []) {
      if (canEdit) editable.add(tableId);
      if (canUse) usable.add(tableId);
    }
  }

  return { editableTablesId: [...editable], isAllEditable, usableTablesId: [...usable], isAllUsable };
}

@Injectable()
export class AbilityUtilService {
  constructor(private readonly roleRepository: RolesRepository) {}

  private getAppTypeConditions(resourcesList: ResourcesItem[]): {
    conditions: string[];
    params: Record<string, any>;
  } {
    const conditions: string[] = [];
    const params: Record<string, any> = {};
    let paramIndex = 0;

    // Get unique resource types from the list
    const resourceTypes = Array.from(new Set(resourcesList.map((item) => item.resource)));

    resourceTypes.forEach((resourceType) => {
      const appType = RESOURCE_TO_APP_TYPE_MAP[resourceType];
      if (appType) {
        const paramName = `appType${paramIndex}`;
        conditions.push(`appsGroupPermissions.appType = :${paramName}`);
        params[paramName] = appType;
        paramIndex++;
      }
    });

    return { conditions, params };
  }

  private addAppsAndWorkflowPermissionsTOQuery(
    query: SelectQueryBuilder<GroupPermissions>,
    resourcesList?: ResourcesItem[]
  ) {
    query
      .leftJoin('granularPermissions.appsGroupPermissions', 'appsGroupPermissions')
      .leftJoin('appsGroupPermissions.groupApps', 'groupApps')
      .addSelect([
        'appsGroupPermissions.id',
        'groupApps.id',
        'groupApps.appId',
        'appsGroupPermissions.canEdit',
        'appsGroupPermissions.canView',
        'appsGroupPermissions.hideFromDashboard',
        'appsGroupPermissions.appType',
        'appsGroupPermissions.canAccessDevelopment',
        'appsGroupPermissions.canAccessStaging',
        'appsGroupPermissions.canAccessProduction',
        'appsGroupPermissions.canAccessReleased',
      ]);

    const resourceIdList = Array.from(
      new Set(resourcesList?.filter((item) => item?.resourceId).map((item) => item.resourceId))
    );

    if (resourceIdList?.length) {
      query.andWhere(
        new Brackets((qb) => {
          resourceIdList.forEach((resourceId, index) => {
            if (index === 0) {
              const { conditions, params } = this.getAppTypeConditions(resourcesList);

              // Combine conditions with OR if multiple types are present
              const typeCondition = conditions.length > 1 ? `(${conditions.join(' OR ')})` : conditions[0];

              qb.where(`(${typeCondition}) AND groupApps.appId = :resourceId`, {
                resourceId,
                ...params,
              })
                .orWhere('granularPermissions.isAll = true')
                .orWhere('groupApps.id IS NULL');
            } else {
              qb.orWhere('groupApps.appId = :resourceId', { resourceId });
            }
          });
        })
      );
    }
  }

  getUserPermissionsQuery(
    userId: string,
    resourcePermissionObject: ResourcePermissionQueryObject,
    manager: EntityManager
  ): SelectQueryBuilder<GroupPermissions> {
    const { organizationId, resources } = resourcePermissionObject;
    const query = manager
      .createQueryBuilder(GroupPermissions, 'groupPermissions')
      .innerJoin('groupPermissions.groupUsers', 'groupUsers', 'groupUsers.userId = :userId', {
        userId,
      })
      .where('groupPermissions.organizationId = :organizationId', {
        organizationId,
      });

    if (resources?.length) {
      query
        .leftJoin('groupPermissions.groupGranularPermissions', 'granularPermissions')
        .addSelect(['granularPermissions.id', 'granularPermissions.isAll', 'granularPermissions.type']);
    }

    if (resources?.length) {
      const appsAndWorkflowResourcesList = resources.filter(
        (item) =>
          item.resource === MODULES.APP || item.resource === MODULES.WORKFLOWS || item.resource === MODULES.MODULES
      );
      const dataSourcesResourcesList = resources.filter((item) => item.resource === MODULES.GLOBAL_DATA_SOURCE);
      if (resources.some((item) => item.resource === MODULES.TOOLJET_DATABASE)) {
        this.addTooljetDbPermissionsToQuery(query);
      }
      // const foldersResourcesList = resources.filter((item) => item.resource === MODULES.FOLDER);

      if (appsAndWorkflowResourcesList?.length) {
        this.addAppsAndWorkflowPermissionsTOQuery(query, appsAndWorkflowResourcesList);
      }
      if (dataSourcesResourcesList?.length) {
        this.addDataSourcesPermissionsTOQuery(query, dataSourcesResourcesList);
      }
      // if (foldersResourcesList?.length) { // TODO: get folder granular permissions by default.
      this.addFolderPermissionsToQuery(query);
      // }
    }

    return query;
  }

  private addTooljetDbPermissionsToQuery(query: SelectQueryBuilder<GroupPermissions>) {
    query
      .leftJoin('granularPermissions.tooljetDbTablesGroupPermission', 'tooljetDbTablesGroupPermission')
      .leftJoin('tooljetDbTablesGroupPermission.groupTooljetDbTables', 'groupTooljetDbTables')
      .addSelect([
        'tooljetDbTablesGroupPermission.id',
        'tooljetDbTablesGroupPermission.canEdit',
        'tooljetDbTablesGroupPermission.canUse',
        'tooljetDbTablesGroupPermission.canRunQuery',
        'groupTooljetDbTables.id',
        'groupTooljetDbTables.tableId',
      ]);
  }

  async createUserTooljetDbPermissions(
    granularPermissions: GranularPermissions[],
    user: User,
    organizationId: string,
    manager: EntityManager,
    isEndUser = false
  ): Promise<UserTooljetDbPermissions> {
    // Creator rights follow the current role, so a demoted builder loses them and gets them back on promotion.
    const ownedTables = isEndUser
      ? []
      : await manager.find(InternalTable, {
          where: { createdBy: user.id, organizationId },
          select: ['id'],
        });
    return resolveTooljetDbPermissions(
      granularPermissions,
      ownedTables.map((table) => table.id)
    );
  }

  private addFolderPermissionsToQuery(query: SelectQueryBuilder<GroupPermissions>) {
    query
      .leftJoin('granularPermissions.foldersGroupPermissions', 'foldersGroupPermissions')
      .leftJoin('foldersGroupPermissions.groupFolders', 'groupFolders')
      .addSelect([
        'foldersGroupPermissions.id',
        'foldersGroupPermissions.canEditFolder',
        'foldersGroupPermissions.canEditApps',
        'foldersGroupPermissions.canViewApps',
        'groupFolders.id',
        'groupFolders.folderId',
      ]);
  }

  private addDataSourcesPermissionsTOQuery(
    query: SelectQueryBuilder<GroupPermissions>,
    dataSourcesList?: ResourcesItem[]
  ) {
    query
      .leftJoin('granularPermissions.dataSourcesGroupPermission', 'dataSourcesGroupPermission')
      .leftJoin('dataSourcesGroupPermission.groupDataSources', 'groupDataSources')
      .addSelect([
        'dataSourcesGroupPermission.id',
        'groupDataSources.id',
        'groupDataSources.dataSourceId',
        'dataSourcesGroupPermission.canConfigure',
        'dataSourcesGroupPermission.canUse',
      ]);

    const dataSourcesIdList = Array.from(
      new Set(dataSourcesList?.filter((item) => item?.resourceId).map((item) => item.resourceId))
    );

    if (dataSourcesIdList?.length) {
      query.andWhere(
        new Brackets((qb) => {
          dataSourcesIdList.forEach((dataSourceId, index) => {
            if (index === 0) {
              qb.where('groupDataSources.dataSourceId = :dataSourceId', {
                dataSourceId,
              })
                .orWhere('granularPermissions.isAll = true')
                .orWhere('groupDataSources.id IS NULL');
            } else {
              qb.orWhere('groupDataSources.dataSourceId = :dataSourceId', {
                dataSourceId,
              });
            }
          });
        })
      );
    }
  }

  async createUserAppsPermissions(
    appsGranularPermissions: GranularPermissions[],
    foldersGranularPermissions: GranularPermissions[],
    user: User,
    manager: EntityManager,
    appType: APP_TYPES = APP_TYPES.FRONT_END,
    ownerGetsViewAccess = false
  ): Promise<UserAppsPermissions> {
    const appsOwnedByUser = await dbTransactionWrap(async (manager: EntityManager) => {
      return await manager.find(AppBase, {
        where: { userId: user.id, organizationId: user.organizationId, type: appType },
      });
    }, manager);

    const userAppsPermissions = this.buildUserAppsPermissions(
      appsGranularPermissions,
      appsOwnedByUser.map((app) => app.id),
      ownerGetsViewAccess
    );

    // Resolve folder-level permissions (owned folders + granular folder permissions) into app IDs.
    // Folders are environment-agnostic: any folder-derived access — edit or view — grants full
    // environment access (see the grant loop below). editableFolderDerivedAppIds and
    // viewableFolderDerivedAppIds are still tracked separately because they also drive
    // editableAppsId/viewableAppsId (app management UI), which does distinguish edit vs. view.
    {
      const manager = getConnectionInstance().manager;
      const editableFolderDerivedAppIds = new Set<string>();
      const viewableFolderDerivedAppIds = new Set<string>();

      // 1. Apps in folders owned (created) by this user → always editable
      if (!userAppsPermissions.isAllEditable) {
        // DISTINCT in SQL — folder_apps replicated per branch; avoids hydrate-then-JS-dedupe
        const ownedFolderApps = await manager
          .createQueryBuilder(FolderApp, 'folderApp')
          .innerJoin('folderApp.folder', 'folder')
          .where('folder.createdBy = :userId', { userId: user.id })
          .andWhere('folder.organizationId = :orgId', {
            orgId: user.organizationId,
          })
          .andWhere('folder.type = :type', { type: appType })
          .select('folderApp.appId', 'appId')
          .distinct(true)
          .getRawMany();

        const ownedFolderAppIds = ownedFolderApps.map((row) => row.appId);
        userAppsPermissions.editableAppsId = Array.from(
          new Set([...userAppsPermissions.editableAppsId, ...ownedFolderAppIds])
        );
        ownedFolderAppIds.forEach((id) => editableFolderDerivedAppIds.add(id));
      }

      // 2. Apps in folders the user has explicit granular folder permissions on
      const editableFolderIds: string[] = [];
      const viewableFolderIds: string[] = [];
      let allFoldersEditable = false;
      let allFoldersViewable = false;

      for (const permission of foldersGranularPermissions) {
        const folderPermission = permission?.foldersGroupPermissions;
        if (!folderPermission) continue;

        if (permission.isAll) {
          if (folderPermission.canEditApps || folderPermission.canEditFolder) {
            allFoldersEditable = true;
          }
          if (folderPermission.canViewApps) {
            allFoldersViewable = true;
          }
          continue;
        }

        const folderIds = folderPermission.groupFolders?.map((gf) => gf.folderId) ?? [];
        if (folderPermission.canEditApps || folderPermission.canEditFolder) {
          editableFolderIds.push(...folderIds);
        }
        if (folderPermission.canViewApps) {
          viewableFolderIds.push(...folderIds);
        }
      }

      if (allFoldersEditable || allFoldersViewable) {
        const allFolderApps = await manager
          .createQueryBuilder(FolderApp, 'folderApp')
          .innerJoin('folderApp.folder', 'folder')
          .where('folder.organizationId = :orgId', {
            orgId: user.organizationId,
          })
          .andWhere('folder.type = :type', { type: appType })
          .select('folderApp.appId', 'appId')
          .distinct(true)
          .getRawMany();
        const allFolderAppIds = allFolderApps.map((row) => row.appId);

        if (allFoldersEditable) {
          if (!userAppsPermissions.isAllEditable) {
            userAppsPermissions.editableAppsId = Array.from(
              new Set([...userAppsPermissions.editableAppsId, ...allFolderAppIds])
            );
          }
          allFolderAppIds.forEach((id) => editableFolderDerivedAppIds.add(id));
        }
        if (allFoldersViewable) {
          if (!userAppsPermissions.isAllViewable) {
            userAppsPermissions.viewableAppsId = Array.from(
              new Set([...userAppsPermissions.viewableAppsId, ...allFolderAppIds])
            );
          }
          allFolderAppIds.forEach((id) => viewableFolderDerivedAppIds.add(id));
        }
      }

      // Resolve editable folder IDs → app IDs
      if (editableFolderIds.length) {
        const folderApps = await manager
          .createQueryBuilder(FolderApp, 'folderApp')
          .where('folderApp.folderId IN (:...folderIds)', {
            folderIds: editableFolderIds,
          })
          .select('folderApp.appId', 'appId')
          .distinct(true)
          .getRawMany();
        const folderAppIds = folderApps.map((row) => row.appId);

        userAppsPermissions.editableAppsId = Array.from(
          new Set([...userAppsPermissions.editableAppsId, ...folderAppIds])
        );

        folderAppIds.forEach((id) => editableFolderDerivedAppIds.add(id));
      }

      // Resolve viewable folder IDs → app IDs
      if (viewableFolderIds.length) {
        const folderApps = await manager
          .createQueryBuilder(FolderApp, 'folderApp')
          .where('folderApp.folderId IN (:...folderIds)', {
            folderIds: viewableFolderIds,
          })
          .select('folderApp.appId', 'appId')
          .distinct(true)
          .getRawMany();
        const folderAppIds = folderApps.map((row) => row.appId);

        userAppsPermissions.viewableAppsId = Array.from(
          new Set([...userAppsPermissions.viewableAppsId, ...folderAppIds])
        );

        folderAppIds.forEach((id) => viewableFolderDerivedAppIds.add(id));
      }

      // Folders are environment-agnostic: any folder-derived access — edit or view — grants
      // full environment access. This only ever widens access, never narrows an explicit grant.
      for (const appId of new Set([...editableFolderDerivedAppIds, ...viewableFolderDerivedAppIds])) {
        userAppsPermissions.appSpecificEnvironmentAccess![appId] = {
          development: true,
          staging: true,
          production: true,
          released: true,
        };
      }
    }

    return userAppsPermissions;
  }

  private buildUserAppsPermissions(
    appsGranularPermissions: GranularPermissions[],
    ownedAppsId: string[] = [],
    ownerGetsViewAccess = false
  ): UserAppsPermissions {
    const userAppsPermissions: UserAppsPermissions = {
      editableAppsId: [],
      isAllEditable: false,
      viewableAppsId: [],
      isAllViewable: false,
      hiddenAppsId: [],
      hideAll: false,
      ownedAppsId: [],
      environmentAccess: {
        development: false,
        staging: false,
        production: false,
        released: false,
      },
      appSpecificEnvironmentAccess: {},
    };

    const defaultGroupPermissions = appsGranularPermissions.filter((p) => p.isAll === true);
    const customGroupPermissions = appsGranularPermissions.filter((p) => p.isAll === false);

    defaultGroupPermissions.forEach((permission) => {
      const appsPermission = permission?.appsGroupPermissions;
      if (!appsPermission) {
        return;
      }

      userAppsPermissions.isAllEditable = userAppsPermissions.isAllEditable || appsPermission.canEdit;
      userAppsPermissions.isAllViewable = userAppsPermissions.isAllViewable || appsPermission.canView;
      userAppsPermissions.hideAll = userAppsPermissions.hideAll || appsPermission.hideFromDashboard;

      // Merge default environment permissions (UNION logic - OR)
      if (!userAppsPermissions.environmentAccess) {
        userAppsPermissions.environmentAccess = {
          development: false,
          staging: false,
          production: false,
          released: false,
        };
      }
      userAppsPermissions.environmentAccess.development ||= appsPermission.canAccessDevelopment ?? false;
      userAppsPermissions.environmentAccess.staging ||= appsPermission.canAccessStaging ?? false;
      userAppsPermissions.environmentAccess.production ||= appsPermission.canAccessProduction ?? false;
      userAppsPermissions.environmentAccess.released ||= appsPermission.canAccessReleased ?? false;
    });

    customGroupPermissions.forEach((permission) => {
      const appsPermission = permission?.appsGroupPermissions;
      const groupApps = appsPermission?.groupApps ? appsPermission.groupApps.map((item) => item.appId) : [];

      if (!appsPermission || !groupApps.length) {
        return;
      }

      if (appsPermission.canEdit) {
        userAppsPermissions.editableAppsId = Array.from(new Set([...userAppsPermissions.editableAppsId, ...groupApps]));
      }
      if (appsPermission.canView) {
        userAppsPermissions.viewableAppsId = Array.from(new Set([...userAppsPermissions.viewableAppsId, ...groupApps]));
      }
      if (appsPermission.hideFromDashboard) {
        userAppsPermissions.hiddenAppsId = Array.from(new Set([...userAppsPermissions.hiddenAppsId, ...groupApps]));
      }

      for (const appId of groupApps) {
        const isNewApp = !userAppsPermissions.appSpecificEnvironmentAccess![appId];

        if (isNewApp) {
          userAppsPermissions.appSpecificEnvironmentAccess![appId] = {
            development: false,
            staging: false,
            production: false,
            released: false,
          };
        }

        const existing = userAppsPermissions.appSpecificEnvironmentAccess![appId];
        existing.development ||= appsPermission.canAccessDevelopment ?? false;
        existing.staging ||= appsPermission.canAccessStaging ?? false;
        existing.production ||= appsPermission.canAccessProduction ?? false;
        existing.released ||= appsPermission.canAccessReleased ?? false;
      }
    });

    userAppsPermissions.ownedAppsId = ownedAppsId;
    userAppsPermissions.editableAppsId = Array.from(new Set([...userAppsPermissions.editableAppsId, ...ownedAppsId]));
    // Modules: the creator irrevocably gets Build-with (view) in addition to Edit.
    if (ownerGetsViewAccess) {
      userAppsPermissions.viewableAppsId = Array.from(new Set([...userAppsPermissions.viewableAppsId, ...ownedAppsId]));
    }

    return userAppsPermissions;
  }

  /**
   * Resolves a user's MODULE permissions. Reuses the apps resolution path keyed to
   * app_type='module', and unions modules the user owns into both editable and viewable
   * sets so the creator always retains Edit + Build-with regardless of group membership.
   */
  async createUserModulesPermissions(
    moduleGranularPermissions: GranularPermissions[],
    moduleFolderGranularPermissions: GranularPermissions[],
    user: User,
    manager: EntityManager
  ): Promise<UserAppsPermissions> {
    return this.createUserAppsPermissions(
      moduleGranularPermissions,
      moduleFolderGranularPermissions,
      user,
      manager,
      APP_TYPES.MODULE,
      true
    );
  }

  async isBuilder(user: User): Promise<boolean> {
    return USER_ROLE.BUILDER === (await this.roleRepository.getUserRole(user.id, user.organizationId))?.name;
  }

  static canAccessAppInEnvironment(
    permissions: UserAppsPermissions,
    appId: string,
    environment: keyof EnvironmentPermissionSet
  ): boolean {
    // Merge app-specific and default permissions using UNION (OR) logic
    // User gets combined permissions from both custom groups (app-specific) AND default groups
    const appSpecificAccess = permissions.appSpecificEnvironmentAccess?.[appId]?.[environment] ?? false;
    const defaultAccess = permissions.environmentAccess?.[environment] ?? false;

    return appSpecificAccess || defaultAccess;
  }
}
