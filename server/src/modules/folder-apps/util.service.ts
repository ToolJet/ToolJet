import { Folder } from '@entities/folder.entity';
import { User } from '@entities/user.entity';
import { ForbiddenException, Injectable } from '@nestjs/common';
import { EntityManager, Equal, In, IsNull, Or, SelectQueryBuilder } from 'typeorm';
import { IFolderAppsUtilService } from './interfaces/IUtilService';
import { AppBase } from '@entities/app_base.entity';
import { App } from '@entities/app.entity';
import { dbTransactionWrap, getConnectionInstance } from '@helpers/database.helper';
import { onBranch, singleAppVersionOnBranch } from '@helpers/branch_scope.helper';
import { FolderApp } from '@entities/folder_app.entity';
import { MODULES } from '@modules/app/constants/modules';
import { UserAppsPermissions, UserWorkflowPermissions } from '@modules/ability/types';
import { AbilityService } from '@modules/ability/interfaces/IService';
import { APP_TYPES } from '@modules/apps/constants';
import { AppVersionType } from '@entities/app_version.entity';

// Permission resource that gates each app type's visibility. Mirrors
// getResourceTypefromAppType in folder-apps/service.ts — keep both in sync.
export function getPermissionResourceForAppType(type: APP_TYPES): MODULES {
  switch (type) {
    case APP_TYPES.WORKFLOW:
      return MODULES.WORKFLOWS;
    case APP_TYPES.MODULE:
      return MODULES.MODULES;
    default:
      return MODULES.APP;
  }
}

export function applyAppPermissionFilter(
  query: SelectQueryBuilder<FolderApp>,
  userAppPermissions: UserAppsPermissions
): void {
  // No resolved app permissions → user can see nothing.
  if (!userAppPermissions) {
    query.andWhere('1=0');
    return;
  }
  const {
    isAllEditable,
    isAllViewable,
    hideAll,
    hiddenAppsId = [],
    editableAppsId = [],
    viewableAppsId = [],
  } = userAppPermissions;
  if (isAllEditable) return;

  const hiddenNonEditable = hiddenAppsId.filter((id) => !editableAppsId.includes(id));
  const explicitVisibleApps = Array.from(new Set([...editableAppsId, ...viewableAppsId]));
  const viewableApps = hideAll
    ? [null, ...explicitVisibleApps]
    : [
        null,
        ...Array.from(new Set([...editableAppsId, ...viewableAppsId.filter((id) => !hiddenNonEditable.includes(id))])),
      ];

  if (!isAllViewable) {
    query.andWhere('folder_apps.appId IN (:...viewableApps)', { viewableApps });
    return;
  }
  if (!hideAll && hiddenNonEditable.length > 0) {
    query.andWhere('folder_apps.appId NOT IN (:...hiddenApps)', { hiddenApps: hiddenNonEditable });
    return;
  }
  if (hideAll) {
    if (explicitVisibleApps.length > 0) {
      query.andWhere('folder_apps.appId IN (:...viewableApps)', { viewableApps });
    } else {
      query.andWhere('1=0');
    }
  }
}

@Injectable()
export class FolderAppsUtilService implements IFolderAppsUtilService {
  constructor(protected readonly abilityService: AbilityService) {}

  async findFolderAppsForFolders(
    folderIds: string[],
    userAppPermissions: UserAppsPermissions | UserWorkflowPermissions,
    manager: EntityManager,
    _type: APP_TYPES = APP_TYPES.FRONT_END,
    searchKey?: string,
    branchId?: string
  ): Promise<FolderApp[]> {
    if (folderIds.length === 0) return [];

    const query = this.buildFolderAppsQuery(manager, folderIds, searchKey, branchId);
    applyAppPermissionFilter(query, userAppPermissions as UserAppsPermissions);
    return query.getMany();
  }

  protected buildFolderAppsQuery(
    manager: EntityManager,
    folderIds: string[],
    searchKey?: string,
    branchId?: string
  ): SelectQueryBuilder<FolderApp> {
    // Non-git orgs (and workflows) store folder_apps with branch_id = NULL. SQL `col = NULL`
    // is never true, so the null case must use `IS NULL` or the rows silently disappear.
    const query = manager
      .createQueryBuilder(FolderApp, 'folder_apps')
      .leftJoin('apps', 'app_search', 'folder_apps.app_id = app_search.id')
      .where(
        branchId
          ? `folder_apps.folderId IN (:...folderIds) AND ${onBranch('folder_apps.branch_id', 'branchId')}`
          : 'folder_apps.folderId IN (:...folderIds) AND folder_apps.branchId IS NULL',
        branchId ? { folderIds, branchId } : { folderIds }
      );

    if (branchId) {
      query.leftJoin(
        'app_versions',
        'av_search',
        `av_search.app_id = app_search.id AND ${onBranch('av_search.branch_id', 'searchBranchId')}`,
        { searchBranchId: branchId }
      );
      // Branch creation copies every membership, including apps that never reach the branch;
      // count only apps on it, as the folder's app list does.
      query.andWhere(
        `EXISTS (SELECT 1 FROM app_versions av_on_branch WHERE av_on_branch.app_id = folder_apps.app_id AND ${onBranch(
          'av_on_branch.branch_id',
          'searchBranchId'
        )})`
      );
    } else {
      query.leftJoin(
        'app_versions',
        'av_search',
        'av_search.app_id = app_search.id AND av_search.branch_id IS NULL AND av_search.version_type = :versionType',
        { versionType: AppVersionType.VERSION }
      );
    }

    if (searchKey) {
      if (branchId) {
        query.andWhere('LOWER(av_search.app_name) LIKE :searchKey', {
          searchKey: `%${searchKey && searchKey.toLowerCase()}%`,
        });
      } else {
        query.andWhere(
          `EXISTS (SELECT 1 FROM app_versions av_s WHERE av_s.app_id = app_search.id AND LOWER(av_s.app_name) LIKE :searchKey)`,
          { searchKey: `%${searchKey && searchKey.toLowerCase()}%` }
        );
      }
    }
    return query;
  }

  protected getBaseAppsQuery(
    manager: EntityManager,
    searchKey?: string,
    branchId?: string
  ): SelectQueryBuilder<AppBase> {
    const query = manager
      .createQueryBuilder(AppBase, 'apps')
      .innerJoin('apps.user', 'user')
      .addSelect(['user.firstName', 'user.lastName']);

    if (branchId) {
      // App must exist in app_versions on this branch — INNER JOIN enforces that. One version row per app,
      // or take/skip pages by version row and the page sizes, repeats and last page come out wrong.
      query.innerJoinAndSelect('apps.appVersions', 'appVersions', singleAppVersionOnBranch(), { branchId });
    }

    if (searchKey) {
      if (branchId) {
        // Match against the branched app_versions.app_name (this branch's row,
        // enforced by the INNER JOIN above).
        query.andWhere('LOWER(appVersions.app_name) LIKE :searchKey', {
          searchKey: `%${searchKey.toLowerCase()}%`,
        });
      } else {
        // gitsync off: match against any app_version's app_name — every type,
        // including workflows, carries identical metadata across its version rows.
        query.andWhere(
          `EXISTS (SELECT 1 FROM app_versions av_s WHERE av_s.app_id = apps.id AND LOWER(av_s.app_name) LIKE :searchKey)`,
          { searchKey: `%${searchKey.toLowerCase()}%` }
        );
      }
    }

    return query;
  }

  async getAppsFor(
    user: User,
    folder: Folder,
    page: number,
    searchKey: string,
    type: APP_TYPES,
    branchId?: string
  ): Promise<{
    viewableApps: AppBase[];
    totalCount: number;
  }> {
    // Read-only — no txn needed.
    const manager = getConnectionInstance().manager;
    // Non-git orgs store folder_apps with branch_id = NULL; `branch_id = NULL` never matches,
    // so the null case must use `IS NULL` or the folder appears empty.
    const folderAppsQuery = manager
      .createQueryBuilder(FolderApp, 'folderApp')
      .innerJoin(
        'folderApp.app',
        'app',
        branchId
          ? `folderApp.folderId = :id AND ${onBranch('folderApp.branch_id', 'branchId')}`
          : 'folderApp.folderId = :id AND folderApp.branch_id IS NULL',
        branchId ? { id: folder.id, branchId } : { id: folder.id }
      );

    if (branchId) {
      // INNER JOIN — folder apps are kept only if they have an app_versions row on
      // this branch. Apps not present on the branch are dropped here.
      folderAppsQuery.innerJoin(
        'app_versions',
        'av_folder',
        `av_folder.app_id = app.id AND ${onBranch('av_folder.branch_id', 'folderBranchId')}`,
        { folderBranchId: branchId }
      );
    }

    // Only apply the name filter when the caller actually typed something.
    // Empty `searchKey` becomes `LIKE '%%'`, which evaluates to NULL (not true)
    // against rows where av_folder.app_name IS NULL and drops them.
    const hasSearch = !!(searchKey && searchKey.trim());
    if (hasSearch) {
      folderAppsQuery.where(
        branchId
          ? // Match against the branched app_versions.app_name (un-backfilled or
            // pull-created rows fall back to nothing — same as before).
            'LOWER(av_folder.app_name) LIKE :name'
          : // gitsync off: match any app_version's name — every type, including
            // workflows, carries identical metadata across its version rows.
            `EXISTS (SELECT 1 FROM app_versions av_n WHERE av_n.app_id = app.id AND LOWER(av_n.app_name) LIKE :name)`,
        { name: `%${searchKey.toLowerCase()}%` }
      );
    }

    const folderApps = await folderAppsQuery.getMany();

    // Modules resolve via their own MODULES.MODULES bucket (folder-level module grants
    // live there, not under MODULES.APP) — same mapping as getResourceTypefromAppType
    // in folder-apps/service.ts. Requesting MODULES.APP unconditionally left module
    // folder-only permissions unresolved, hiding modules the "all modules" list showed.
    const resourceType = getPermissionResourceForAppType(type);
    const userPermission = await this.abilityService.resourceActionsPermission(user, {
      resources: [{ resource: resourceType }],
      organizationId: user.organizationId,
    });
    const userAppPermissions = userPermission?.[resourceType];

    const folderAppIds = folderApps.map((folderApp) => folderApp.appId);
    if (folderAppIds.length == 0) {
      return {
        viewableApps: [],
        totalCount: 0,
      };
    }

    const viewableAppsInFolder = this.getBaseAppsQuery(manager, searchKey, branchId);
    this.addViewableFrontendFilter(viewableAppsInFolder, folderAppIds, userAppPermissions);

    // Branch presence is already enforced by the INNER JOIN in getBaseAppsQuery
    // (appVersions.branchId = :branchId). No secondary filter needed.

    // Listing order — mirrors AppsUtilService. Stubs sink to the bottom; among
    // non-stubs, last-edited first.
    //   - branchId → appVersions.isStub ASC, then appVersions.updatedAt DESC.
    //     The `appVersions` join is added by getBaseAppsQuery when branchId is set.
    //   - no branchId → fall back to apps.updatedAt (stubs are a pull-flow artifact
    //     and don't exist in non-git workspaces).
    if (branchId) {
      viewableAppsInFolder
        .orderBy('appVersions.isStub', 'ASC')
        .addOrderBy('appVersions.updatedAt', 'DESC')
        .addOrderBy('apps.createdAt', 'DESC');
    } else {
      viewableAppsInFolder.orderBy('apps.updatedAt', 'DESC').addOrderBy('apps.createdAt', 'DESC');
    }

    // Clone before paginating so the paginated getMany and the full-count getCount
    // operate on independent builders. The clone inherits the ordering set above.
    const paginatedQuery = viewableAppsInFolder.clone();
    if (page !== 0) {
      paginatedQuery.take(9).skip(9 * (page - 1));
    }

    const [viewableApps, totalCount] = await Promise.all([paginatedQuery.getMany(), viewableAppsInFolder.getCount()]);

    return {
      viewableApps,
      totalCount,
    };
  }

  // matchNullAsDefaultBranch: branchId was resolved from the org's default branch rather than
  // passed explicitly, so also match legacy branch_id=NULL rows for this app — they predate
  // branch_id being mandatory and would otherwise look like a different row.
  private buildBranchFilter(branchId?: string, matchNullAsDefaultBranch = false) {
    if (!branchId) return { branchId: IsNull() };
    return { branchId: matchNullAsDefaultBranch ? Or(Equal(branchId), IsNull()) : branchId };
  }

  // Defense in depth: when the caller's workspace is known (controller path, threaded from the
  // service), every target app must belong to it. folder_apps has no organization_id and the
  // create/bulkCreate sinks move a binding by app_id alone, so without this an un-guarded caller
  // could bind or hijack another workspace's app. Internal git-sync / branch callers pass no
  // organizationId and keep the original, unscoped behavior.
  private async assertAppsInOrganization(
    manager: EntityManager,
    appIds: string[],
    organizationId: string
  ): Promise<void> {
    const uniqueIds = Array.from(new Set(appIds));
    const inOrgCount = await manager.count(App, { where: { id: In(uniqueIds), organizationId } });
    if (inOrgCount !== uniqueIds.length) {
      throw new ForbiddenException('One or more apps do not belong to the organization');
    }
  }

  // Subset of appIds already bound to folderId on this branch. Lets the HTTP path reject a no-op
  // add; create()/bulkCreate() stay idempotent because git-sync pull re-runs them.
  async findAppIdsInFolder(
    folderId: string,
    appIds: string[],
    branchId?: string,
    matchNullAsDefaultBranch = false
  ): Promise<string[]> {
    const rows = await getConnectionInstance().manager.find(FolderApp, {
      where: { folderId, appId: In(appIds), ...this.buildBranchFilter(branchId, matchNullAsDefaultBranch) },
    });
    return rows.map((r) => r.appId);
  }

  async bulkCreate(
    folderId: string,
    appIds: string[],
    branchId?: string,
    matchNullAsDefaultBranch = false,
    organizationId?: string
  ): Promise<FolderApp[]> {
    return dbTransactionWrap(async (manager: EntityManager) => {
      if (organizationId) await this.assertAppsInOrganization(manager, appIds, organizationId);
      const branchFilter = this.buildBranchFilter(branchId, matchNullAsDefaultBranch);
      const existing = await manager.find(FolderApp, { where: { appId: In(appIds), ...branchFilter } });
      const alreadyInFolder = new Set(existing.filter((fa) => fa.folderId === folderId).map((fa) => fa.appId));
      const toRemove = existing.filter((fa) => fa.folderId !== folderId);

      if (toRemove.length > 0) {
        await manager.delete(FolderApp, { id: In(toRemove.map((fa) => fa.id)) });
      }

      // Set de-dupes repeated ids in the request; otherwise two identical rows hit the unique index.
      const toCreate = Array.from(new Set(appIds)).filter((id) => !alreadyInFolder.has(id));
      if (toCreate.length === 0) return [];

      const newFolderApps = toCreate.map((appId) =>
        manager.create(FolderApp, { folderId, appId, branchId: branchId || null })
      );
      return manager.save(FolderApp, newFolderApps);
    });
  }

  async bulkRemove(appIds: string[], branchId: string): Promise<void> {
    await dbTransactionWrap((manager: EntityManager) => manager.delete(FolderApp, { appId: In(appIds), branchId }));
  }

  async create(
    folderId: string,
    appId: string,
    branchId?: string,
    matchNullAsDefaultBranch = false,
    organizationId?: string
  ): Promise<FolderApp> {
    return dbTransactionWrap(async (manager: EntityManager) => {
      if (organizationId) await this.assertAppsInOrganization(manager, [appId], organizationId);
      const branchFilter = this.buildBranchFilter(branchId, matchNullAsDefaultBranch);
      const existingFolderApp = await manager.findOne(FolderApp, {
        where: { appId, ...branchFilter },
      });

      // idempotent: git-sync pull paths call create() repeatedly on re-pull
      if (existingFolderApp?.folderId === folderId) return existingFolderApp;
      // app is in a different folder on this branch — move it
      if (existingFolderApp) await manager.delete(FolderApp, { id: existingFolderApp.id });

      const newFolderApp = manager.create(FolderApp, {
        folderId,
        appId,
        branchId: branchId || null,
      });
      return await manager.save(FolderApp, newFolderApp);
    });
  }

  protected addViewableFrontendFilter(
    query: SelectQueryBuilder<AppBase>,
    folderAppIds: string[],
    userAppPermissions: UserAppsPermissions
  ): SelectQueryBuilder<AppBase> {
    // No resolved app permissions → user can see nothing.
    if (!userAppPermissions) {
      query.andWhere('1=0');
      return query;
    }
    const {
      isAllEditable,
      isAllViewable,
      hideAll,
      hiddenAppsId = [],
      editableAppsId = [],
      viewableAppsId = [],
    } = userAppPermissions;

    const hiddenNonEditable = hiddenAppsId.filter((id) => !editableAppsId.includes(id));

    const explicitVisibleApps = Array.from(new Set([...editableAppsId, ...viewableAppsId]));

    const viewableAppsTotal = isAllEditable
      ? [null, ...folderAppIds]
      : hideAll
        ? [null, ...explicitVisibleApps] // key fix: include folder-derived viewable IDs
        : isAllViewable
          ? [null, ...folderAppIds].filter((id) => !hiddenNonEditable.includes(id))
          : [
              null,
              ...Array.from(
                new Set([...editableAppsId, ...viewableAppsId.filter((id) => !hiddenNonEditable.includes(id))])
              ),
            ];

    // Keep only apps in this folder
    const viewableAppIds = [null, ...viewableAppsTotal.filter((id) => folderAppIds.includes(id))];

    // andWhere — `.where()` would reset the WHERE buffer and drop the search predicate
    // added by getBaseAppsQuery. Stacking lets folder visibility filter on top of search.
    query.andWhere('apps.id IN (:...viewableAppIds)', {
      viewableAppIds,
    });

    return query;
  }
}
