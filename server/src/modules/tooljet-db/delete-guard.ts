import { BadRequestException } from '@nestjs/common';
import { EntityManager } from 'typeorm';
import { findTableDependents, findTableUsageScope, TableDependentItem } from './dependents';
import { findRefusedSqlDrop, findSqlDropTargets } from './helpers/sql-drop-targets';

// A drop removes the table from every branch and environment, so the guard reads the dependents lookup at every-branch
// scope: it refuses exactly when `GET .../table/:tableId/dependents?scope=all` lists something. Stubs and other
// workspaces are never listed. A failed lookup is not caught: the drop is refused with that error, never let through.

const NAME_LIMIT = 5;

type Named = Pick<TableDependentItem, 'name' | 'type' | 'mayUse'>;

// Exact dependents first, tables among them after the apps, then the raw SQL ones that only may use the table; by name
// within each group.
const rank = (item: Named) => (item.mayUse ? 2 : item.type === 'table' ? 1 : 0);
const byRankThenName = (a: Named, b: Named) => rank(a) - rank(b) || (a.name ?? '').localeCompare(b.name ?? '');

export function refusalMessage(dependents: Named[], total: number): string {
  const ordered = [...dependents].sort(byRankThenName);
  const lines = ordered.slice(0, NAME_LIMIT).map((item) => {
    const name = item.name ?? 'Unnamed app';
    return item.mayUse ? `${name} (may use)` : item.type === 'table' ? `${name} (foreign key)` : name;
  });
  if (total > NAME_LIMIT) lines.push(`and ${total - NAME_LIMIT} more`);
  return `Cannot delete this table.\nUsed by:\n${lines.join('\n')}`;
}

// Refuses (400) a drop of a table that something uses, naming up to five dependents of the true total.
export async function assertTableNotInUse(
  manager: EntityManager,
  tooljetDbManager: EntityManager,
  organizationId: string,
  table: { id: string; tableName: string }
): Promise<void> {
  // Null only for an unknown `branchId`, which an every-branch scope never names.
  const scope = (await findTableUsageScope(manager, organizationId, { allBranches: true }))!;
  const { items, summary } = await findTableDependents(manager, tooljetDbManager, { table, scope });
  if (!summary.total) return;
  throw new BadRequestException(refusalMessage(items, summary.total));
}

export async function assertSqlDropTargetsNotInUse(
  manager: EntityManager,
  tooljetDbManager: EntityManager,
  organizationId: string,
  tenantSchema: string,
  sql: string,
  tablesByRelationId: ReadonlyMap<string, { id: string; tableName: string }>
): Promise<void> {
  // `CASCADE` is refused only when a migration is written: one already recorded must still replay.
  if (findRefusedSqlDrop(sql) === 'DROP OWNED') {
    throw new BadRequestException('DROP OWNED is not allowed. Drop each table by name.');
  }
  const checked = new Set<string>();
  for (const { schema, name } of findSqlDropTargets(sql)) {
    if (schema && schema !== tenantSchema) continue;
    const table = tablesByRelationId.get(name);
    if (!table) throw new BadRequestException('Could not resolve the table targeted by DROP TABLE');
    if (checked.has(table.id)) continue;
    await assertTableNotInUse(manager, tooljetDbManager, organizationId, table);
    checked.add(table.id);
  }
}
