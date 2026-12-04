import type { InternalTableMigration } from '@entities/internal_table_migration.entity';
import type { TableSchemaSnapshot } from './table-schema-snapshot';

/**
 * A migration records its foreign key's parent by display name, and a display name changes when the
 * parent is renamed - or is taken by another table once the parent is renamed or dropped. The
 * snapshot taken right after the migration ran (`resulting_schema`) holds what Postgres actually
 * bound the key to: the parent's relation id. That is the identity to follow; the recorded name is
 * for display only.
 *
 * Pure - no lookups. Turning a relation id into a table is the relation resolver's job.
 */

export interface RecordedForeignKey {
  column_names: string[];
  referenced_table_name: string;
  referenced_column_names: string[];
}

export interface MatchedForeignKey<T extends RecordedForeignKey> {
  request: T;
  referencedRelationId: string;
}

const keyOf = (columnNames: string[], referencedColumnNames: string[]) =>
  `${columnNames.join(',')}>${referencedColumnNames.join(',')}`;

/**
 * Pairs each foreign key a migration's request carries with the same key in its own snapshot - same
 * columns, same referenced columns, order included, since a composite key in another order is another
 * key. Fails closed when a key is missing or when two keys on the same columns point at different
 * parents: guessing from the name is the bug this exists to avoid.
 */
export function matchRecordedForeignKeys<T extends RecordedForeignKey>(
  requestKeys: T[],
  snapshot: TableSchemaSnapshot | null
): MatchedForeignKey<T>[] {
  return requestKeys.map((request) => {
    const key = keyOf(request.column_names, request.referenced_column_names);
    const parents = new Set(
      (snapshot?.foreign_keys ?? [])
        .filter((candidate) => keyOf(candidate.column_names, candidate.referenced_column_names) === key)
        .map((candidate) => candidate.referenced_table)
    );

    if (parents.size === 0) {
      throw new Error(
        `Foreign key on (${request.column_names.join(', ')}) is not in the migration's recorded schema, ` +
          `so its parent cannot be identified`
      );
    }
    if (parents.size > 1) {
      throw new Error(
        `Foreign key on (${request.column_names.join(', ')}) is ambiguous: ` +
          `the migration's recorded schema has it pointing at ${parents.size} different tables`
      );
    }
    return { request, referencedRelationId: [...parents][0] };
  });
}

/**
 * The relations a migration's foreign keys point at. Baseline and raw SQL migrations carry their
 * references by co_relation_id in `refs` instead, so they have none here.
 */
export function foreignKeyParentRelationIds(migration: InternalTableMigration): string[] {
  if (migration.kind !== 'structured') return [];
  const { request } = migration.payload as { request?: { foreign_keys?: RecordedForeignKey[] } };
  const matched = matchRecordedForeignKeys(request?.foreign_keys ?? [], migration.resultingSchema);
  return matched.map((match) => match.referencedRelationId);
}
