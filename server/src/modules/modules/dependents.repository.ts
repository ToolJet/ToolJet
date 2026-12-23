import { EntityManager } from 'typeorm';
import { DependentPagination, pageDependentUses } from '@modules/apps/dashboard/dependent-grouping';
import { appVersionOnBranch } from '@helpers/branch_scope.helper';
import { readableJson } from '@helpers/readable-json.helper';
import { DRAFT_SENTINEL } from '@modules/versions/ref-sentinels';
import { modulePinResolutionSql } from './dependents.pin';

// One consumer app and one stored pin: an app that embeds several versions of the module yields one row per pin.
export interface ModuleUseRow {
  id: string;
  type: string;
  slug: string;
  name: string | null;
  owner_id: string | null;
  owner_first_name: string | null;
  owner_last_name: string | null;
  folder_id: string | null;
  pin: string;
  use_branch_id: string;
  in_released_version: boolean;
}

export interface ModuleVersionRow {
  id: string;
  name: string;
  module_reference_id: string | null;
  branch_id: string | null;
  version_type: string;
  status: string;
  is_synced: boolean;
}

export interface ModuleUsesParams {
  moduleId: string;
  coRelationId: string;
  organizationId: string;
  branchId: string;
  defaultBranchId: string;
  allBranches: boolean;
  checkReleased: boolean;
  types: string[];
  search?: string;
}

export interface ModuleViewersSqlOptions {
  organizationId: string;
  // A predicate on `ca.type`.
  types: string;
  // A predicate on `av` (the branch scope), or empty for every branch.
  scope: string;
  defaultBranchId: string;
  // Extra predicates on `ca`, `av` and `j.p` (the readable properties), or empty.
  where?: string;
}

// Every ModuleViewer in saved, hydrated versions of apps and modules of the workspace: one row per component with its
// consumer app, the module it points at (`co_relation_id`) and the stored pin (the draft sentinel in `value`, else `versionName`, else `value`: the
// one the ModuleViewer reads). The module list count and the dependents lookup share it, so they cannot disagree. Callers pass
// their own placeholders (named for the query builder, positional for raw SQL).
export function moduleViewersSql(o: ModuleViewersSqlOptions): string {
  const props = readableJson('c.properties', 'jsonb');
  return `(
    SELECT av.app_id, COALESCE(av.branch_id, ${o.defaultBranchId}) AS branch_id,
           (av.id = ca.current_version_id) AS is_released,
           j.p -> 'moduleAppId' ->> 'value' AS co_relation_id,
           CASE WHEN j.p -> 'moduleVersionId' ->> 'value' = '${DRAFT_SENTINEL}' THEN '${DRAFT_SENTINEL}'
                ELSE COALESCE(NULLIF(j.p -> 'moduleVersionId' ->> 'versionName', ''), j.p -> 'moduleVersionId' ->> 'value', '')
           END AS pin
    FROM components c
    JOIN pages pg ON pg.id = c.page_id
    JOIN app_versions av ON av.id = pg.app_version_id
    JOIN apps ca ON ca.id = av.app_id
    CROSS JOIN LATERAL (SELECT ${props} AS p) j
    WHERE c.type = 'ModuleViewer'
      AND ca.organization_id = ${o.organizationId}
      AND ${o.types}
      AND av.is_stub = false
      ${o.scope ? `AND ${o.scope}` : ''}
      ${o.where ? `AND ${o.where}` : ''}
  )`;
}

// A consumer on a branch where the module has no saved version of its own falls back to the default-branch module.
// `consumerBranch` is a SQL expression; the module is bound as `:moduleId`.
function fallsBackToDefaultBranch(consumerBranch: string): string {
  return `NOT EXISTS (
    SELECT 1 FROM app_versions own WHERE own.app_id = :moduleId AND own.branch_id = ${consumerBranch} AND own.is_stub = false
  )`;
}

// Every ModuleViewer pointing at the module (by co_relation_id) in saved, hydrated versions of apps and modules in
// the workspace, grouped to one row per app and stored pin, sorted by name then id. The pin is the one runtime reads
// (see above). Branch scope matches the delete guard; `allBranches` is the scope of a delete that
// removes every branch. On the default branch, a consumer on a branch where the module has no saved version of its
// own also counts: it falls back to the default-branch module.
function moduleUsesQuery(manager: EntityManager, p: ModuleUsesParams) {
  const onScope =
    p.branchId === p.defaultBranchId
      ? `(${appVersionOnBranch('av', 'branchId')} OR ${fallsBackToDefaultBranch('av.branch_id')})`
      : appVersionOnBranch('av', 'branchId');
  const viewers = moduleViewersSql({
    organizationId: ':organizationId',
    types: 'ca.type IN (:...types)',
    scope: p.allBranches ? '' : onScope,
    defaultBranchId: ':defaultBranchId',
    where: `ca.id <> :moduleId AND j.p -> 'moduleAppId' ->> 'value' = :coRelationId`,
  });
  // Name source: the version on the branch first, then any version; stubs last.
  const meta = `(
    SELECT DISTINCT ON (mv.app_id) mv.app_id, mv.app_name, mv.slug FROM app_versions mv
    WHERE mv.app_id IN (SELECT vv.app_id FROM ${viewers} vv)
    ORDER BY mv.app_id, (NOT ${appVersionOnBranch('mv', 'branchId')}) ASC, mv.is_stub ASC, mv.updated_at DESC
  )`;
  const name = 'COALESCE(meta.app_name, a.name)';
  const uses = `(
    SELECT v.app_id, v.pin,
           (array_agg(v.branch_id ORDER BY (v.branch_id = :defaultBranchId) DESC, v.branch_id))[1] AS use_branch_id,
           ${p.checkReleased ? 'bool_or(v.is_released)' : 'FALSE'} AS in_released_version
    FROM ${viewers} v GROUP BY v.app_id, v.pin
  )`;
  const qb = manager
    .createQueryBuilder()
    .select([
      'a.id AS id',
      'a.type AS type',
      'COALESCE(meta.slug, a.slug) AS slug',
      `${name} AS name`,
      'u.id AS owner_id',
      'u.first_name AS owner_first_name',
      'u.last_name AS owner_last_name',
      'fa.folder_id AS folder_id',
      'v.pin AS pin',
    ])
    .addSelect('v.use_branch_id', 'use_branch_id')
    .addSelect('v.in_released_version', 'in_released_version')
    .from(uses, 'v')
    .innerJoin('apps', 'a', 'a.id = v.app_id')
    .leftJoin(meta, 'meta', 'meta.app_id = a.id')
    .leftJoin('users', 'u', 'u.id = a.user_id')
    .leftJoin('folder_apps', 'fa', 'fa.app_id = a.id AND fa.branch_id = v.use_branch_id')
    .orderBy(name, 'ASC')
    .addOrderBy('a.id', 'ASC')
    .addOrderBy('v.pin', 'ASC')
    .setParameters({
      moduleId: p.moduleId,
      coRelationId: p.coRelationId,
      organizationId: p.organizationId,
      branchId: p.branchId,
      defaultBranchId: p.defaultBranchId,
      types: p.types,
    });
  if (p.search) {
    qb.where(`${name} ILIKE :search`, { search: `%${p.search.replace(/[\\%_]/g, '\\$&')}%` });
  }
  return qb;
}

export async function findModuleUses(manager: EntityManager, p: ModuleUsesParams): Promise<ModuleUseRow[]> {
  return moduleUsesQuery(manager, p).getRawMany<ModuleUseRow>();
}

export function findModuleDependents(
  manager: EntityManager,
  p: ModuleUsesParams & DependentPagination & { currentVersionId: string | null; version?: string }
) {
  return pageDependentUses<ModuleUseRow>(
    manager,
    moduleUsesQuery(manager, p).orderBy(),
    p.defaultBranchId,
    p,
    (params) => modulePinResolutionSql(params, p, p.version)
  );
}

// Git-sync stub apps (a version with no content in the database yet) that could embed the module, in the same scope:
// on the default branch, a stub on a branch where the module has no version of its own counts too.
export async function countUnhydratedConsumers(
  manager: EntityManager,
  p: Pick<ModuleUsesParams, 'moduleId' | 'organizationId' | 'branchId' | 'defaultBranchId' | 'allBranches'>
): Promise<number> {
  const onBranch = appVersionOnBranch('sv', 'branchId');
  const scope =
    p.branchId === p.defaultBranchId ? `(${onBranch} OR ${fallsBackToDefaultBranch('sv.branch_id')})` : onBranch;
  const row = await manager
    .createQueryBuilder()
    .select('COUNT(DISTINCT sv.app_id)::int', 'unhydrated')
    .from('app_versions', 'sv')
    .innerJoin('apps', 'sa', 'sa.id = sv.app_id')
    .where('sa.organization_id = :organizationId', { organizationId: p.organizationId })
    .andWhere('sa.type IN (:...types)', { types: ['front-end', 'module'] })
    .andWhere('sa.id <> :moduleId', { moduleId: p.moduleId })
    .andWhere('sv.is_stub = true')
    .andWhere(p.allBranches ? 'TRUE' : scope, { branchId: p.branchId })
    .getRawOne<{ unhydrated: number }>();
  return row?.unhydrated ?? 0;
}

// The saved versions of the module a stored pin can name: a version name, a module_reference_id or a legacy version id.
// Compared as text, so a legacy free-text pin never reaches a uuid cast.
export async function findModuleVersionsForPins(
  manager: EntityManager,
  moduleId: string,
  pins: string[]
): Promise<ModuleVersionRow[]> {
  if (pins.length === 0) return [];
  return manager.query(
    `SELECT id, name, module_reference_id, branch_id, version_type, status, is_synced
     FROM app_versions
     WHERE app_id = $1 AND is_stub = false
       AND (name = ANY($2::text[]) OR module_reference_id::text = ANY($2::text[]) OR id::text = ANY($2::text[]))`,
    [moduleId, pins]
  );
}

// The module's name from its versions, for a module whose legacy `apps.name` is NULL.
export async function findModuleName(manager: EntityManager, moduleId: string): Promise<string | null> {
  const [row] = await manager.query(
    `SELECT app_name FROM app_versions WHERE app_id = $1 AND app_name IS NOT NULL ORDER BY updated_at DESC LIMIT 1`,
    [moduleId]
  );
  return row?.app_name ?? null;
}
