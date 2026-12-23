import { EntityManager } from 'typeorm';
import { DependentPagination, pageDependentUses } from '@modules/apps/dashboard/dependent-grouping';
import { appVersionOnBranch } from '@helpers/branch_scope.helper';
import { readableJson } from '@helpers/readable-json.helper';
import { WorkflowVersionRow, workflowPinResolutionSql } from './dependents.pin';

// One consumer app and one stored pin: an app that calls the workflow from several queries yields one row per pin.
export interface WorkflowUseRow {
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

export interface WorkflowUsesParams {
  workflowId: string;
  // Queries store the workflow's correlation id; rows from before it existed store its id.
  coRelationId: string | null;
  organizationId: string;
  branchId: string;
  defaultBranchId: string;
  allBranches: boolean;
  checkReleased?: boolean;
  // Only the rows on `branchId`: no default-branch fallback for consumers on a branch the workflow is not on.
  exactBranch?: boolean;
  types: string[];
  search?: string;
}

export interface WorkflowCallsSqlOptions {
  organizationId: string;
  // A predicate on `ca.type`.
  types: string;
  // A predicate on `av` (the branch scope), or empty for every branch.
  scope: string;
  defaultBranchId: string;
  // Extra predicates on `ca`, `av` and `j.o` (the readable query options), or empty.
  where?: string;
}

// The columns a Workflow query stores its target under: camelCase, or snake_case on legacy and imported rows, read as
// `readWorkflowQueryRefs` does. An empty or absent pin follows the released version.
const TARGET = `COALESCE(j.o ->> 'workflowId', j.o ->> 'workflow_id')`;
const PIN = `COALESCE(j.o ->> 'workflowVersionId', j.o ->> 'workflow_version_id', '')`;

// Every Workflow query in saved, hydrated versions of apps, modules and workflows of the workspace: one row per query
// with its consumer app, the workflow it targets (`ref`) and the stored pin. The workflow list count and the
// dependents lookup share it, so they cannot disagree. Callers pass their own placeholders (named for the query
// builder, positional for raw SQL).
export function workflowCallsSql(o: WorkflowCallsSqlOptions): string {
  return `(
    SELECT av.app_id, COALESCE(av.branch_id, ${o.defaultBranchId}) AS branch_id,
           (av.id = ca.current_version_id) AS is_released,
           ${TARGET} AS ref,
           ${PIN} AS pin
    FROM data_queries dq
    JOIN data_sources data_source ON data_source.id = dq.data_source_id AND data_source.kind = 'workflows'
      AND (data_source.organization_id = ${o.organizationId} OR data_source.organization_id IS NULL)
    JOIN app_versions av ON av.id = dq.app_version_id
    JOIN apps ca ON ca.id = av.app_id
    CROSS JOIN LATERAL (SELECT ${readableJson('dq.options', 'jsonb')} AS o) j
    WHERE ca.organization_id = ${o.organizationId}
      AND ${o.types}
      AND av.is_stub = false
      ${o.scope ? `AND ${o.scope}` : ''}
      ${o.where ? `AND ${o.where}` : ''}
  )`;
}

// A consumer on a branch where the workflow has no saved version of its own falls back to the default-branch workflow,
// so on the default branch it counts too. `consumerBranch` and `workflowId` are SQL expressions.
export function fallsBackToDefaultBranch(consumerBranch: string, workflowId: string): string {
  return `NOT EXISTS (
    SELECT 1 FROM app_versions own WHERE own.app_id = ${workflowId} AND own.branch_id = ${consumerBranch} AND own.is_stub = false
  )`;
}

// Every Workflow query calling the workflow (by correlation id or id) in saved, hydrated versions of apps, modules and
// workflows of the workspace, grouped to one row per app and stored pin, sorted by name then id. The workflow itself
// never counts. Branch scope is the caller's; `allBranches` is the scope of a delete that removes every branch. On the
// default branch, a consumer on a branch where the workflow has no saved version of its own also counts.
function workflowUsesQuery(manager: EntityManager, p: WorkflowUsesParams) {
  const refs = [p.workflowId, p.coRelationId].filter(Boolean);
  const onScope =
    p.branchId === p.defaultBranchId && !p.exactBranch
      ? `(${appVersionOnBranch('av', 'branchId')} OR ${fallsBackToDefaultBranch('av.branch_id', ':workflowId')})`
      : appVersionOnBranch('av', 'branchId');
  const calls = workflowCallsSql({
    organizationId: ':organizationId',
    types: 'ca.type IN (:...types)',
    scope: p.allBranches ? '' : onScope,
    defaultBranchId: ':defaultBranchId',
    where: `ca.id <> :workflowId AND ${TARGET} IN (:...refs)`,
  });
  // Name source: the version on the branch first, then any version; stubs last.
  const meta = `(
    SELECT DISTINCT ON (mv.app_id) mv.app_id, mv.app_name, mv.slug FROM app_versions mv
    WHERE mv.app_id IN (SELECT vv.app_id FROM ${calls} vv)
    ORDER BY mv.app_id, (NOT ${appVersionOnBranch('mv', 'branchId')}) ASC, mv.is_stub ASC, mv.updated_at DESC
  )`;
  const name = 'COALESCE(meta.app_name, a.name)';
  const uses = `(
    SELECT v.app_id, v.pin,
           (array_agg(v.branch_id ORDER BY (v.branch_id = :defaultBranchId) DESC, v.branch_id))[1] AS use_branch_id,
           ${p.checkReleased ? 'bool_or(v.is_released)' : 'FALSE'} AS in_released_version
    FROM ${calls} v GROUP BY v.app_id, v.pin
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
      workflowId: p.workflowId,
      refs,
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

export async function findWorkflowUses(manager: EntityManager, p: WorkflowUsesParams): Promise<WorkflowUseRow[]> {
  return workflowUsesQuery(manager, p).getRawMany<WorkflowUseRow>();
}

export function findWorkflowDependents(
  manager: EntityManager,
  p: WorkflowUsesParams & DependentPagination & { currentVersionId: string | null; version?: string }
) {
  return pageDependentUses<WorkflowUseRow>(
    manager,
    workflowUsesQuery(manager, p).orderBy(),
    p.defaultBranchId,
    p,
    (params) => workflowPinResolutionSql(params, p, p.version)
  );
}

// Git-sync stub apps (a version with no content in the database yet) that could call the workflow, in the same scope:
// on the default branch, a stub on a branch where the workflow has no version of its own counts too.
export async function countUnhydratedConsumers(
  manager: EntityManager,
  p: Pick<WorkflowUsesParams, 'workflowId' | 'organizationId' | 'branchId' | 'defaultBranchId' | 'allBranches'>
): Promise<number> {
  const onBranch = appVersionOnBranch('sv', 'branchId');
  const scope =
    p.branchId === p.defaultBranchId
      ? `(${onBranch} OR ${fallsBackToDefaultBranch('sv.branch_id', ':workflowId')})`
      : onBranch;
  const row = await manager
    .createQueryBuilder()
    .select('COUNT(DISTINCT sv.app_id)::int', 'unhydrated')
    .from('app_versions', 'sv')
    .innerJoin('apps', 'sa', 'sa.id = sv.app_id')
    .where('sa.organization_id = :organizationId', { organizationId: p.organizationId })
    .andWhere('sa.type IN (:...types)', { types: ['front-end', 'module', 'workflow'] })
    .andWhere('sa.id <> :workflowId', { workflowId: p.workflowId })
    .andWhere('sv.is_stub = true')
    .andWhere(p.allBranches ? 'TRUE' : scope, { branchId: p.branchId })
    .getRawOne<{ unhydrated: number }>();
  return row?.unhydrated ?? 0;
}

// The default-branch saved versions a named pin can match, as a query run resolves it (`resolveWorkflowRef`).
export async function findWorkflowVersionsForPins(
  manager: EntityManager,
  workflowId: string,
  defaultBranchId: string,
  names: string[]
): Promise<WorkflowVersionRow[]> {
  if (names.length === 0) return [];
  return manager.query(
    `SELECT id, name, status
     FROM app_versions
     WHERE app_id = $1 AND branch_id = $2 AND is_stub = false AND version_type = 'version' AND name = ANY($3::text[])`,
    [workflowId, defaultBranchId, names]
  );
}

export async function findVersionName(manager: EntityManager, versionId: string | null): Promise<string | null> {
  if (!versionId) return null;
  const [row] = await manager.query(`SELECT name FROM app_versions WHERE id = $1`, [versionId]);
  return row?.name ?? null;
}

// The workflow's name from its versions: `apps.name` is empty for workflows created since the name moved there.
export async function findWorkflowName(manager: EntityManager, workflowId: string): Promise<string | null> {
  const [row] = await manager.query(
    `SELECT app_name FROM app_versions WHERE app_id = $1 AND app_name IS NOT NULL ORDER BY updated_at DESC LIMIT 1`,
    [workflowId]
  );
  return row?.app_name ?? null;
}

// How the workflow can be started, as plain counts: schedules (a legacy row has no `app_id`) and the branches on
// which the webhook is enabled (enablement is version state, fanned across a branch's versions).
export async function countWorkflowTriggers(
  manager: EntityManager,
  workflowId: string,
  defaultBranchId: string
): Promise<{ schedules: number; webhooks: number }> {
  const [row] = await manager.query(
    `SELECT
       (SELECT COUNT(*)::int FROM workflow_schedules ws
         LEFT JOIN app_versions sv ON sv.id = ws.workflow_id
         WHERE COALESCE(ws.app_id, sv.app_id) = $1) AS schedules,
       (SELECT COUNT(DISTINCT COALESCE(v.branch_id, $2::uuid))::int FROM app_versions v
         JOIN apps a ON a.id = v.app_id
         WHERE v.app_id = $1 AND v.is_stub = false AND COALESCE(v.workflow_enabled, a.workflow_enabled)) AS webhooks`,
    [workflowId, defaultBranchId]
  );
  return { schedules: row.schedules, webhooks: row.webhooks };
}
