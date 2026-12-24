import type { EntityManager } from 'typeorm';
import { isUUID } from 'class-validator';

export interface ForeignKeyParent {
  internalTableId: string;
  coRelationId: string;
  tableName: string;
  deleted: boolean;
}

/**
 * The table behind each foreign key parent a migration's snapshot names (see foreign-key-parents.ts).
 * Keyed by the id the snapshot holds: a relation id, or - for a table that has no relation yet - the
 * table's own id. The snapshot's relation may belong to another branch; `branchId` is the branch the
 * key is being read or replayed on, which decides the parent's name and whether it was dropped.
 *
 * Includes dropped tables, flagged `deleted`: the key was bound to that table, and saying it was
 * dropped beats saying nothing resolves. An id the workspace does not own is omitted, never passed
 * through.
 */
export async function findForeignKeyParents(
  manager: EntityManager,
  organizationId: string,
  relationIds: string[],
  branchId: string
): Promise<Map<string, ForeignKeyParent>> {
  const ids = [...new Set(relationIds.filter((relationId) => isUUID(relationId)))];
  if (!ids.length) return new Map();

  const rows: Array<{ key: string; id: string; co_relation_id: string; table_name: string; deleted: boolean }> =
    await manager.query(
      // The first lookup spans every branch, dropped relations included: dropped_at is judged on `branchId` below.
      `WITH parents AS (
         SELECT r.id AS key, r.internal_table_id AS table_id
         FROM internal_table_relations r
         WHERE r.id = ANY($1::uuid[])
         UNION ALL
         SELECT it.id AS key, it.id AS table_id
         FROM internal_tables it
         WHERE it.id = ANY($1::uuid[])
           AND NOT EXISTS (SELECT 1 FROM internal_table_relations r WHERE r.internal_table_id = it.id)
       )
       SELECT p.key, it.id, it.co_relation_id,
              -- A table dropped here but alive elsewhere gave up its name: report the one it had.
              replace(COALESCE(target.table_name, it.table_name), '_' || it.id, '') AS table_name,
              (it.deleted_at IS NOT NULL
                OR (target.id IS NULL AND EXISTS (
                      SELECT 1 FROM internal_table_relations gone
                       WHERE gone.internal_table_id = it.id AND gone.branch_id = $3 AND gone.dropped_at IS NOT NULL
                   ))) AS deleted
       FROM parents p
       JOIN internal_tables it ON it.id = p.table_id
       LEFT JOIN LATERAL (
         SELECT live.id, live.table_name
         FROM internal_table_relations live
         JOIN app_environments e ON e.id = live.environment_id
         WHERE live.internal_table_id = it.id AND live.branch_id = $3 AND live.dropped_at IS NULL
         ORDER BY e.priority
         LIMIT 1
       ) target ON true
       WHERE it.organization_id = $2`,
      [ids, organizationId, branchId]
    );

  return new Map(
    rows.map((row) => [
      row.key,
      {
        internalTableId: row.id,
        coRelationId: row.co_relation_id,
        tableName: row.table_name,
        deleted: row.deleted,
      },
    ])
  );
}
