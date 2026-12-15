import { DashboardSort, entryOrder, groupOrder, AppFilter } from '@modules/apps/dashboard/sort';
import { APP_TYPES } from '@modules/apps/constants';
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
  va.last_modified_at, va.modified_by_id, va.last_viewed_at, va.activity_at, va.created_at, false AS sunk`;
export const FOLDER_COLUMNS = `'folder' AS kind, vf.id, vf.name, NULL::varchar AS slug, NULL::varchar AS icon, NULL::varchar AS icon_color, NULL::varchar AS build_mode,
  vf.owner_id, NULL::uuid AS current_version_id, NULL::boolean AS is_maintenance_on,
  NULL::uuid AS folder_id, vf.app_count, vf.accessible_count, vf.last_modified_at, vf.modified_by_id, vf.last_viewed_at, vf.activity_at,
  NULL::timestamp AS created_at, vf.sunk`;

// Every mode: pins first by position, then the mode's order. Needs `pin_position` (NULL = unpinned).
export const PIN_ORDER = '(pin_position IS NULL), pin_position, CASE WHEN pin_position IS NOT NULL THEN id END';

// visible_apps: one row per visible app on the branch (metadata from its latest-updated version row).
// visible_folders: folders of the type passing folder access, with summaries over visible apps only.
export function dashboardCtes(s: DashboardScope, p: SqlParams): string {
  const branch = p.add(s.branchId);
  const user = p.add(s.userId);
  const org = p.add(s.organizationId);
  return `WITH accessible_apps AS (
    SELECT a.id, a.user_id AS owner_id, a.build_mode, a.current_version_id, a.is_maintenance_on, a.created_at,
           meta.is_public, meta.app_name AS name, meta.slug, meta.icon, meta.icon_color,
           meta.updated_at AS last_modified_at, editor.user_id AS modified_by_id,
           fa.folder_id, ua.last_viewed_at, ua.last_viewed_at AS activity_at
    FROM apps a
    JOIN (
      SELECT DISTINCT ON (av.app_id) av.app_id, av.is_public, av.app_name, av.slug, av.icon, av.icon_color, av.updated_at
      FROM app_versions av
      WHERE av.branch_id = ${branch}
      ORDER BY av.app_id, av.is_stub ASC, av.updated_at DESC
    ) meta ON meta.app_id = a.id
    LEFT JOIN (
      SELECT DISTINCT ON (ue.app_id) ue.app_id, ue.user_id
      FROM user_app_activity ue
      WHERE ue.branch_id = ${branch} AND ue.last_edited_at IS NOT NULL
      ORDER BY ue.app_id, ue.last_edited_at DESC, ue.user_id
    ) editor ON editor.app_id = a.id
    LEFT JOIN folder_apps fa ON fa.app_id = a.id AND fa.branch_id = ${branch}
    LEFT JOIN user_app_activity ua ON ua.user_id = ${user} AND ua.app_id = a.id AND ua.branch_id = ${branch}
    WHERE a.id = ANY(${p.add(s.visibleAppIds)}::uuid[])
      ${s.releasedOnly ? 'AND a.current_version_id IS NOT NULL' : ''}
  ),
  visible_apps AS (
    SELECT * FROM accessible_apps
    WHERE TRUE
      ${s.filter?.includes('public') ? 'AND is_public IS TRUE' : ''}
      ${s.filter?.includes('private') ? 'AND is_public IS NOT TRUE' : ''}
      ${s.filter?.includes('released') ? 'AND current_version_id IS NOT NULL' : ''}
  ),
  accessible_counts AS (
    SELECT folder_id, COUNT(*)::int AS total FROM accessible_apps GROUP BY folder_id
  ),
  folder_stats AS (
    SELECT f.id, f.name, f.created_by AS owner_id, f.updated_at AS folder_updated_at,
           COUNT(va.id)::int AS filtered_count,
           COALESCE(MAX(ac.total),0) AS accessible_count,
           MAX(va.activity_at) AS app_activity_at,
           MAX(va.last_modified_at) AS app_modified_at,
           MAX(va.last_viewed_at) AS last_viewed_at,
           (ARRAY_AGG(va.modified_by_id ORDER BY va.last_modified_at DESC NULLS LAST))[1] AS modified_by_id
    FROM folders f
    LEFT JOIN accessible_counts ac ON ac.folder_id = f.id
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
const ROOT_ENTRIES = `root_entries AS (
    SELECT ${FOLDER_COLUMNS}, 0 AS kind_order, pins.position AS pin_position
    FROM visible_folders vf LEFT JOIN pins ON pins.folder_id = vf.id
    UNION ALL
    SELECT ${APP_COLUMNS}, 1, pins.position
    FROM visible_apps va LEFT JOIN pins ON pins.app_id = va.id
    WHERE va.folder_id IS NULL OR pins.app_id IS NOT NULL
  )`;

export function rootPageQuery(s: DashboardScope, limit: number, offset: number): BuiltQuery {
  const p = new SqlParams();
  const sql = `${dashboardCtes(s, p)}, ${ROOT_ENTRIES}
    SELECT *, pin_position IS NOT NULL AS pinned FROM root_entries
    ORDER BY ${PIN_ORDER}, kind_order, sunk, ${entryOrder(s.sort)}
    LIMIT ${p.add(limit)} OFFSET ${p.add(offset)}`;
  return { sql, params: p.values };
}

// counts.folders / counts.apps are unpinned only; total = pinned + folders + apps.
export function rootCountsQuery(s: DashboardScope): BuiltQuery {
  const p = new SqlParams();
  const sql = `${dashboardCtes(s, p)}, ${ROOT_ENTRIES}
    SELECT COUNT(*) FILTER (WHERE pin_position IS NOT NULL)::int AS pinned,
           COUNT(*) FILTER (WHERE pin_position IS NULL AND kind = 'folder')::int AS folders,
           COUNT(*) FILTER (WHERE pin_position IS NULL AND kind = 'app')::int AS apps
    FROM root_entries`;
  return { sql, params: p.values };
}

export function folderHeaderQuery(s: DashboardScope, folderId: string): BuiltQuery {
  const p = new SqlParams();
  const ctes = dashboardCtes(s, p);
  const folder = p.add(folderId);
  const sql = `${ctes}
    SELECT vf.id, vf.name, c.total, c.pinned
    FROM visible_folders vf
    CROSS JOIN LATERAL (
      SELECT COUNT(*)::int AS total, COUNT(pins.app_id)::int AS pinned
      FROM visible_apps va LEFT JOIN pins ON pins.app_id = va.id
      WHERE va.folder_id = vf.id
    ) c
    WHERE vf.id = ${folder}`;
  return { sql, params: p.values };
}

export function folderPageQuery(s: DashboardScope, folderId: string, limit: number, offset: number): BuiltQuery {
  const p = new SqlParams();
  const ctes = dashboardCtes(s, p);
  const sql = `${ctes}
    SELECT *, pin_position IS NOT NULL AS pinned FROM (
      SELECT ${APP_COLUMNS}, pins.position AS pin_position
      FROM visible_apps va LEFT JOIN pins ON pins.app_id = va.id
      WHERE va.folder_id = ${p.add(folderId)}
    ) e
    ORDER BY ${PIN_ORDER}, ${entryOrder(s.sort)}
    LIMIT ${p.add(limit)} OFFSET ${p.add(offset)}`;
  return { sql, params: p.values };
}

// Pinned matches (by position), then folders (by rank), then apps grouped by their folder
// (folder rank, name, id), strays last.
function searchMatchesCte(search: string, p: SqlParams): string {
  const pattern = p.add(likePattern(search));
  return `matches AS (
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

export function searchPageQuery(s: DashboardScope, search: string, limit: number, offset: number): BuiltQuery {
  const p = new SqlParams();
  const sql = `${dashboardCtes(s, p)}, ${searchMatchesCte(search, p)}
    SELECT *, pin_position IS NOT NULL AS pinned FROM matches
    ORDER BY ${PIN_ORDER}, kind_order, sunk, (folder_id IS NULL), ${groupOrder(s.sort)}, ${entryOrder(s.sort)}
    LIMIT ${p.add(limit)} OFFSET ${p.add(offset)}`;
  return { sql, params: p.values };
}

// counts.folders / counts.apps are unpinned only; total = pinned + folders + apps.
export function searchCountsQuery(s: DashboardScope, search: string): BuiltQuery {
  const p = new SqlParams();
  const sql = `${dashboardCtes(s, p)}, ${searchMatchesCte(search, p)}
    SELECT COUNT(*) FILTER (WHERE pin_position IS NOT NULL)::int AS pinned,
           COUNT(*) FILTER (WHERE pin_position IS NULL AND kind = 'folder')::int AS folders,
           COUNT(*) FILTER (WHERE pin_position IS NULL AND kind = 'app')::int AS apps
    FROM matches`;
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
