import { assertSortAllowed } from '@modules/apps/dashboard/sort';
import { BadRequestException, NotFoundException } from '@nestjs/common';
import { DataSource } from 'typeorm';
import { User } from '@entities/user.entity';
import { WorkspaceBranch } from '@entities/workspace_branch.entity';
import type { AbilityService } from '@modules/ability/interfaces/IService';
import { UserPermissions } from '@modules/ability/types';
import { MODULES } from '@modules/app/constants/modules';
import { APP_TYPES } from '@modules/apps/constants';
import type { AppsUtilService } from '@modules/apps/util.service';
import { FOLDER_RESOURCE_TYPE_BY_APP_TYPE } from '@modules/folder-apps/ability';
import { getPermissionResourceForAppType } from '@modules/folder-apps/util.service';
import type { GitSyncConfigsUtilService } from '@modules/git-sync-configs/util.service';
import { assertGitSyncCreateAllowedForOrg } from '@modules/git-sync-configs/guards/git-sync-edit-guard';
import { AppGitState, appActions, folderActions, resolveFolderAccess } from './actions';
import {
  BuiltQuery,
  DashboardScope,
  EntryRow,
  folderHeaderQuery,
  folderPageQuery,
  PinIds,
  PinKind,
  rootCountsQuery,
  rootPageQuery,
  searchCountsQuery,
  searchPageQuery,
  visibleIdsQuery,
} from './queries';
import { DashboardEntryDto, ListAppsV2QueryDto, ListAppsV2ResponseDto, RefDto } from './dto/list.dto';

type Counts = { pinned: number; folders: number; apps: number };

type UserNameRow = { id: string; first_name: string | null; last_name: string | null };
type NameRow = { id: string; name: string };

const displayName = (u: UserNameRow) => [u.first_name, u.last_name].filter(Boolean).join(' ');

export class DashboardService {
  constructor(
    private readonly dataSource: DataSource,
    private readonly abilityService: AbilityService,
    private readonly appsUtilService: AppsUtilService,
    private readonly gitSyncConfigsUtilService: GitSyncConfigsUtilService
  ) {}

  permissions(user: User, type: APP_TYPES): Promise<UserPermissions> {
    const folderResource = FOLDER_RESOURCE_TYPE_BY_APP_TYPE[type] ?? MODULES.FOLDER;
    return this.abilityService.resourceActionsPermission(user, {
      resources: [{ resource: getPermissionResourceForAppType(type) }, { resource: folderResource }],
      organizationId: user.organizationId,
    });
  }

  // The single permission resolve for the request; every query below reads from the scope.
  async resolveScope(
    user: User,
    type: APP_TYPES,
    branchId?: string
  ): Promise<{ scope: DashboardScope; permissions: UserPermissions }> {
    const [, permissions, git] = await Promise.all([
      this.assertBranchInWorkspace(user, branchId),
      this.permissions(user, type),
      this.gitSyncConfigsUtilService.getDetails(user.organizationId),
    ]);
    const resolvedBranchId = branchId ?? git.options.defaultBranch.id;
    const visibleAppIds = await this.appsUtilService.findVisibleAppIds(
      user,
      type,
      permissions,
      this.dataSource.manager
    );
    const scope: DashboardScope = {
      organizationId: user.organizationId,
      userId: user.id,
      type,
      branchId: resolvedBranchId,
      visibleAppIds,
      releasedOnly: permissions.isEndUser,
      folderAccess: resolveFolderAccess(permissions, type, user.id),
      git: {
        enabled: git.isEnabled,
        multiBranch: git.isMultiBranchingEnabled,
        onDefaultBranch: resolvedBranchId === git.options.defaultBranch.id,
      },
    };
    return { scope, permissions };
  }

  async visibleIds(user: User, type: APP_TYPES, branchId: string, ids: PinIds): Promise<Set<string>> {
    if (ids.app.length + ids.folder.length === 0) return new Set();
    const { scope } = await this.resolveScope(user, type, branchId);
    return new Set((await this.run<{ id: string }>(visibleIdsQuery(scope, ids))).map((row) => row.id));
  }

  // One scope per app type among the ids; the caller checks each id against the scope of its own type.
  async pinScopes(user: User, kind: PinKind, ids: string[], branchId: string): Promise<DashboardScope[]> {
    const table = kind === 'app' ? 'apps' : 'folders';
    const types: { type: APP_TYPES }[] = await this.dataSource.query(
      `SELECT DISTINCT type FROM ${table} WHERE id = ANY($1::uuid[]) AND organization_id = $2 AND type::text = ANY($3::text[])`,
      [ids, user.organizationId, Object.values(APP_TYPES)]
    );
    const scopes: DashboardScope[] = [];
    for (const { type } of types) scopes.push((await this.resolveScope(user, type, branchId)).scope);
    return scopes;
  }

  assertFolderWritable(user: User, branchId?: string): Promise<void> {
    return assertGitSyncCreateAllowedForOrg(this.gitSyncConfigsUtilService, user.organizationId, branchId, 'folder');
  }

  async resolveBranchId(user: User, branchId?: string): Promise<string> {
    await this.assertBranchInWorkspace(user, branchId);
    return branchId ?? (await this.gitSyncConfigsUtilService.getDetails(user.organizationId)).options.defaultBranch.id;
  }

  async assertBranchInWorkspace(user: User, branchId?: string): Promise<void> {
    if (!branchId) return;
    const branch = await this.dataSource.manager.findOne(WorkspaceBranch, {
      where: { id: branchId, organizationId: user.organizationId },
      select: ['id'],
    });
    if (!branch) throw new NotFoundException('Branch not found');
  }

  async list(user: User, query: ListAppsV2QueryDto): Promise<ListAppsV2ResponseDto> {
    // Workflows are never public: is_public is false for every one, so these filters would match all or none.
    if (query.type === APP_TYPES.WORKFLOW && query.filter?.some((value) => value === 'public' || value === 'private'))
      throw new BadRequestException('public and private filters do not apply to workflows');
    const { scope, permissions } = await this.resolveScope(user, query.type, query.branch_id);
    const ctx = { scope, permissions };
    assertSortAllowed(query.sort, permissions.isEndUser);
    scope.sort = query.sort;
    scope.filter = query.filter;
    if (query.search) return this.search(ctx, query);
    if (query.folder_id) return this.folder(ctx, query);
    return this.root(ctx, query);
  }

  private async root(ctx: EntryContext, query: ListAppsV2QueryDto): Promise<ListAppsV2ResponseDto> {
    const [[counts], rows] = await Promise.all([
      this.run<Counts>(rootCountsQuery(ctx.scope)),
      this.run<EntryRow>(rootPageQuery(ctx.scope, query.page_size, this.offset(query))),
    ]);
    return this.response(query, {
      items: await this.toEntries(rows, ctx),
      total: counts.pinned + counts.folders + counts.apps,
      counts,
      folder: null,
    });
  }

  private async folder(ctx: EntryContext, query: ListAppsV2QueryDto): Promise<ListAppsV2ResponseDto> {
    const [[header], rows] = await Promise.all([
      this.run<{ id: string; name: string; total: number; pinned: number }>(
        folderHeaderQuery(ctx.scope, query.folder_id)
      ),
      this.run<EntryRow>(folderPageQuery(ctx.scope, query.folder_id, query.page_size, this.offset(query))),
    ]);
    if (!header) throw new NotFoundException('Folder not found');
    return this.response(query, {
      items: await this.toEntries(rows, ctx),
      total: header.total,
      counts: { pinned: header.pinned, folders: 0, apps: header.total - header.pinned },
      folder: { id: header.id, name: header.name },
    });
  }

  private async search(ctx: EntryContext, query: ListAppsV2QueryDto): Promise<ListAppsV2ResponseDto> {
    const [[counts], rows] = await Promise.all([
      this.run<Counts>(searchCountsQuery(ctx.scope, query.search)),
      this.run<EntryRow>(searchPageQuery(ctx.scope, query.search, query.page_size, this.offset(query))),
    ]);
    return this.response(query, {
      items: await this.toEntries(rows, ctx),
      total: counts.pinned + counts.folders + counts.apps,
      counts,
      folder: null,
    });
  }

  private offset(query: ListAppsV2QueryDto): number {
    return (query.page - 1) * query.page_size;
  }

  private run<T>(q: BuiltQuery): Promise<T[]> {
    return this.dataSource.query(q.sql, q.params);
  }

  private response(
    query: ListAppsV2QueryDto,
    data: { items: DashboardEntryDto[]; total: number; counts: Counts; folder: RefDto | null }
  ): ListAppsV2ResponseDto {
    return Object.assign(new ListAppsV2ResponseDto(), { ...data, page: query.page, pageSize: query.page_size });
  }

  // Page first, then names for only those rows (≤ 2 × page_size ids per lookup).
  private async toEntries(rows: EntryRow[], ctx: EntryContext): Promise<DashboardEntryDto[]> {
    if (rows.length === 0) return [];
    const ids = (pick: (r: EntryRow) => string | null) => [
      ...new Set(rows.map(pick).filter((id): id is string => !!id)),
    ];
    const { scope, permissions } = ctx;
    const appIds = rows.filter((r) => r.kind === 'app').map((r) => r.id);
    const [users, versions, folders, gitStates] = await Promise.all([
      this.names<UserNameRow>(
        `SELECT id, first_name, last_name FROM users WHERE id = ANY($1::uuid[])`,
        [...ids((r) => r.owner_id), ...ids((r) => r.modified_by_id)],
        displayName
      ),
      this.names<NameRow>(
        `SELECT id, name FROM app_versions WHERE id = ANY($1::uuid[])`,
        ids((r) => r.current_version_id),
        (v) => v.name
      ),
      this.names<NameRow>(
        `SELECT id, name FROM folders WHERE id = ANY($1::uuid[])`,
        ids((r) => r.folder_id),
        (f) => f.name
      ),
      this.gitStates(appIds, scope),
    ]);
    const ref = (map: Map<string, string>, id: string | null): RefDto | null =>
      id && map.has(id) ? { id, name: map.get(id) } : null;
    return rows.map((r) => {
      const common = {
        kind: r.kind,
        id: r.id,
        name: r.name,
        lastModifiedAt: r.last_modified_at,
        modifiedBy: ref(users, r.modified_by_id),
        lastViewedAt: r.last_viewed_at,
        owner: ref(users, r.owner_id),
        pinned: r.pinned,
      };
      if (r.kind === 'folder') {
        return Object.assign(new DashboardEntryDto(), {
          ...common,
          appCount: r.app_count,
          actions: folderActions(
            permissions,
            scope.type,
            scope.userId,
            { id: r.id, ownerId: r.owner_id, appCount: r.accessible_count },
            scope.git
          ),
        });
      }
      const git = gitStates.get(r.id) ?? null;
      return Object.assign(new DashboardEntryDto(), {
        ...common,
        createdAt: r.created_at,
        git,
        slug: r.slug,
        icon: r.icon,
        iconColor: r.icon_color,
        buildMode: r.build_mode,
        folder: ref(folders, r.folder_id),
        releasedVersion: r.current_version_id ? (versions.get(r.current_version_id) ?? null) : null,
        actions: appActions(permissions, scope.type, scope.userId, {
          id: r.id,
          ownerId: r.owner_id,
          folderId: r.folder_id,
          currentVersionId: r.current_version_id,
          isMaintenanceOn: !!r.is_maintenance_on,
          isStub: git?.stub,
        }),
      });
    });
  }

  private async gitStates(appIds: string[], scope: DashboardScope): Promise<Map<string, AppGitState>> {
    if (!scope.git.enabled || appIds.length === 0) return new Map();
    const rows: {
      app_id: string;
      id: string;
      status: string;
      version_type: string;
      is_synced: boolean;
      is_stub: boolean;
    }[] = await this.dataSource.query(
      `SELECT DISTINCT ON (av.app_id) av.app_id, av.id, av.status, av.version_type, av.is_synced, av.is_stub
       FROM app_versions av
       WHERE av.app_id = ANY($1::uuid[]) AND av.branch_id = $2
       ORDER BY av.app_id, av.is_stub ASC, av.updated_at DESC`,
      [appIds, scope.branchId]
    );
    const holders: { id: string; isAppSynced?: boolean }[] = appIds.map((id) => ({ id }));
    await this.appsUtilService.stampIsAppSynced(
      holders as unknown as Parameters<AppsUtilService['stampIsAppSynced']>[0],
      scope.branchId,
      scope.type
    );
    const synced = new Map(holders.map((h) => [h.id, !!h.isAppSynced]));
    return new Map(
      rows.map((r) => [
        r.app_id,
        {
          synced: !!synced.get(r.app_id),
          version_synced: r.is_synced,
          stub: r.is_stub,
          push_version_id: r.status === 'DRAFT' && r.version_type === 'version' ? r.id : null,
        },
      ])
    );
  }

  private async names<R extends { id: string }>(
    sql: string,
    ids: string[],
    label: (row: R) => string
  ): Promise<Map<string, string>> {
    if (ids.length === 0) return new Map();
    const rows: R[] = await this.dataSource.query(sql, [ids]);
    return new Map(rows.map((row) => [row.id, label(row)]));
  }
}

interface EntryContext {
  scope: DashboardScope;
  permissions: UserPermissions;
}
