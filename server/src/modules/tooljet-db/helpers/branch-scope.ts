import { Logger, NotFoundException } from '@nestjs/common';
import { isUUID } from 'class-validator';
import type { EntityManager } from 'typeorm';
import { WorkspaceBranch } from '@entities/workspace_branch.entity';
import { RequestContext } from '@modules/request-context/service';

const logger = new Logger('TooljetDbBranch');

/** The branch this work is scoped to. A scoped id the workspace does not own is a 404, never the default. */
export async function resolveTjdbBranch(manager: EntityManager, organizationId: string): Promise<WorkspaceBranch> {
  const scope = RequestContext.tjdbBranch;
  if (scope === undefined) await assertUnscopedBranchAllowed(manager, organizationId);

  if (typeof scope === 'string') {
    const scoped = isUUID(scope)
      ? await manager.findOne(WorkspaceBranch, { where: { id: scope, organizationId } })
      : null;
    if (!scoped) throw new NotFoundException('Branch not found');
    return scoped;
  }

  const branch = await manager.findOne(WorkspaceBranch, { where: { organizationId, isDefault: true } });
  if (!branch) throw new NotFoundException('Workspace has no default branch');
  return branch;
}

/**
 * No scope means an entry point forgot RequestContext.runWithTjdbBranch. The default branch is only a safe
 * answer for a workspace with no other branch; tests always fail, so the miss is found before production.
 */
async function assertUnscopedBranchAllowed(manager: EntityManager, organizationId: string): Promise<void> {
  const error = new Error(`ToolJet Database branch is not set (workspace ${organizationId})`);
  const mustThrow =
    process.env.NODE_ENV === 'test' ||
    (await manager.count(WorkspaceBranch, { where: { organizationId, isDefault: false } })) > 0;
  if (mustThrow) throw error;
  logger.error(error.message, error.stack);
}

/** The registry name of a table the default branch doesn't have, which leaves the real name free there. */
export const offDefaultTableName = (tableName: string, tableId: string) => `${tableName}_${tableId}`;

/**
 * True when the `internal_tables` row aliased `it` exists on a branch: it has a live relation there, or - on the
 * default branch only - no relation anywhere yet (see the resolver's tablesWithoutRelations). A dummy row never is.
 */
export const liveOnBranchSql = (branchParam: string, isDefaultParam: string) =>
  `(EXISTS (SELECT 1 FROM internal_table_relations live
             WHERE live.internal_table_id = it.id AND live.branch_id = ${branchParam} AND live.dropped_at IS NULL)
    OR (${isDefaultParam}::boolean AND NOT it.is_dummy
        AND NOT EXISTS (SELECT 1 FROM internal_table_relations any_relation
                         WHERE any_relation.internal_table_id = it.id)))`;

/** True when no branch has the `internal_tables` row aliased `it` any more. A dummy, never here, has no relation. */
export const deletedEverywhereSql = `(it.deleted_at IS NOT NULL
    OR (EXISTS (SELECT 1 FROM internal_table_relations r WHERE r.internal_table_id = it.id)
        AND NOT EXISTS (SELECT 1 FROM internal_table_relations r
                         WHERE r.internal_table_id = it.id AND r.dropped_at IS NULL)))`;

/**
 * Tables the branch dropped, under these co_relation_ids or all of them. A row soft deleted without the branch ever
 * having it is not among them, and neither is a table the branch has again under the same co_relation_id.
 */
export function findTablesDroppedOnBranch(
  manager: EntityManager,
  organizationId: string,
  branchId: string,
  coRelationIds: string[] | null = null
): Promise<{ id: string; co_relation_id: string | null; name: string }[]> {
  return manager.query(
    `SELECT it.id, it.co_relation_id::text AS co_relation_id,
            replace(COALESCE(r.table_name, it.table_name), '_' || it.id, '') AS name
       FROM internal_tables it
       JOIN internal_table_relations r ON r.internal_table_id = it.id AND r.branch_id = $2
       JOIN app_environments e ON e.id = r.environment_id AND e.priority = 1
      WHERE it.organization_id = $1 AND ($3::uuid[] IS NULL OR it.co_relation_id = ANY($3::uuid[]))
        AND (r.dropped_at IS NOT NULL OR it.deleted_at IS NOT NULL)
        AND NOT EXISTS (
          SELECT 1 FROM internal_tables again
            JOIN internal_table_relations live
              ON live.internal_table_id = again.id AND live.branch_id = $2 AND live.dropped_at IS NULL
            JOIN app_environments dev ON dev.id = live.environment_id AND dev.priority = 1
           WHERE again.organization_id = $1 AND again.co_relation_id = it.co_relation_id AND again.deleted_at IS NULL)
      ORDER BY it.deleted_at DESC NULLS FIRST`,
    [organizationId, branchId, coRelationIds]
  );
}

/** Which of `ids` the default branch still has: the only tables a promote can ask for. */
export async function findTablesLiveOnDefault(
  manager: EntityManager,
  organizationId: string,
  ids: string[]
): Promise<string[]> {
  if (!ids.length) return [];
  const rows: { id: string }[] = await manager.query(
    `SELECT it.id
       FROM internal_tables it
       JOIN organization_git_sync_branches wb ON wb.organization_id = it.organization_id AND wb.is_default
      WHERE it.organization_id = $1 AND it.deleted_at IS NULL AND it.id::text = ANY($2::text[])
        AND ${liveOnBranchSql('wb.id', 'wb.is_default')}`,
    [organizationId, ids]
  );
  return rows.map((row) => row.id);
}

/**
 * Table ids by the development name each goes by on a branch (`null` = the default branch), for callers that hold
 * a saved query's own branch rather than a request scope.
 */
export async function findTableIdsByName(
  manager: EntityManager,
  organizationId: string,
  names: string[],
  branchId: string | null
): Promise<string[]> {
  if (!names.length) return [];
  const rows: { id: string }[] = await manager.query(
    `SELECT it.id
       FROM internal_tables it
       JOIN organization_git_sync_branches wb
         ON wb.organization_id = it.organization_id
        AND CASE WHEN $3::uuid IS NULL THEN wb.is_default ELSE wb.id = $3::uuid END
       LEFT JOIN (internal_table_relations r
                  JOIN app_environments e ON e.id = r.environment_id AND e.priority = 1)
         ON r.internal_table_id = it.id AND r.branch_id = wb.id AND r.dropped_at IS NULL
      WHERE it.organization_id = $1 AND it.deleted_at IS NULL
        AND COALESCE(r.table_name, it.table_name) = ANY($2::text[])
        AND ${liveOnBranchSql('wb.id', 'wb.is_default')}`,
    [organizationId, names, branchId]
  );
  return rows.map((row) => row.id);
}
