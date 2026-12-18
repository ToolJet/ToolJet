import { DashboardSort, entryOrder, groupOrder, AppFilter, UsedInFilter } from '@modules/apps/dashboard/sort';
import { APP_TYPES } from '@modules/apps/constants';
import { moduleViewersSql } from '@modules/modules/dependents.repository';
import { fallsBackToDefaultBranch, workflowCallsSql } from '@modules/workflows/dependents.repository';
import { appVersionOnBranch } from '@helpers/branch_scope.helper';
import { FolderAccess, folderVisibilityPredicate, GitState, likePattern } from './actions';
import { SqlParams } from './sql-params';

export interface DashboardScope {
  organizationId: string;
  userId: string;
  type: APP_TYPES;
  branchId: string;
  visibleAppIds: string[];
  releasedOnly: boolean;
  sort?: DashboardSort;
  filter?: AppFilter[];
  // Module and workflow lists only: compute `used_in_count` (the apps, modules and workflows that embed each module or
  // call each workflow), and keep the rows by it.
  withUsage?: boolean;
  usedIn?: UsedInFilter;
  folderAccess: FolderAccess;
  git: GitState;
}

export interface EntryRow {
  kind: 'app' | 'folder';
  id: string;
  name: string;
  slug: string | null;
  icon: string | null;
  icon_color: string | null;
  build_mode: 'visual' | 'code' | null;
  owner_id: string | null; // folders.created_by is NULL for folders made before 1766500000000
  current_version_id: string | null;
  is_maintenance_on: boolean | null;
  folder_id: string | null;
  app_count: number | null;
  accessible_count: number | null;
  last_modified_at: Date;
  modified_by_id: string | null;
  last_viewed_at: Date | null;
  used_in_count: number | null;
  pin_position: number | null;
  pinned: boolean;
  created_at: Date | null;
}

export interface BuiltQuery {
  sql: string;
  params: unknown[];
}

// Same column list for both kinds so root / search can UNION them.
export const APP_COLUMNS = `'app' AS kind, va.id, va.name, va.slug, va.icon, va.icon_color, va.build_mode, va.owner_id,
  va.current_version_id, va.is_maintenance_on, va.folder_id, NULL::int AS app_count, NULL::int AS accessible_count,
  va.last_modified_at, va.modified_by_id, va.last_viewed_at, va.activity_at, va.used_in_count, va.created_at, false AS sunk`;
export const FOLDER_COLUMNS = `'folder' AS kind, vf.id, vf.name, NULL::varchar AS slug, NULL::varchar AS icon, NULL::varchar AS icon_color, NULL::varchar AS build_mode,
  vf.owner_id, NULL::uuid AS current_version_id, NULL::boolean AS is_maintenance_on,
  NULL::uuid AS folder_id, vf.app_count, vf.accessible_count, vf.last_modified_at, vf.modified_by_id, vf.last_viewed_at, vf.activity_at,
  NULL::int AS used_in_count, NULL::timestamp AS created_at, vf.sunk`;

// Every mode: pins first by position, then the mode's order. Needs `pin_position` (NULL = unpinned).
export const PIN_ORDER = '(pin_position IS NULL), pin_position, CASE WHEN pin_position IS NOT NULL THEN id END';

// Per visible module, the distinct apps and modules that embed it on the branch (an app counts once however many
// components or pins it holds). Same scan and scope as the module dependents lookup, so the two always agree: on the
// default branch, a consumer on a branch where the module has no saved version of its own falls back to the
// default-branch module. That depends on the module, so it is applied per module in the join, over every branch.
function moduleUsesCte(branch: string, org: string, visible: string, onDefaultBranch: boolean): string {
  const viewers = moduleViewersSql({
    organizationId: org,
    types: `ca.type IN ('${APP_TYPES.FRONT_END}', '${APP_TYPES.MODULE}')`,
    scope: onDefaultBranch ? '' : appVersionOnBranch('av', 'branchId').replace(/:branchId\b/g, branch),
    defaultBranchId: branch,
  });
  // On the default branch `v.branch_id` (a legacy NULL branch reads as the default) equals the scan's branch scope.
  const fallsBackToDefault = onDefaultBranch
    ? `AND (v.branch_id = ${branch} OR NOT EXISTS (
        SELECT 1 FROM app_versions own WHERE own.app_id = m.id AND own.branch_id = v.branch_id AND own.is_stub = false
      ))`
    : '';
  return `module_uses AS (
    SELECT m.id AS app_id, COUNT(DISTINCT v.app_id)::int AS used_in_count
    FROM apps m
    JOIN ${viewers} v ON v.co_relation_id = m.co_relation_id::text AND v.app_id <> m.id ${fallsBackToDefault}
    WHERE m.id = ANY(${visible}::uuid[])
    GROUP BY m.id
  )`;
}

// Per visible workflow, the distinct apps, modules and workflows that call it on the branch (an app counts once however
// many queries or pins it holds). Same scan and scope as the workflow dependents lookup, so the two always agree, with
// the same default-branch fallback as `module_uses`.
function workflowUsesCte(branch: string, org: string, visible: string, onDefaultBranch: boolean): string {
  const calls = workflowCallsSql({
    organizationId: org,
    types: `ca.type IN ('${APP_TYPES.FRONT_END}', '${APP_TYPES.MODULE}', '${APP_TYPES.WORKFLOW}')`,
    scope: onDefaultBranch ? '' : appVersionOnBranch('av', 'branchId').replace(/:branchId\b/g, branch),
    defaultBranchId: branch,
  });
  const fallsBack = onDefaultBranch
    ? `AND (v.branch_id = ${branch} OR ${fallsBackToDefaultBranch('v.branch_id', 'w.id')})`
    : '';
  return `workflow_uses AS (
    SELECT w.id AS app_id, COUNT(DISTINCT v.app_id)::int AS used_in_count
    FROM apps w
    JOIN ${calls} v ON v.ref IN (w.id::text, w.co_relation_id::text) AND v.app_id <> w.id ${fallsBack}
    WHERE w.id = ANY(${visible}::uuid[])
    GROUP BY w.id
  )`;
}

// visible_apps: one row per visible app on the branch (metadata from its latest-updated version row).
// visible_folders: folders of the type passing folder access, with summaries over visible apps only.
export function dashboardCtes(s: DashboardScope, p: SqlParams, folderId?: string): string {
  const branch = p.add(s.branchId);
  const user = p.add(s.userId);
  const org = p.add(s.organizationId);
  const folder = folderId ? p.add(folderId) : null;
  const visible = p.add(s.visibleAppIds);
  // Restrict both DISTINCT ON scans before ranking versions and editors for a single folder.
  const members = folder ? `SELECT app_id FROM folder_apps WHERE folder_id = ${folder} AND branch_id = ${branch}` : '';
  const filtered = !!s.filter?.length || !!s.usedIn;
  return `WITH ${
    s.withUsage
      ? `${(s.type === APP_TYPES.WORKFLOW ? workflowUsesCte : moduleUsesCte)(branch, org, visible, s.git.onDefaultBranch)},
  `
      : ''
  }accessible_apps AS (
    SELECT a.id, a.user_id AS owner_id, a.build_mode, a.current_version_id, a.is_maintenance_on, a.created_at,
           meta.is_public, meta.app_name AS name, meta.slug, meta.icon, meta.icon_color,
           meta.updated_at AS last_modified_at, editor.user_id AS modified_by_id,
           fa.folder_id, ua.last_viewed_at, ua.last_viewed_at AS activity_at,
           ${s.withUsage ? 'COALESCE(mu.used_in_count, 0)' : 'NULL::int'} AS used_in_count
    FROM apps a
    ${s.withUsage ? `LEFT JOIN ${s.type === APP_TYPES.WORKFLOW ? 'workflow_uses' : 'module_uses'} mu ON mu.app_id = a.id` : ''}
    JOIN (
      SELECT DISTINCT ON (av.app_id) av.app_id, av.is_public, av.app_name, av.slug, av.icon, av.icon_color, av.updated_at
      FROM app_versions av
      WHERE av.branch_id = ${branch} ${members ? `AND av.app_id IN (${members})` : ''}
      ORDER BY av.app_id, av.is_stub ASC, av.updated_at DESC
    ) meta ON meta.app_id = a.id
    LEFT JOIN (
      SELECT DISTINCT ON (ue.app_id) ue.app_id, ue.user_id
      FROM user_app_activity ue
      WHERE ue.branch_id = ${branch} AND ue.last_edited_at IS NOT NULL
        ${members ? `AND ue.app_id IN (${members})` : ''}
      ORDER BY ue.app_id, ue.last_edited_at DESC, ue.user_id
    ) editor ON editor.app_id = a.id
    LEFT JOIN folder_apps fa ON fa.app_id = a.id AND fa.branch_id = ${branch}
    LEFT JOIN user_app_activity ua ON ua.user_id = ${user} AND ua.app_id = a.id AND ua.branch_id = ${branch}
    WHERE a.id = ANY(${visible}::uuid[])
      ${folder ? `AND fa.folder_id = ${folder}` : ''}
      ${s.releasedOnly ? 'AND a.current_version_id IS NOT NULL' : ''}
  ),
  visible_apps AS (
    SELECT * FROM accessible_apps
    WHERE TRUE
      ${s.filter?.includes('public') ? 'AND is_public IS TRUE' : ''}
      ${s.filter?.includes('private') ? 'AND is_public IS NOT TRUE' : ''}
      ${s.filter?.includes('released') ? 'AND current_version_id IS NOT NULL' : ''}
      ${s.usedIn === 'used' ? 'AND used_in_count > 0' : ''}
      ${s.usedIn === 'unused' ? 'AND used_in_count = 0' : ''}
  ),
  accessible_counts AS (
    SELECT folder_id, COUNT(*)::int AS total FROM accessible_apps GROUP BY folder_id
  ),
  folder_stats AS (
    SELECT f.id, f.name, f.created_by AS owner_id, f.updated_at AS folder_updated_at,
           COUNT(va.id)::int AS filtered_count,
           ${filtered ? 'COALESCE(MAX(ac.total),0)' : 'COUNT(va.id)::int'} AS accessible_count,
           MAX(va.activity_at) AS app_activity_at,
           MAX(va.last_modified_at) AS app_modified_at,
           MAX(va.last_viewed_at) AS last_viewed_at,
           (ARRAY_AGG(va.modified_by_id ORDER BY va.last_modified_at DESC NULLS LAST))[1] AS modified_by_id
    FROM folders f
    ${filtered ? 'LEFT JOIN accessible_counts ac ON ac.folder_id = f.id' : ''}
    LEFT JOIN visible_apps va ON va.folder_id = f.id
    WHERE f.organization_id = ${org} AND f.type = ${p.add(s.type)}
    GROUP BY f.id
  ),
  visible_folders AS (
    SELECT fs.id, fs.name, fs.owner_id, fs.filtered_count AS app_count, fs.accessible_count, fs.modified_by_id, fs.last_viewed_at,
           COALESCE(fs.app_modified_at, fs.folder_updated_at) AS last_modified_at,
           CASE WHEN fs.filtered_count = 0 THEN fs.folder_updated_at ELSE fs.app_activity_at END AS activity_at,
           -- A folder the filter emptied (it still holds apps the filter hides) sorts after the folders that match.
           (fs.filtered_count = 0 AND fs.accessible_count > 0) AS sunk
    FROM folder_stats fs
    WHERE ${folderVisibilityPredicate(s.folderAccess, 'fs', p)}
  ),
  pins AS (
    SELECT app_id, folder_id, position FROM pinned_items
    WHERE user_id = ${user} AND branch_id = ${branch}
  )`;
}

// Root rows: every visible folder + stray apps, plus pinned apps that live in a folder (flat, with
// their folder ref). pins is unique per (user, branch, resource), so the LEFT JOINs never fan out.
const ROOT_ENTRIES = `entries AS (
    SELECT ${FOLDER_COLUMNS}, 0 AS kind_order, pins.position AS pin_position
    FROM visible_folders vf LEFT JOIN pins ON pins.folder_id = vf.id
    UNION ALL
    SELECT ${APP_COLUMNS}, 1, pins.position
    FROM visible_apps va LEFT JOIN pins ON pins.app_id = va.id
    WHERE va.folder_id IS NULL OR pins.app_id IS NOT NULL
  )`;

// Pinned matches (by position), then folders (by rank), then apps grouped by their folder
// (folder rank, name, id), strays last.
function searchMatchesCte(search: string, p: SqlParams): string {
  const pattern = p.add(likePattern(search));
  return `entries AS (
    SELECT ${FOLDER_COLUMNS}, 0 AS kind_order, NULL::timestamp AS group_activity_at, NULL::timestamp AS group_modified_at, NULL::text AS group_name,
           pins.position AS pin_position
    FROM visible_folders vf LEFT JOIN pins ON pins.folder_id = vf.id
    WHERE vf.name ILIKE ${pattern} ESCAPE '\\'
    UNION ALL
    SELECT ${APP_COLUMNS}, 1, gf.activity_at, gf.last_modified_at, LOWER(gf.name), pins.position
    FROM visible_apps va
    LEFT JOIN visible_folders gf ON gf.id = va.folder_id
    LEFT JOIN pins ON pins.app_id = va.id
    WHERE va.name ILIKE ${pattern} ESCAPE '\\'
  )`;
}

interface PageOptions {
  search?: string;
  folderId?: string;
  limit: number;
  offset: number;
}

// A counts row survives an empty page (including an offset past the last entry).
// An inaccessible folder has no header, so it returns no rows at all.
export function listPageQuery(s: DashboardScope, { search, folderId: folder, limit, offset }: PageOptions): BuiltQuery {
  const p = new SqlParams();
  const ctes = dashboardCtes(s, p, folder);
  let entries = ROOT_ENTRIES;
  let order = 'kind_order, sunk, ';
  if (search) {
    entries = searchMatchesCte(search, p);
    order += `(folder_id IS NULL), ${groupOrder(s.sort)}, `;
  } else if (folder) {
    entries = `entries AS (
      SELECT ${APP_COLUMNS}, pins.position AS pin_position
      FROM visible_apps va LEFT JOIN pins ON pins.app_id = va.id
    )`;
    order = '';
  }
  const ordering = `${PIN_ORDER}, ${order}${entryOrder(s.sort)}`;
  const sql = `${ctes}, ${entries},
    counts AS (
      SELECT COUNT(pin_position)::int AS pinned_count,
             COUNT(*) FILTER (WHERE pin_position IS NULL AND kind = 'folder')::int AS folder_count,
             COUNT(*) FILTER (WHERE pin_position IS NULL AND kind = 'app')::int AS app_count_total
      FROM entries
    ),
    page AS (
      SELECT *, pin_position IS NOT NULL AS pinned FROM entries
      ORDER BY ${ordering}
      LIMIT ${p.add(limit)} OFFSET ${p.add(offset)}
    )
    SELECT counts.*, ${folder ? 'parent.folder_name' : 'NULL::text'} AS parent_name, page.*
    FROM counts
    ${folder ? `JOIN (SELECT name AS folder_name FROM visible_folders WHERE id = ${p.add(folder)}) parent ON TRUE` : ''}
    LEFT JOIN page ON TRUE
    ORDER BY ${ordering}`;
  return { sql, params: p.values };
}

export type PinKind = 'app' | 'folder';
export type PinIds = Record<PinKind, string[]>;

// App and folder ids never collide (uuids), so one id column serves both kinds.
export function visibleIdsQuery(s: DashboardScope, ids: PinIds): BuiltQuery {
  const p = new SqlParams();
  const sql = `${dashboardCtes(s, p)}
    SELECT id FROM visible_apps WHERE id = ANY(${p.add(ids.app)}::uuid[])
    UNION ALL
    SELECT id FROM visible_folders WHERE id = ANY(${p.add(ids.folder)}::uuid[])`;
  return { sql, params: p.values };
}
