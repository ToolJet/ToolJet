import { ForbiddenException, Injectable } from '@nestjs/common';
import { EntityManager, In, IsNull } from 'typeorm';
import { findTableIdsByName } from '../helpers/branch-scope';
import { InternalTable } from '@entities/internal_table.entity';
import { InternalTableRelation } from '@entities/internal_table_relation.entity';
import { InternalTableMigration } from '@entities/internal_table_migration.entity';
import { InternalTableMigrationApplication } from '@entities/internal_table_migration_application.entity';
import { foreignKeyParentRelationIds } from '../helpers/foreign-key-parents';
import { findForeignKeyParents } from '../helpers/foreign-key-parent-lookup';
import { tablePlaceholderNames } from '../helpers/sql-placeholders';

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
 * replay: the foreign key parents of structured migrations (the relations their own recorded schema
 * says the keys were bound to - not the names in the request, which go stale on a rename) and the
 * `refs` map of baseline and raw SQL migrations (by co_relation_id). A raw SQL migration recorded before
 * `{{table.<name>}}` references were listed in `refs` is named by the table's current display name instead.
 *
 * Pure - names the references without looking them up.
 */
export function referencedTablesOf(migrations: InternalTableMigration[]): {
  relationIds: string[];
  coRelationIds: string[];
  tableNames: string[];
} {
  const relationIds = new Set<string>();
  const coRelationIds = new Set<string>();
  const tableNames = new Set<string>();
  for (const migration of migrations) {
    if (migration.kind === 'structured') {
      for (const relationId of foreignKeyParentRelationIds(migration)) relationIds.add(relationId);
    } else {
      const { refs, sql } = migration.payload as { refs?: Record<string, string>; sql?: string };
      for (const coRelationId of Object.values(refs ?? {})) coRelationIds.add(coRelationId);
      // ponytail: by name, so a parent renamed after an old migration was written is not found; new migrations record co_relation_id
      for (const name of tablePlaceholderNames(sql ?? '')) if (!refs?.[`table.${name}`]) tableNames.add(name);
    }
  }
  return { relationIds: [...relationIds], coRelationIds: [...coRelationIds], tableNames: [...tableNames] };
}

/**
 * The tables `internalTable`'s missing migrations reference that the target environment lacks.
 * A self-reference never counts; a crashed promote's pending application counts as missing, which only over-includes.
 * `alreadyMissing` is the table's missing migrations when the caller has computed them.
 */
export async function findUnpromotedReferences(
  organizationId: string,
  internalTable: InternalTable,
  sourceRelation: InternalTableRelation,
  targetEnvironmentId: string,
  branchId: string,
  manager: EntityManager,
  alreadyMissing?: InternalTableMigration[]
): Promise<InternalTable[]> {
  const missing =
    alreadyMissing ??
    (await computeMissingMigrations(
      internalTable.id,
      sourceRelation,
      await manager.findOne(InternalTableRelation, {
        where: { internalTableId: internalTable.id, environmentId: targetEnvironmentId, branchId, droppedAt: IsNull() },
      }),
      manager
    ));
  const { relationIds, coRelationIds, tableNames } = referencedTablesOf(missing);
  // A dropped parent is not promotable and is left out here: replay names it when it fails.
  const parents = [...(await findForeignKeyParents(manager, organizationId, relationIds, branchId)).values()].filter(
    (parent) => !parent.deleted
  );
  const referencedIds = [
    ...parents.map((parent) => parent.internalTableId),
    ...(await findTableIdsByName(manager, organizationId, tableNames, branchId)),
  ];
  const referenceFilters = [
    ...(referencedIds.length ? [{ organizationId, id: In(referencedIds) }] : []),
    // A dummy is no table: nothing can be promoted for it.
    ...(coRelationIds.length ? [{ organizationId, co_relation_id: In(coRelationIds), isDummy: false }] : []),
  ];
  if (!referenceFilters.length) return [];

  const referencedTables = (await manager.find(InternalTable, { where: referenceFilters })).filter(
    (table) => table.id !== internalTable.id
  );
  if (!referencedTables.length) return [];

  const targetRelations = await manager.find(InternalTableRelation, {
    where: {
      internalTableId: In(referencedTables.map((table) => table.id)),
      environmentId: targetEnvironmentId,
      branchId,
      droppedAt: IsNull(),
    },
  });
  const promotedTableIds = new Set(targetRelations.map((relation) => relation.internalTableId));
  return referencedTables.filter((table) => !promotedTableIds.has(table.id));
}

/**
 * `ids` with every table after the tables it depends on (`dependsOn`: id -> ids it references).
 * Tables that reference each other (directly or through others) can't be promoted in any order: they
 * are grouped in `cycles` and listed after the tables they need and before the tables that need them.
 */
export function orderByDependencies(
  ids: string[],
  dependsOn: Map<string, string[]>
): { ordered: string[]; cycles: string[][] } {
  const position = new Map(ids.map((id, index) => [id, index]));
  const parentsOf = (id: string) => (dependsOn.get(id) ?? []).filter((dep) => dep !== id && position.has(dep));

  // Tarjan: a component is emitted only after every component it depends on, so emission order is parents first.
  const ordered: string[] = [];
  const cycles: string[][] = [];
  const index = new Map<string, number>();
  const lowLink = new Map<string, number>();
  const stack: string[] = [];
  const onStack = new Set<string>();

  const visit = (id: string): void => {
    index.set(id, index.size);
    lowLink.set(id, index.get(id));
    stack.push(id);
    onStack.add(id);

    for (const parent of parentsOf(id)) {
      if (!index.has(parent)) {
        visit(parent);
        lowLink.set(id, Math.min(lowLink.get(id), lowLink.get(parent)));
      } else if (onStack.has(parent)) {
        lowLink.set(id, Math.min(lowLink.get(id), index.get(parent)));
      }
    }

    if (lowLink.get(id) !== index.get(id)) return;
    const component: string[] = [];
    let member: string;
    do {
      member = stack.pop();
      onStack.delete(member);
      component.push(member);
    } while (member !== id);
    component.sort((a, b) => position.get(a) - position.get(b));
    ordered.push(...component);
    if (component.length > 1) cycles.push(component);
  };

  for (const id of ids) if (!index.has(id)) visit(id);
  return { ordered, cycles };
}

/**
 * The table's chain as one branch sees it, oldest first. Migration rows are shared by every branch, so those only
 * other branches' relations ran are left out - also after such a relation is dropped there.
 */
export function findBranchMigrations(
  manager: EntityManager,
  internalTableId: string,
  branchId: string
): Promise<InternalTableMigration[]> {
  return manager
    .createQueryBuilder(InternalTableMigration, 'm')
    .where('m.internal_table_id = :internalTableId', { internalTableId })
    .andWhere(
      `(NOT EXISTS (SELECT 1 FROM internal_table_migration_applications a
                      JOIN internal_table_relations r ON r.id = a.relation_id
                     WHERE a.migration_id = m.id AND r.branch_id <> :branchId)
         OR EXISTS (SELECT 1 FROM internal_table_migration_applications a
                      JOIN internal_table_relations r ON r.id = a.relation_id
                     WHERE a.migration_id = m.id AND r.branch_id = :branchId AND r.dropped_at IS NULL))`,
      { branchId }
    )
    .orderBy('m.sequence', 'ASC')
    .addOrderBy('m.id', 'ASC')
    .getMany();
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
  internalTableId: string,
  branchId: string
): Promise<Map<string, number>> {
  const chain = await findBranchMigrations(manager, internalTableId, branchId);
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
