import { EntityManager, ObjectLiteral, SelectQueryBuilder } from 'typeorm';
import { SqlParams } from './sql-params';

interface DependentUse {
  row: {
    id: string;
    use_branch_id: string;
    pin: string;
    in_released_version: boolean;
  };
}

// Preserve the SQL order of matching apps and prefer the default branch for the representative use.
export function groupDependentsByApp<Use extends DependentUse>(
  uses: Use[],
  defaultBranchId: string,
  matches: (use: Use) => boolean
) {
  const apps = new Map<string, Use[]>();
  for (const use of uses) {
    if (!matches(use)) continue;
    apps.set(use.row.id, [...(apps.get(use.row.id) ?? []), use]);
  }
  const byBranch = (x: string, y: string) =>
    Number(y === defaultBranchId) - Number(x === defaultBranchId) || x.localeCompare(y);
  return [...apps.values()].map((list) => {
    const shown = [...list].sort(
      (a, b) => byBranch(a.row.use_branch_id, b.row.use_branch_id) || a.row.pin.localeCompare(b.row.pin)
    )[0];
    return {
      shown,
      branchId: shown.row.use_branch_id,
      released: list.some((u) => u.row.in_released_version),
    };
  });
}

export interface DependentPagination {
  page: number;
  page_size: number;
}

export interface DependentVersionCount {
  option_key: string;
  version_name: string;
  reference_id: string | null;
  released: boolean;
  count: number;
}

export interface DependentPage<Row> {
  items: (Row & { version_kind: string; version_name: string | null })[];
  total: number;
  options: DependentVersionCount[];
}

// The SQL equivalent of groupDependentsByApp. Resolve each distinct pin once, then count options before
// the version filter and aggregate released state after it. The count and options survive an empty page.
export async function pageDependentUses<Row extends DependentUse['row']>(
  manager: EntityManager,
  uses: SelectQueryBuilder<ObjectLiteral>,
  defaultBranchId: string,
  pagination: DependentPagination,
  resolve: (params: SqlParams) => { sql: string; matches: string }
): Promise<DependentPage<Row>> {
  const [usesSql, usesParams] = uses.getQueryAndParameters();
  const params = new SqlParams();
  params.values.push(...usesParams);
  const resolved = resolve(params);
  const defaultBranch = params.add(defaultBranchId);
  const limit = params.add(pagination.page_size);
  const offset = params.add((pagination.page - 1) * pagination.page_size);
  const [result] = await manager.query<DependentPage<Row>[]>(
    `WITH uses AS (
       SELECT raw_uses.*, row_number() OVER (ORDER BY name, id, pin) AS ordinal
       FROM (${usesSql}) raw_uses
     ), resolved AS (${resolved.sql}),
     options AS (
       SELECT p.option_key, p.version_name, p.reference_id, p.released, COUNT(DISTINCT u.id)::int AS count,
              min(u.ordinal) AS first_use
       FROM uses u JOIN resolved p ON p.pin = u.pin
       WHERE p.option_key IS NOT NULL
       GROUP BY p.option_key, p.version_name, p.reference_id, p.released
     ), grouped AS (
       SELECT DISTINCT ON (u.id) u.*, p.version_kind, p.version_name,
              bool_or(u.in_released_version) OVER (PARTITION BY u.id) AS released_use
       FROM uses u JOIN resolved p ON p.pin = u.pin
       WHERE ${resolved.matches}
       ORDER BY u.id, (u.use_branch_id = ${defaultBranch}) DESC, u.use_branch_id,
                normalize(u.pin) COLLATE "und-x-icu", u.ordinal
     ), page AS (
       SELECT * FROM grouped ORDER BY name, id
       LIMIT ${limit} OFFSET ${offset}
     )
     SELECT (SELECT COUNT(*)::int FROM grouped) AS total,
            COALESCE((SELECT jsonb_agg(to_jsonb(o) - 'first_use' ORDER BY o.first_use) FROM options o), '[]') AS options,
            COALESCE((SELECT jsonb_agg(to_jsonb(page) - 'ordinal' - 'released_use' ||
                       jsonb_build_object('in_released_version', COALESCE(released_use, FALSE)) ORDER BY name, id)
                      FROM page), '[]') AS items`,
    params.values
  );
  return result;
}
