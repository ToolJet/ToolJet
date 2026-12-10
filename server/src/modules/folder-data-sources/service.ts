import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { decamelizeKeys } from 'humps';
import { In } from 'typeorm';
import { FolderDataSource } from '@entities/folder_data_source.entity';
import { Folder } from '@entities/folder.entity';
import { DataSource as DataSourceEntity } from '@entities/data_source.entity';
import { WorkspaceBranch } from '@entities/workspace_branch.entity';
import { User } from '@entities/user.entity';
import { FolderDataSourcesUtilService } from './util.service';
import { IFolderDataSourcesService } from './interfaces/IService';
import { GitSyncConfigsUtilService } from '@modules/git-sync-configs/util.service';
import { FoldersUtilService } from '@modules/folders/util.service';
import { AbilityService } from '@modules/ability/interfaces/IService';
import { MODULES } from '@modules/app/constants/modules';
import { UserFolderPermissions, UserPermissions } from '@modules/ability/types';
import { DATA_SOURCE_FOLDER_TYPE } from '@modules/folders/constants';
import { getConnectionInstance } from '@helpers/database.helper';
import { skipAppEditingVersionHydration } from '@modules/apps/subscribers/apps.subscriber';

@Injectable()
export class FolderDataSourcesService implements IFolderDataSourcesService {
  constructor(
    protected readonly folderDataSourcesUtilService: FolderDataSourcesUtilService,
    protected readonly gitSyncConfigsUtilService: GitSyncConfigsUtilService,
    protected readonly foldersUtilService: FoldersUtilService,
    protected readonly abilityService: AbilityService
  ) {}

  async getFolders(user: User, query: { searchKey?: string; branchId?: string }) {
    const manager = getConnectionInstance().manager;
    const searchKey = query.searchKey;

    // skipAppEditingVersionHydration: resolving permissions loads org apps and would otherwise
    // fire an AppVersion N+1 via AppsSubscriber.afterLoad. This read never needs that hydration.
    return skipAppEditingVersionHydration.run(true, async () => {
      // Every org has a default branch — resolve it when the client doesn't pass one, so the read
      // scopes to the same branch_id writes land on.
      let branchId = query.branchId;
      if (!branchId) {
        const { options } = await this.gitSyncConfigsUtilService.getDetails(user.organizationId);
        branchId = options.defaultBranch?.id;
      }

      // Resolve folder access (own DATA_SOURCE_FOLDER bucket) and data-source visibility
      // (GLOBAL_DATA_SOURCE) in one pass.
      const userPermissions = await this.abilityService.resourceActionsPermission(user, {
        resources: [{ resource: MODULES.DATA_SOURCE_FOLDER }, { resource: MODULES.GLOBAL_DATA_SOURCE }],
        organizationId: user.organizationId,
      });
      const folderPermissions = userPermissions?.[MODULES.DATA_SOURCE_FOLDER];
      const viewableDataSourceIds = this.resolveViewableDataSourceIds(userPermissions);

      const folders = await this.foldersUtilService.allFolders(user, manager, DATA_SOURCE_FOLDER_TYPE);
      if (folders.length === 0) return decamelizeKeys({ folders: [] });

      const folderIds = folders.map((f) => f.id);
      // branchId is effectively always resolved; guard keeps the query safe if an org somehow
      // lacks a default branch (folders then list with empty contents rather than throwing).
      const folderDataSources = branchId
        ? await this.folderDataSourcesUtilService.findFolderDataSourcesForFolders(
            folderIds,
            branchId,
            manager,
            searchKey,
            viewableDataSourceIds
          )
        : [];

      const byFolder = new Map<string, FolderDataSource[]>();
      for (const fds of folderDataSources) {
        const bucket = byFolder.get(fds.folderId) ?? [];
        bucket.push(fds);
        byFolder.set(fds.folderId, bucket);
      }

      const visibleFolders = this.filterFoldersByPermissions(
        folders,
        user,
        userPermissions?.isAdmin,
        folderPermissions,
        byFolder
      ).map((folder) => {
        const contents = byFolder.get(folder.id) ?? [];
        return { ...folder, folderDataSources: contents, count: contents.length };
      });

      return decamelizeKeys({ folders: visibleFolders });
    });
  }

  // Which global data sources the user may see, as the `viewableDataSourceIds` filter for the
  // folder read. `null` = no restriction (see everything): admins/super-admins, and users with
  // blanket usable/configurable access. Otherwise the union of the specific ids they can use or
  // configure. Mirrors the visibility the data-source dashboard (allGlobalDS) applies.
  private resolveViewableDataSourceIds(userPermissions: UserPermissions): string[] | null {
    if (userPermissions?.isAdmin || userPermissions?.isSuperAdmin) return null;
    const dsPerms = userPermissions?.[MODULES.GLOBAL_DATA_SOURCE];
    if (!dsPerms) return [];
    if (dsPerms.isAllUsable || dsPerms.isAllConfigurable) return null;
    return [...new Set([...(dsPerms.usableDataSourcesId ?? []), ...(dsPerms.configurableDataSourceId ?? [])])];
  }

  // Data-source folders are admin/builder-facing (never end-user assignable). Admins see all;
  // others see folders they own, have a resolved grant on, or that hold at least one data source
  // they may see. That last clause mirrors folder-apps (`f.folderApps.length > 0`): a folder is
  // navigation, so a resource reached by a direct data-source grant still lists under its folder
  // instead of surfacing at the root as if it were unfoldered. `dataSourcesByFolder` is already
  // permission-filtered by the caller, so a folder revealed this way shows only the data sources
  // the user may see, and its count matches. With no folder-permission object (CE / unconfigured
  // EE) fall back to showing all, matching folder-apps.
  protected filterFoldersByPermissions(
    folders: Folder[],
    user: User,
    isAdmin: boolean,
    folderPermissions?: UserFolderPermissions,
    dataSourcesByFolder?: Map<string, FolderDataSource[]>
  ): Folder[] {
    if (isAdmin) return folders;
    const holdsVisibleDataSource = (folder: Folder) => (dataSourcesByFolder?.get(folder.id)?.length ?? 0) > 0;
    if (folderPermissions) {
      if (folderPermissions.isAllEditable || folderPermissions.isAllViewable) return folders;
      const accessibleFolderIds = new Set([
        ...(folderPermissions.editableFoldersId ?? []),
        ...(folderPermissions.viewableFoldersId ?? []),
      ]);
      return folders.filter(
        (f) => accessibleFolderIds.has(f.id) || f.createdBy === user.id || holdsVisibleDataSource(f)
      );
    }
    return folders;
  }

  async create(folderId: string, dataSourceId: string, branchId?: string, user?: User): Promise<FolderDataSource> {
    const organizationId = user?.organizationId;
    const resolvedBranchId = await this.resolveEffectiveBranchId(branchId, organizationId);
    await this.verifyOrganizationScope(folderId, [dataSourceId], resolvedBranchId, organizationId);
    await this.verifyCanConfigureDataSources(user, [dataSourceId]);
    await this.assertNotAllInFolder(folderId, [dataSourceId], resolvedBranchId);
    return this.folderDataSourcesUtilService.create(folderId, dataSourceId, resolvedBranchId);
  }

  async bulkCreate(
    folderId: string,
    dataSourceIds: string[],
    branchId?: string,
    user?: User
  ): Promise<FolderDataSource[]> {
    const organizationId = user?.organizationId;
    const resolvedBranchId = await this.resolveEffectiveBranchId(branchId, organizationId);
    await this.verifyOrganizationScope(folderId, dataSourceIds, resolvedBranchId, organizationId);
    await this.verifyCanConfigureDataSources(user, dataSourceIds);
    await this.assertNotAllInFolder(folderId, dataSourceIds, resolvedBranchId);
    return this.folderDataSourcesUtilService.bulkCreate(folderId, dataSourceIds, resolvedBranchId);
  }

  // Only the user-facing path rejects; util create/bulkCreate stay idempotent for git-sync.
  // A mixed bulk (some already there) still succeeds — it moves the rest.
  private async assertNotAllInFolder(folderId: string, dataSourceIds: string[], branchId: string): Promise<void> {
    const unique = [...new Set(dataSourceIds)];
    const count = await getConnectionInstance().manager.count(FolderDataSource, {
      where: { folderId, dataSourceId: In(unique), branchId },
    });
    if (count === unique.length) throw new ConflictException('Already exists in the folder');
  }

  async remove(folderId: string, dataSourceId: string, branchId?: string, organizationId?: string): Promise<void> {
    const resolvedBranchId = await this.resolveEffectiveBranchId(branchId, organizationId);
    await this.verifyOrganizationScope(folderId, [dataSourceId], resolvedBranchId, organizationId);
    return this.folderDataSourcesUtilService.remove(folderId, dataSourceId, resolvedBranchId);
  }

  // The ability guard only checks folder ownership (for the owner-grant route) and never looks at
  // data_source_id or branch_id at all — an admin, a coarse dataSourceFolderCreate-flag holder, or
  // a granular per-folder grant can otherwise pass any other workspace's folder/data-source/branch
  // id straight through to the util service. Re-validate all three against the caller's
  // organizationId here so every grant route (including the admin bypass) is covered.
  private async verifyOrganizationScope(
    folderId: string,
    dataSourceIds: string[],
    branchId: string,
    organizationId?: string
  ): Promise<void> {
    if (!folderId) throw new BadRequestException('folder_id is required');
    const uniqueDataSourceIds = [...new Set(dataSourceIds.filter(Boolean))];
    if (uniqueDataSourceIds.length === 0) throw new BadRequestException('data_source_id is required');
    if (!organizationId) {
      throw new BadRequestException('Cannot verify folder data source scope: organizationId required');
    }

    const manager = getConnectionInstance().manager;

    const folder = await manager.findOne(Folder, {
      where: { id: folderId, organizationId, type: DATA_SOURCE_FOLDER_TYPE },
    });
    if (!folder) throw new NotFoundException('Folder not found');

    const dataSourceCount = await manager.count(DataSourceEntity, {
      where: { id: In(uniqueDataSourceIds), organizationId },
    });
    if (dataSourceCount !== uniqueDataSourceIds.length) throw new NotFoundException('Data source not found');

    const branch = await manager.findOne(WorkspaceBranch, { where: { id: branchId, organizationId } });
    if (!branch) throw new NotFoundException('Branch not found');
  }

  // A folder's grant cascades configure/use onto the data sources inside it, so editing the target
  // folder isn't enough to move a data source in — the caller must already be able to configure it,
  // else a restricted builder self-grants access. Mirrors data-sources/ability.
  private async verifyCanConfigureDataSources(user: User, dataSourceIds: string[]): Promise<void> {
    const uniqueDataSourceIds = [...new Set(dataSourceIds.filter(Boolean))];
    if (uniqueDataSourceIds.length === 0 || !user) return;

    const userPermissions = await this.abilityService.resourceActionsPermission(user, {
      resources: [{ resource: MODULES.GLOBAL_DATA_SOURCE }],
      organizationId: user.organizationId,
    });

    if (userPermissions.isAdmin || userPermissions.isSuperAdmin || userPermissions.dataSourceCreate) return;

    const dataSourcePermissions = userPermissions?.[MODULES.GLOBAL_DATA_SOURCE];
    if (dataSourcePermissions?.isAllConfigurable) return;

    const configurableDataSourceIds = new Set(dataSourcePermissions?.configurableDataSourceId ?? []);
    const hasRestrictedDataSource = uniqueDataSourceIds.some((id) => !configurableDataSourceIds.has(id));
    if (hasRestrictedDataSource) {
      throw new ForbiddenException('You do not have permission to move this data source into a folder');
    }
  }

  // folder_data_sources.branch_id is NOT NULL, so every write needs a branch. When the caller
  // doesn't pass one, fall back to the org's default branch (every org has one) — matching the
  // branch the read path scopes to. Unlike folder-apps there is no legacy NULL-row reconciliation,
  // so no isDefaultFallback flag is needed.
  private async resolveEffectiveBranchId(branchId?: string, organizationId?: string): Promise<string> {
    if (branchId) return branchId;
    if (!organizationId) {
      throw new BadRequestException(
        'Cannot resolve branch for folder data source: branchId or organizationId required'
      );
    }
    const { options } = await this.gitSyncConfigsUtilService.getDetails(organizationId);
    const defaultBranchId = options.defaultBranch?.id;
    if (!defaultBranchId) {
      throw new BadRequestException('Organization has no default branch to scope the data source folder mapping to');
    }
    return defaultBranchId;
  }
}
