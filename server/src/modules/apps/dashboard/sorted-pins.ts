import { EntityManager } from 'typeorm';
import { DashboardSort, entryOrder, planPinInsert, RankedPin } from './sort';
import { SqlParams } from './sql-params';

type PinColumn = 'app_id' | 'data_source_id' | 'folder_id';

// One writer per (user, branch) at a time, shared by every path that rewrites pin positions.
export async function lockPinScope(manager: EntityManager, userId: string, branchId: string): Promise<void> {
  await manager.query('SELECT pg_advisory_xact_lock(hashtext($1),hashtext($2))', [userId, branchId]);
}

export async function insertSortedPins(
  manager: EntityManager,
  scope: { userId: string; branchId: string },
  ctes: (params: SqlParams) => string,
  page: 'apps' | 'data_sources',
  column: PinColumn,
  ids: string[],
  sort: DashboardSort
): Promise<void> {
  const params = [scope.userId, scope.branchId];
  await lockPinScope(manager, scope.userId, scope.branchId);
  const resource = page === 'apps' ? 'app_id' : 'data_source_id';
  const p = new SqlParams();
  const ranked: RankedPin[] = await manager.query(
    `${ctes(p)}
 SELECT id,position FROM (
   SELECT item.id,item.name,item.activity_at,item.last_modified_at,pins.position
   FROM visible_${page} item LEFT JOIN pins ON pins.${resource}=item.id
   WHERE pins.position IS NOT NULL OR item.id=ANY(${p.add(column === resource ? ids : [])}::uuid[])
   UNION ALL
   SELECT folder.id,folder.name,folder.activity_at,folder.last_modified_at,pins.position
   FROM visible_folders folder LEFT JOIN pins ON pins.folder_id=folder.id
   WHERE pins.position IS NOT NULL OR folder.id=ANY(${p.add(column === 'folder_id' ? ids : [])}::uuid[])
 ) candidates ORDER BY ${entryOrder(sort)}`,
    p.values
  );
  const incoming = ranked.filter((row) => row.position === null).map((row) => row.id);
  if (!incoming.length) return;
  const [{ maximum }]: { maximum: number }[] = await manager.query(
    'SELECT COALESCE(MAX(position),-1) AS maximum FROM pinned_items WHERE user_id=$1 AND branch_id=$2',
    params
  );
  const plan = planPinInsert(ranked, maximum);
  await manager.query(
    `WITH slots AS (SELECT * FROM unnest($3::uuid[], $4::int[]) AS v(id,position)),
 moved AS (
 UPDATE pinned_items pin SET position=slots.position FROM slots
 WHERE pin.user_id=$1 AND pin.branch_id=$2 AND COALESCE(pin.${resource},pin.folder_id)=slots.id
 AND pin.position<>slots.position
 )
 INSERT INTO pinned_items(user_id,branch_id,${column},position)
 SELECT $1,$2,id,position FROM slots WHERE id=ANY($5::uuid[]) ON CONFLICT DO NOTHING`,
    [...params, plan.ids, plan.positions, incoming]
  );
}
