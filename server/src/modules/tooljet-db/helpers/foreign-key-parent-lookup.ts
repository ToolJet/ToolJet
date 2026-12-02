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
 * table's own id.
 *
 * Includes dropped (soft-deleted) tables, flagged `deleted`: the key was bound to that table, so
 * callers can tell a dropped parent from one that never existed. An id the workspace does not own is omitted,
 * never passed through.
 */
export async function findForeignKeyParents(
  manager: EntityManager,
  organizationId: string,
  relationIds: string[]
): Promise<Map<string, ForeignKeyParent>> {
  const ids = [...new Set(relationIds.filter((relationId) => isUUID(relationId)))];
  if (!ids.length) return new Map();

  const rows: Array<{ key: string; id: string; co_relation_id: string; table_name: string; deleted_at: Date | null }> =
    await manager.query(
      `SELECT r.id AS key, it.id, it.co_relation_id, it.table_name, it.deleted_at
       FROM internal_table_relations r
       JOIN internal_tables it ON it.id = r.internal_table_id
       WHERE r.id = ANY($1::uuid[]) AND it.organization_id = $2
       UNION ALL
       SELECT it.id AS key, it.id, it.co_relation_id, it.table_name, it.deleted_at
       FROM internal_tables it
       WHERE it.id = ANY($1::uuid[]) AND it.organization_id = $2
         AND NOT EXISTS (SELECT 1 FROM internal_table_relations r WHERE r.internal_table_id = it.id)`,
      [ids, organizationId]
    );

  return new Map(
    rows.map((row) => [
      row.key,
      {
        internalTableId: row.id,
        coRelationId: row.co_relation_id,
        tableName: row.table_name,
        deleted: row.deleted_at !== null,
      },
    ])
  );
}
