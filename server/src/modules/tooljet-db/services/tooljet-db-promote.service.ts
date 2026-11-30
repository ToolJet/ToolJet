import { ForbiddenException, Injectable } from '@nestjs/common';
import { EntityManager, In } from 'typeorm';
import { InternalTable } from '@entities/internal_table.entity';
import { InternalTableRelation } from '@entities/internal_table_relation.entity';
import { InternalTableMigration } from '@entities/internal_table_migration.entity';
import { InternalTableMigrationApplication } from '@entities/internal_table_migration_application.entity';
import type { StructuredMigrationPayload } from './tooljet-db-migration-recorder.service';

export type PromoteResult = {
  promoted_to: string;
  environment_id: string;
  relation_id: string;
  applied_migrations: number;
};

export type PreviewResult = {
  target_environment: { id: string; name: string; priority: number };
  target_relation_exists: boolean;
  missing_migrations: Array<{
    id: string;
    kind: string;
    action?: string;
    name: string | null;
    // Position in the table's full migration chain, not the index of this missing subset -
    // see getMigrationNumbers.
    migrationNumber: number;
    created_at: Date;
    created_by: string | null;
    sql: string | null;
  }>;
};

/**
 * Computes the list of migrations that are applied in the `source` environment but not in the `target` environment.
 *
 * The migrations `source` has confirmed that `target` has not, ordered by `(sequence, id)`.
 *
 * "Confirmed" is `applied_at IS NOT NULL` on the application row — never a high-water mark. The set
 * difference is done in SQL: an inner join to the source's applied rows, an anti-join to the
 * target's. A `target` with zero confirmed applications (a fresh relation, or one left behind by a
 * crash mid-promote) therefore yields the entire chain, which is exactly what replaying into it
 * expects. `targetRelation` is nullable — preview calls this before any target relation exists, and
 * "no target row" means the same thing as "target row with nothing confirmed": the whole chain.
 *
 * Exported as a free function, not a method: promote-preview needs it without pulling in the whole
 * promote service, and it is a pure query with no service state.
 */
export async function computeMissingMigrations(
  internalTableId: string,
  sourceRelation: InternalTableRelation,
  targetRelation: InternalTableRelation | null,
  manager: EntityManager
): Promise<InternalTableMigration[]> {
  const query = manager
    .createQueryBuilder(InternalTableMigration, 'm')
    .innerJoin(
      InternalTableMigrationApplication,
      'src',
      'src.migration_id = m.id AND src.relation_id = :sourceRelationId AND src.applied_at IS NOT NULL',
      { sourceRelationId: sourceRelation.id }
    )
    .where('m.internal_table_id = :internalTableId', { internalTableId })
    .orderBy('m.sequence', 'ASC')
    .addOrderBy('m.id', 'ASC');

  if (targetRelation) {
    query
      .leftJoin(
        InternalTableMigrationApplication,
        'tgt',
        'tgt.migration_id = m.id AND tgt.relation_id = :targetRelationId AND tgt.applied_at IS NOT NULL',
        { targetRelationId: targetRelation.id }
      )
      .andWhere('tgt.migration_id IS NULL');
  }

  return query.getMany();
}

/**
 * The other tables a set of migrations needs to exist in the target environment before they can
 * replay: foreign keys embedded in structured migrations (by display name, how replay resolves
 * them) and the `refs` map of baseline and raw SQL migrations (by co_relation_id).
 *
 * Pure - names the references without looking them up.
 */
export function referencedTablesOf(migrations: InternalTableMigration[]): {
  tableNames: string[];
  coRelationIds: string[];
} {
  const tableNames = new Set<string>();
  const coRelationIds = new Set<string>();
  for (const migration of migrations) {
    if (migration.kind === 'structured') {
      const { request } = migration.payload as StructuredMigrationPayload<{
        foreign_keys?: Array<{ referenced_table_name: string }>;
      }>;
      for (const foreignKey of request?.foreign_keys ?? []) tableNames.add(foreignKey.referenced_table_name);
    } else {
      const { refs } = migration.payload as { refs?: Record<string, string> };
      for (const coRelationId of Object.values(refs ?? {})) coRelationIds.add(coRelationId);
    }
  }
  return { tableNames: [...tableNames], coRelationIds: [...coRelationIds] };
}

/**
 * Display name -> table, for the names a stored foreign key refers to. A migration records its parent by the
 * name it had when the key was created, so a parent renamed since then is no longer found by its current name:
 * a name nothing carries now resolves to the table that was renamed away from it. A current name always wins.
 */
export async function findTablesByStoredName(
  organizationId: string,
  names: string[],
  manager: EntityManager,
  { includeRenamed = true }: { includeRenamed?: boolean } = {}
): Promise<Map<string, InternalTable>> {
  const byName = new Map<string, InternalTable>();
  if (!names.length) return byName;

  const current = await manager.find(InternalTable, { where: { organizationId, tableName: In(names) } });
  for (const table of current) byName.set(table.tableName, table);

  const unresolved = names.filter((name) => !byName.has(name));
  if (!unresolved.length || !includeRenamed) return byName;

  const renames: Array<{ internal_table_id: string; former_name: string }> = await manager
    .createQueryBuilder(InternalTableMigration, 'm')
    .innerJoin(InternalTable, 't', 't.id = m.internal_table_id')
    .select('m.internal_table_id', 'internal_table_id')
    .addSelect("m.payload->'request'->>'table_name'", 'former_name')
    .where('t.organization_id = :organizationId', { organizationId })
    .andWhere("m.kind = 'structured'")
    .andWhere("m.payload->>'action' = 'edit_table'")
    .andWhere("m.payload->'request'->>'new_table_name' IS NOT NULL")
    .andWhere("m.payload->'request'->>'table_name' IN (:...unresolved)", { unresolved })
    .orderBy('m.sequence', 'ASC')
    .addOrderBy('m.id', 'ASC')
    .getRawMany();
  if (!renames.length) return byName;

  const renamedTables = await manager.find(InternalTable, {
    where: { organizationId, id: In(renames.map((rename) => rename.internal_table_id)) },
  });
  const tableById = new Map(renamedTables.map((table) => [table.id, table]));
  // Ascending order: when two tables were each renamed away from the same name, the later rename wins.
  for (const rename of renames) {
    const table = tableById.get(rename.internal_table_id);
    if (table) byName.set(rename.former_name, table);
  }
  return byName;
}

/**
 * The tables `internalTable`'s missing migrations reference that the target environment lacks.
 * A self-reference never counts; a crashed promote's pending application counts as missing, which only over-includes.
 */
export async function findUnpromotedReferences(
  organizationId: string,
  internalTable: InternalTable,
  sourceRelation: InternalTableRelation,
  targetEnvironmentId: string,
  branchId: string,
  manager: EntityManager
): Promise<InternalTable[]> {
  const existingTarget = await manager.findOne(InternalTableRelation, {
    where: { internalTableId: internalTable.id, environmentId: targetEnvironmentId, branchId },
  });
  const missing = await computeMissingMigrations(internalTable.id, sourceRelation, existingTarget, manager);
  const { tableNames, coRelationIds } = referencedTablesOf(missing);
  const byStoredName = await findTablesByStoredName(organizationId, tableNames, manager);
  const byCoRelationId = coRelationIds.length
    ? await manager.find(InternalTable, { where: { organizationId, co_relation_id: In(coRelationIds) } })
    : [];
  const referencedTables = [
    ...new Map([...byStoredName.values(), ...byCoRelationId].map((table) => [table.id, table])).values(),
  ].filter((table) => table.id !== internalTable.id);
  if (!referencedTables.length) return [];

  const targetRelations = await manager.find(InternalTableRelation, {
    where: {
      internalTableId: In(referencedTables.map((table) => table.id)),
      environmentId: targetEnvironmentId,
      branchId,
    },
  });
  const promotedTableIds = new Set(targetRelations.map((relation) => relation.internalTableId));
  return referencedTables.filter((table) => !promotedTableIds.has(table.id));
}

/**
 * `ids` with every table after the tables it depends on (`dependsOn`: id -> ids it references).
 * Tables in a cycle can't be ordered: they are appended in incoming order and the promote rejects them with the real reason.
 */
export function orderByDependencies(ids: string[], dependsOn: Map<string, string[]>): string[] {
  const inList = new Set(ids);
  const waitingOn = new Map(ids.map((id) => [id, new Set((dependsOn.get(id) ?? []).filter((dep) => inList.has(dep)))]));
  const ordered: string[] = [];
  const placed = new Set<string>();

  let progressed = true;
  while (progressed) {
    progressed = false;
    for (const id of ids) {
      if (placed.has(id) || [...waitingOn.get(id)].some((dep) => !placed.has(dep))) continue;
      ordered.push(id);
      placed.add(id);
      progressed = true;
    }
  }
  return [...ordered, ...ids.filter((id) => !placed.has(id))];
}

/**
 * `id -> 1-based position` over a table's full migration chain (`sequence` ASC, `id` ASC - the
 * same order `getTableMigrations` uses). Exists because `computeMissingMigrations` only returns a
 * subset (what's missing in the target) - its subset's array index is not this migration's real
 * position in the chain, which is what the frontend needs to label it consistently with the full
 * history view.
 */
export async function getMigrationNumbers(
  manager: EntityManager,
  internalTableId: string
): Promise<Map<string, number>> {
  const chain = await manager.find(InternalTableMigration, {
    where: { internalTableId },
    order: { sequence: 'ASC', id: 'ASC' },
    select: ['id'],
  });
  return new Map(chain.map((migration, index) => [migration.id, index + 1]));
}

/**
 * CE stub. Promote is a multi-environment feature — the real per-table replay lives in the EE
 * subclass. Standing stub-and-extend rule: CE answers the licence question with a 403.
 */
@Injectable()
export class TooljetDbPromoteService {
  async promote(
    _user: { id: string; organizationId: string },
    _organizationId: string,
    _tableId: string,
    _sourceEnvironmentId: string
  ): Promise<PromoteResult> {
    throw new ForbiddenException(
      'Promoting a ToolJet Database table to another environment requires a ToolJet Enterprise licence.'
    );
  }

  async previewPromote(
    _user: { id: string; organizationId: string },
    _organizationId: string,
    _tableId: string,
    _sourceEnvironmentId: string
  ): Promise<PreviewResult> {
    throw new ForbiddenException('Previewing a ToolJet Database table promote requires a ToolJet Enterprise licence.');
  }
}
