import type { EntityManager } from 'typeorm';
import { isUUID } from 'class-validator';
import type { TableSchemaSnapshot } from './table-schema-snapshot';

export interface ForeignKeyParent {
  internalTableId: string;
  coRelationId: string;
  tableName: string;
  deleted: boolean;
}

// A pulled key can name a table this workspace never had. The row keeps git's id, marked, so push writes it back.
const ABSENT_PARENT = 'git:';
export const absentParentId = (coRelationId: string) => `${ABSENT_PARENT}${coRelationId}`;

/** The co_relation_id of the table a recorded key names, given `findForeignKeyParents` of those ids. */
export const parentCoRelationId = (id: string, parents: Map<string, ForeignKeyParent>): string | undefined =>
  id.startsWith(ABSENT_PARENT) ? id.slice(ABSENT_PARENT.length) : parents.get(id)?.coRelationId;

/**
 * The table behind each foreign key parent a migration's snapshot names (see foreign-key-parents.ts).
 * Keyed by the id the snapshot holds: a relation id, or - for a table that has no relation yet - the
 * table's own id, or the marker of a parent the workspace didn't have when the line was pulled. The snapshot's
 * relation may belong to another branch; `branchId` is the branch the key is being read or replayed on, which
 * decides the parent's name and whether it was dropped.
 *
 * Includes dropped tables and dummy rows, flagged `deleted`: the key was bound to that table, and saying it is
 * gone beats saying nothing resolves. A dummy is named by its co_relation_id. An id the workspace does not own is
 * omitted, never passed through.
 */
export async function findForeignKeyParents(
  manager: EntityManager,
  organizationId: string,
  relationIds: string[],
  branchId: string
): Promise<Map<string, ForeignKeyParent>> {
  const ids = [...new Set(relationIds.filter((relationId) => isUUID(relationId)))];
  const markers = [...new Set(relationIds.filter((id) => id.startsWith(ABSENT_PARENT)))];
  if (!ids.length && !markers.length) return new Map();

  const rows: Array<{ key: string; id: string; co_relation_id: string; table_name: string; deleted: boolean }> =
    await manager.query(
      // The first lookup spans every branch, dropped relations included: dropped_at is judged on `branchId` below.
      `WITH parents AS (
         SELECT r.id::text AS key, r.internal_table_id AS table_id
         FROM internal_table_relations r
         WHERE r.id = ANY($1::uuid[])
         UNION ALL
         SELECT it.id::text AS key, it.id AS table_id
         FROM internal_tables it
         WHERE it.id = ANY($1::uuid[])
           AND NOT EXISTS (SELECT 1 FROM internal_table_relations r WHERE r.internal_table_id = it.id)
         UNION ALL
         SELECT $4 || it.co_relation_id AS key, it.id AS table_id
         FROM internal_tables it
         WHERE $4 || it.co_relation_id = ANY($5::text[])
       )
       SELECT p.key, it.id, it.co_relation_id,
              -- A table dropped here but alive elsewhere gave up its name: report the one it had.
              CASE WHEN it.is_dummy THEN it.co_relation_id::text
                   ELSE replace(COALESCE(target.table_name, it.table_name), '_' || it.id, '') END AS table_name,
              (it.deleted_at IS NOT NULL
                OR it.is_dummy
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
       WHERE it.organization_id = $2
       -- One co_relation_id can have a table dropped earlier too: the live one comes last and wins.
       ORDER BY it.deleted_at DESC NULLS LAST`,
      [ids, organizationId, branchId, ABSENT_PARENT, markers]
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

/**
 * Every branch reads the same migration rows, so a recorded snapshot names the default branch's relation of each
 * parent that has one: it outlives the authoring branch, and an older release can still resolve it.
 */
export async function preferDefaultBranchParents(
  manager: EntityManager,
  schema: TableSchemaSnapshot
): Promise<TableSchemaSnapshot> {
  if (!schema?.foreign_keys?.length) return schema;
  const rows: Array<{ id: string; default_id: string }> = await manager.query(
    `SELECT r.id, main.id AS default_id
       FROM internal_table_relations r
       JOIN internal_tables it ON it.id = r.internal_table_id
       JOIN organization_git_sync_branches wb ON wb.organization_id = it.organization_id AND wb.is_default
       JOIN app_environments e ON e.organization_id = it.organization_id AND e.priority = 1
       JOIN internal_table_relations main
         ON main.internal_table_id = it.id AND main.branch_id = wb.id AND main.environment_id = e.id
            AND main.dropped_at IS NULL
      WHERE r.id = ANY($1::uuid[])`,
    [schema.foreign_keys.map((key) => key.referenced_table).filter((id) => isUUID(id))]
  );
  const defaults = new Map(rows.map((row) => [row.id, row.default_id]));
  return {
    ...schema,
    foreign_keys: schema.foreign_keys.map((key) => ({
      ...key,
      referenced_table: defaults.get(key.referenced_table) ?? key.referenced_table,
    })),
  };
}
