import { Injectable } from '@nestjs/common';
import { ResourcePermissionQueryObject, ResourcesItem, UserAppsPermissions, EnvironmentPermissionSet } from './types';
import { Brackets, EntityManager, SelectQueryBuilder } from 'typeorm';
import { GroupPermissions } from '@entities/group_permissions.entity';
import { GroupApps } from '@entities/group_apps.entity';
import { MODULES } from '@modules/app/constants/modules';
import { GranularPermissions } from '@entities/granular_permissions.entity';
import { AppBase } from '@entities/app_base.entity';
import { FolderApp } from '@entities/folder_app.entity';
import { User } from '@entities/user.entity';
import { dbTransactionWrap, getConnectionInstance } from '@helpers/database.helper';
import { USER_ROLE } from '@modules/group-permissions/constants';
import { RESOURCE_TO_APP_TYPE_MAP } from './constants';
import { RolesRepository } from '@modules/roles/repository';
import { APP_TYPES } from '@modules/apps/constants';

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
    resourcesList: ResourcesItem[],
    aggregateApps: boolean
  ) {
    query
      .leftJoin('granularPermissions.appsGroupPermissions', 'appsGroupPermissions')
      .leftJoin('appsGroupPermissions.groupApps', 'groupApps')
      .addSelect([
        'appsGroupPermissions.id',
        ...(aggregateApps ? [] : ['groupApps.id', 'groupApps.appId']),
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
    manager: EntityManager,
    aggregateApps = false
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
      // const foldersResourcesList = resources.filter((item) => item.resource === MODULES.FOLDER);

      if (appsAndWorkflowResourcesList?.length) {
        this.addAppsAndWorkflowPermissionsTOQuery(query, appsAndWorkflowResourcesList, aggregateApps);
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

  // A list needs all links, but repeating the entire group and its grants for each link
  // makes TypeORM hydrate thousands of identical rows. Keep folder rows and groups with no links.
  async getListPermissions(userId: string, scope: ResourcePermissionQueryObject, manager: EntityManager) {
    const { entities, raw } = await this.getUserPermissionsQuery(userId, scope, manager, true)
      .addSelect('appsGroupPermissions.id', 'grant_id')
      .addSelect(
        `json_agg(json_build_object('id', groupApps.id, 'appId', groupApps.appId))
          FILTER (WHERE groupApps.id IS NOT NULL)`,
        'app_links'
      )
      .groupBy(
        'groupPermissions.id, granularPermissions.id, appsGroupPermissions.id, foldersGroupPermissions.id, groupFolders.id'
      )
      .getRawAndEntities<{ grant_id: string; app_links: GroupApps[] | null }>();
    const links = new Map(raw.map((row) => [row.grant_id, row.app_links]));
    for (const group of entities) {
      for (const granular of group.groupGranularPermissions) {
        const grant = granular.appsGroupPermissions;
        if (grant) grant.groupApps = links.get(grant.id) ?? [];
      }
    }
    return entities;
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
      return manager
        .createQueryBuilder(AppBase, 'owned')
        .select('owned.id', 'id')
        .where({ userId: user.id, organizationId: user.organizationId, type: appType })
        .getRawMany<{ id: string }>();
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
