import { EntityManager } from 'typeorm';
import { DependentPagination } from '@modules/apps/dashboard/dependent-grouping';
import { WorkspaceBranch } from '@entities/workspace_branch.entity';
import { findDefaultBranch } from '@modules/git-sync-configs/util.service';
import { findTenantSchema } from 'src/helpers/tooljet_db.helper';
import {
  TableUsageScope,
  TableUseRow,
  tableUseCountsQuery,
  tableDependentsPageQuery,
  SqlQuery,
  tableUsesQuery,
  unhydratedQuery,
} from './dependents.queries';

export type TableDependentType = 'app' | 'module' | 'workflow' | 'table';

const DEPENDENT_BY_APP_TYPE: Record<string, TableDependentType> = {
  'front-end': 'app',
  module: 'module',
  workflow: 'workflow',
};
const APP_TYPE_BY_DEPENDENT: Record<string, string> = {
  app: 'front-end',
  module: 'module',
  workflow: 'workflow',
};

// One consumer of a table: an app, module or workflow with its use, or a `table` with its foreign key.
export interface TableDependentItem {
  id: string;
  type: TableDependentType;
  slug: string | null;
  name: string | null;
  // The app type (`front-end`, `module`, `workflow`); null for a table.
  appType: string | null;
  ownerId: string | null;
  ownerFirstName: string | null;
  ownerLastName: string | null;
  folderId: string | null;
  branchId: string | null;
  inReleasedVersion: boolean;
  mayUse: boolean;
  detail: string | null;
}

export interface TableDependents {
  // Dependents sorted by name then id, either a page or the full guard lookup.
  items: TableDependentItem[];
  summary: { total: number; exact: number; mayUse: number; unhydrated: number };
}

export interface ForeignKeyConsumer {
  id: string;
  name: string;
  detail: string;
}

/**
 * The branch scope of a lookup: the given branch, else the workspace default branch, or every branch with
 * `allBranches`. Null when the branch is not one of the workspace's.
 */
export async function findTableUsageScope(
  manager: EntityManager,
  organizationId: string,
  opts: { branchId?: string; allBranches?: boolean } = {}
): Promise<TableUsageScope | null> {
  if (opts.branchId) {
    const branch = await manager.findOne(WorkspaceBranch, {
      where: { id: opts.branchId, organizationId },
      select: ['id'],
    });
    if (!branch) return null;
  }
  const defaultBranchId = (await findDefaultBranch(manager, organizationId))?.id ?? null;
  const branchId = opts.branchId ?? defaultBranchId;
  const allBranches = !opts.branchId && !!opts.allBranches;
  return {
    organizationId,
    branchId,
    defaultBranchId,
    allBranches,
    checkReleased: allBranches || branchId === defaultBranchId,
  };
}

interface RelationOwner {
  tableId: string;
  tableName: string;
  onDefaultBranch: boolean;
}

// Every relation (physical table) of the workspace's live tables, by relation id.
async function findRelationOwners(manager: EntityManager, organizationId: string): Promise<Map<string, RelationOwner>> {
  const rows: { relation_id: string; table_id: string; table_name: string; on_default_branch: boolean }[] =
    await manager.query(
      `SELECT rel.id AS relation_id, it.id AS table_id, it.table_name,
              COALESCE(wb.is_default, FALSE) AS on_default_branch
       FROM internal_table_relations rel
       JOIN internal_tables it ON it.id = rel.internal_table_id AND it.deleted_at IS NULL
       LEFT JOIN organization_git_sync_branches wb ON wb.id = rel.branch_id AND wb.organization_id = $1
       WHERE it.organization_id = $1`,
      [organizationId]
    );
  return new Map(
    rows.map((row) => [
      row.relation_id,
      { tableId: row.table_id, tableName: row.table_name, onDefaultBranch: row.on_default_branch },
    ])
  );
}

function parentRelations(owners: Map<string, RelationOwner>, onlyTableId?: string): string[] {
  return [...owners]
    .filter(([, owner]) => owner.onDefaultBranch && (!onlyTableId || owner.tableId === onlyTableId))
    .map(([relationId]) => relationId);
}

const foreignKeyConstraints = `FROM pg_constraint c
  JOIN pg_class rt ON rt.oid = c.confrelid
  JOIN pg_namespace n ON n.oid = rt.relnamespace
  JOIN pg_class t ON t.oid = c.conrelid
  WHERE c.contype = 'f' AND n.nspname = $1 AND t.relnamespace = n.oid
    AND rt.relname::text = ANY($2::text[]) AND c.conrelid <> c.confrelid`;

/**
 * The tables holding a live Postgres foreign key into a table, keyed by the referenced table (or just `onlyTableId`).
 * The keys live in `pg_constraint` of the tenant schema on the ToolJet Database connection, where a physical table is
 * named by its relation id, so each hit is mapped back to its logical table: an environment twin collapses into one
 * consumer. A table's own key onto itself is not a consumer, and neither is a dropped table. Only the referenced
 * table's relations on the default branch are read, as a drop removes them.
 */
export async function findForeignKeyConsumers(
  manager: EntityManager,
  tooljetDbManager: EntityManager,
  organizationId: string,
  onlyTableId?: string
): Promise<Map<string, ForeignKeyConsumer[]>> {
  const owners = await findRelationOwners(manager, organizationId);
  return readForeignKeyConsumers(tooljetDbManager, organizationId, owners, parentRelations(owners, onlyTableId));
}

async function readForeignKeyConsumers(
  tooljetDbManager: EntityManager,
  organizationId: string,
  owners: Map<string, RelationOwner>,
  parentRelationIds: string[],
  childTableIds?: string[]
): Promise<Map<string, ForeignKeyConsumer[]>> {
  if (!parentRelationIds.length || childTableIds?.length === 0) return new Map();

  const childRelationIds =
    childTableIds &&
    [...owners].filter(([, owner]) => childTableIds.includes(owner.tableId)).map(([relationId]) => relationId);
  if (childRelationIds?.length === 0) return new Map();
  const params = [findTenantSchema(organizationId), parentRelationIds];
  const keys: { child_relation: string; parent_relation: string; columns: string[]; referenced_columns: string[] }[] =
    await tooljetDbManager.query(
      `SELECT t.relname::text AS child_relation, rt.relname::text AS parent_relation,
              ARRAY(SELECT a.attname::text FROM unnest(c.conkey) WITH ORDINALITY k(attnum, ord)
                    JOIN pg_attribute a ON a.attrelid = c.conrelid AND a.attnum = k.attnum ORDER BY k.ord) AS columns,
              ARRAY(SELECT a.attname::text FROM unnest(c.confkey) WITH ORDINALITY k(attnum, ord)
                    JOIN pg_attribute a ON a.attrelid = c.confrelid AND a.attnum = k.attnum ORDER BY k.ord) AS referenced_columns
       ${foreignKeyConstraints}
       ${childRelationIds ? 'AND t.relname::text = ANY($3::text[])' : ''}
       ORDER BY c.oid`,
      childRelationIds ? [...params, childRelationIds] : params
    );

  const details = new Map<string, Map<string, Set<string>>>();
  const names = new Map<string, string>();
  for (const key of keys) {
    const parent = owners.get(key.parent_relation);
    const child = owners.get(key.child_relation);
    if (!parent || !child || parent.tableId === child.tableId) continue;
    names.set(child.tableId, child.tableName);
    const byChild = details.get(parent.tableId) ?? new Map<string, Set<string>>();
    const lines = byChild.get(child.tableId) ?? new Set<string>();
    lines.add(`Foreign key: ${key.columns.join(', ')} -> ${parent.tableName}.${key.referenced_columns.join(', ')}`);
    byChild.set(child.tableId, lines);
    details.set(parent.tableId, byChild);
  }
  return new Map(
    [...details].map(([parentId, byChild]) => [
      parentId,
      [...byChild].map(([childId, lines]) => ({
        id: childId,
        name: names.get(childId),
        detail: [...lines].join('; '),
      })),
    ])
  );
}

async function findForeignKeyIdentities(
  tooljetDbManager: EntityManager,
  organizationId: string,
  owners: Map<string, RelationOwner>,
  tableId: string,
  parentRelationIds: string[],
  search?: string
): Promise<{ id: string; name: string }[]> {
  if (!parentRelationIds.length) return [];
  const rows: { child_relation: string }[] = await tooljetDbManager.query(
    `SELECT DISTINCT t.relname::text AS child_relation ${foreignKeyConstraints}`,
    [findTenantSchema(organizationId), parentRelationIds]
  );
  const needle = search?.toLowerCase();
  const children = new Map<string, { id: string; name: string }>();
  for (const row of rows) {
    const child = owners.get(row.child_relation);
    if (!child || child.tableId === tableId || (needle && !child.tableName.toLowerCase().includes(needle))) continue;
    children.set(child.tableId, { id: child.tableId, name: child.tableName });
  }
  return [...children.values()];
}

const appItem = (row: TableUseRow): TableDependentItem => ({
  id: row.id,
  type: DEPENDENT_BY_APP_TYPE[row.type],
  slug: row.slug,
  name: row.name,
  appType: row.type,
  ownerId: row.owner_id,
  ownerFirstName: row.owner_first_name,
  ownerLastName: row.owner_last_name,
  folderId: row.folder_id,
  branchId: row.use_branch_id,
  inReleasedVersion: row.in_released_version,
  mayUse: row.may_use,
  detail: null,
});

const tableItem = (
  table: Pick<ForeignKeyConsumer, 'id' | 'name'>,
  branchId: string | null,
  detail: string | null
): TableDependentItem => ({
  id: table.id,
  type: 'table',
  slug: null,
  name: table.name,
  appType: null,
  ownerId: null,
  ownerFirstName: null,
  ownerLastName: null,
  folderId: null,
  branchId,
  inReleasedVersion: false,
  mayUse: false,
  detail,
});

async function findTableDependentsPage(
  manager: EntityManager,
  tooljetDbManager: EntityManager,
  p: {
    table: { id: string; tableName: string };
    scope: TableUsageScope;
    search?: string;
    pagination: DependentPagination;
  },
  uses: SqlQuery | null,
  wantsTables: boolean
): Promise<TableDependents> {
  const { organizationId, defaultBranchId } = p.scope;
  const owners = wantsTables ? await findRelationOwners(manager, organizationId) : new Map<string, RelationOwner>();
  const parents = parentRelations(owners, p.table.id);
  const foreignKeys = await findForeignKeyIdentities(
    tooljetDbManager,
    organizationId,
    owners,
    p.table.id,
    parents,
    p.search
  );
  const page = tableDependentsPageQuery(uses, foreignKeys, defaultBranchId, p.pagination);
  const stubs = unhydratedQuery(p.scope);
  const [[found], [stubRow]] = await Promise.all([
    manager.query<{ total: number; may_use: number; items: TableUseRow[] }[]>(page.sql, page.params),
    manager.query<{ unhydrated: number }[]>(stubs.sql, stubs.params),
  ]);
  const childTableIds = found.items.filter((row) => row.type === 'table').map((row) => row.id);
  const details = await readForeignKeyConsumers(tooljetDbManager, organizationId, owners, parents, childTableIds);
  const detailById = new Map((details.get(p.table.id) ?? []).map((child) => [child.id, child.detail]));
  const items = found.items.map((row) =>
    row.type === 'table' ? tableItem(row, defaultBranchId, detailById.get(row.id) ?? null) : appItem(row)
  );
  return {
    items,
    summary: {
      total: found.total,
      exact: found.total - found.may_use,
      mayUse: found.may_use,
      unhydrated: stubRow?.unhydrated ?? 0,
    },
  };
}

const byNameThenId = (a: TableDependentItem, b: TableDependentItem) =>
  (a.name ?? '').localeCompare(b.name ?? '') || a.id.localeCompare(b.id);

/**
 * Everything that uses a table: apps, modules and workflows through their queries (visual-builder references are
 * exact; a raw SQL query naming the table is `mayUse`) and other tables through inbound foreign keys (exact). One
 * entry per consumer, sorted by name then id; git-sync stubs are only counted. The filters narrow the list and the
 * summary together. The drop guard and the list count read this same function, so they cannot disagree.
 */
export async function findTableDependents(
  manager: EntityManager,
  tooljetDbManager: EntityManager,
  p: {
    table: { id: string; tableName: string };
    scope: TableUsageScope;
    types?: TableDependentType[];
    search?: string;
    pagination?: DependentPagination;
  }
): Promise<TableDependents> {
  const wantsTables = !p.types?.length || p.types.includes('table');
  const appTypes = (p.types?.length ? p.types : (['app', 'module', 'workflow'] as TableDependentType[]))
    .filter((type) => type !== 'table')
    .map((type) => APP_TYPE_BY_DEPENDENT[type]);
  const needle = p.search?.toLowerCase();

  const uses = appTypes.length ? tableUsesQuery(p.scope, p.table, { types: appTypes, search: p.search }) : null;
  if (p.pagination) {
    return findTableDependentsPage(manager, tooljetDbManager, { ...p, pagination: p.pagination }, uses, wantsTables);
  }
  const stubs = unhydratedQuery(p.scope);
  const [useRows, [stubRow], foreignKeys] = await Promise.all([
    uses ? manager.query(uses.sql, uses.params) : [],
    manager.query(stubs.sql, stubs.params),
    wantsTables
      ? findForeignKeyConsumers(manager, tooljetDbManager, p.scope.organizationId, p.table.id)
      : new Map<string, ForeignKeyConsumer[]>(),
  ]);

  const apps = (useRows as TableUseRow[]).map(appItem);
  const tables = (foreignKeys.get(p.table.id) ?? [])
    .filter((table) => !needle || table.name.toLowerCase().includes(needle))
    .map((table) => tableItem(table, p.scope.defaultBranchId, table.detail));

  const items = [...apps, ...tables].sort(byNameThenId);
  const mayUse = items.filter((item) => item.mayUse).length;
  return {
    items,
    summary: { total: items.length, exact: items.length - mayUse, mayUse, unhydrated: stubRow?.unhydrated ?? 0 },
  };
}

/** How many apps, modules, workflows and tables use each table of the workspace, keyed by table id; absent means none. */
export async function countTableUses(
  manager: EntityManager,
  tooljetDbManager: EntityManager,
  scope: TableUsageScope
): Promise<Map<string, number>> {
  const counts = tableUseCountsQuery(scope);
  const [rows, foreignKeys] = await Promise.all([
    manager.query(counts.sql, counts.params) as Promise<{ table_id: string; count: number }[]>,
    findForeignKeyConsumers(manager, tooljetDbManager, scope.organizationId),
  ]);
  const total = new Map(rows.map((row) => [row.table_id, row.count]));
  for (const [tableId, consumers] of foreignKeys) total.set(tableId, (total.get(tableId) ?? 0) + consumers.length);
  return total;
}
