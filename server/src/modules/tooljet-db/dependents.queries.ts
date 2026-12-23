import { appVersionOnBranch } from '@helpers/branch_scope.helper';
import { readableJson } from '@helpers/readable-json.helper';
import { DependentPagination } from '@modules/apps/dashboard/dependent-grouping';
import { SqlParams } from '@modules/apps/dashboard/sql-params';

export interface TableUsageScope {
  organizationId: string;
  // Both null only mid-upgrade, before a workspace has a default branch.
  branchId: string | null;
  defaultBranchId: string | null;
  // The scope of a drop, which removes the table from every branch.
  allBranches: boolean;
  checkReleased: boolean;
}

export interface SqlQuery {
  sql: string;
  params: unknown[];
}

export interface TableUseRow {
  id: string;
  type: string;
  slug: string | null;
  name: string | null;
  owner_id: string | null;
  owner_first_name: string | null;
  owner_last_name: string | null;
  folder_id: string | null;
  use_branch_id: string | null;
  in_released_version: boolean;
  may_use: boolean;
}

const APP_TYPES_SQL = `('front-end', 'module', 'workflow')`;

// Substitutes the `:param` placeholder of a branch helper with a positional one.
const bindBranch = (predicate: string, param: string, placeholder: string) =>
  predicate.split(`:${param}`).join(placeholder);

// Where a visual-builder query holds a table id. A query in SQL mode keeps the options of its previous visual
// operation, but runs only its SQL text, so these paths are read for every operation except `sql_execution`. `operation == "join_tables"` guards the join paths so join options
// left behind on a query that is no longer a join are not read. A join keeps its aggregates as a map keyed by name
// or, on older rows, a list: `.*` reads the first and `[*]` the second.
const JOIN = `$ ? (@.operation == "join_tables").join_table`;
const EXACT_PATHS = [
  '$.table_id',
  `${JOIN}.from.name`,
  `${JOIN}.joins[*].table`,
  `${JOIN}.joins[*].conditions.conditionsList[*].leftField.table`,
  `${JOIN}.joins[*].conditions.conditionsList[*].rightField.table`,
  `${JOIN}.conditions.conditionsList[*].leftField.table`,
  `${JOIN}.conditions.conditionsList[*].rightField.table`,
  `${JOIN}.aggregates.*.table_id`,
  `${JOIN}.aggregates[*].table_id`,
];
const UUID_PATTERN = '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$';
// A `{{ }}` binding is not SQL text: it becomes a literal before the table names are read, as the query runner does.
const BINDING_PATTERN = '\\{\\{.*?\\}\\}';
const IDENTIFIER_PATTERN = '[A-Za-z0-9_]+';
// A `DROP TABLE` statement's own targets are not a use of the table, or a saved drop would refuse itself.
const SQL_NAME = '("[^"]*"|[^\\s,;"]+)(\\s*\\.\\s*("[^"]*"|[^\\s,;"]+))?';
const DROP_TARGETS_PATTERN = `(^|;)\\s*drop\\s+table\\s+(if\\s+exists\\s+)?${SQL_NAME}(\\s*,\\s*${SQL_NAME})*`;

/**
 * `refs`: one row per (app version, table) pair where a saved, hydrated version of an app, module or workflow of the
 * workspace queries a ToolJet Database table, with `may_use` false for a visual-builder reference (exact) and true
 * for a raw SQL query whose text names the table as a whole identifier. Every query is resolved to the logical table,
 * so an environment twin never shows. The dependents lookup and the list count read this one CTE, so they cannot
 * disagree. With `only`, a single table. Table names are `[A-Za-z0-9_]`, so a name matches as one identifier token.
 */
function refsCte(p: SqlParams, s: TableUsageScope, only?: { id: string; tableName: string }): string {
  const org = p.add(s.organizationId);
  const def = `${p.add(s.defaultBranchId)}::uuid`;
  const uuidPattern = p.add(UUID_PATTERN);
  const bindingPattern = p.add(BINDING_PATTERN);
  const identifierPattern = p.add(IDENTIFIER_PATTERN);
  const dropPattern = p.add(DROP_TARGETS_PATTERN);
  // A placeholder nothing refers to has no inferable type, so the branch is added only where the scope uses it.
  const scope = s.allBranches
    ? ''
    : `AND ${bindBranch(appVersionOnBranch('av', 'b'), 'b', `${p.add(s.branchId)}::uuid`)}`;
  const onlyTable = only ? `AND it.id = ${p.add(only.id)}::uuid` : '';
  // Cheap text prefilter before any JSON is decoded: the id, or the name in any case.
  const prefilter = only
    ? `AND (dq.options::text LIKE ${p.add(`%${only.id}%`)} OR dq.options::text ILIKE ${p.add(
        `%${only.tableName.replace(/[\\%_]/g, '\\$&')}%`
      )})`
    : '';
  const exact = EXACT_PATHS.map(
    (path) => `SELECT found.v #>> '{}' AS ref FROM jsonb_path_query(j.o, '${path}') AS found(v)`
  ).join('\n          UNION ALL\n          ');

  return `refs AS (
    SELECT av.app_id, COALESCE(av.branch_id, ${def}) AS branch_id, (av.id = ca.current_version_id) AS is_released,
           r.table_id, r.may_use
    FROM data_queries dq
    JOIN data_sources data_source ON data_source.id = dq.data_source_id AND data_source.kind = 'tooljetdb'
      AND (data_source.organization_id = ${org} OR data_source.organization_id IS NULL)
    JOIN app_versions av ON av.id = dq.app_version_id
    JOIN apps ca ON ca.id = av.app_id
    CROSS JOIN LATERAL (SELECT ${readableJson('dq.options', 'jsonb')} AS o) j
    CROSS JOIN LATERAL (SELECT CASE WHEN j.o ->> 'operation' = 'sql_execution' THEN ARRAY(
        SELECT lower(m[1]) FROM regexp_matches(
          regexp_replace(
            regexp_replace(j.o #>> '{sql_execution,sqlQuery}', ${bindingPattern}, '0', 'g'), ${dropPattern}, '\\1', 'gi'
          ), '(' || ${identifierPattern} || ')', 'g'
        ) AS m) ELSE ARRAY[]::text[] END AS tokens) sqltext
    CROSS JOIN LATERAL (
      SELECT it.id AS table_id, FALSE AS may_use
      FROM (SELECT DISTINCT CASE WHEN x.ref ~ ${uuidPattern} THEN x.ref::uuid END AS table_id FROM (
          ${exact}
      ) x) ex
      JOIN internal_tables it ON it.id = ex.table_id AND it.organization_id = ${org} AND it.deleted_at IS NULL ${onlyTable}
      WHERE j.o ->> 'operation' IS DISTINCT FROM 'sql_execution'
      UNION ALL
      SELECT it.id, TRUE
      FROM unnest(sqltext.tokens) token
      JOIN internal_tables it ON lower(it.table_name) = token AND it.organization_id = ${org} AND it.deleted_at IS NULL ${onlyTable}
    ) r
    WHERE ca.organization_id = ${org} AND ca.type IN ${APP_TYPES_SQL} AND av.is_stub = false ${scope} ${prefilter}
  )`;
}

/**
 * The apps, modules and workflows using one table, one row each. An app is exact when any of its queries reaches the
 * table visually and `may_use` only when every use is raw SQL text. Unsorted: the caller merges and sorts.
 */
export function tableUsesQuery(
  s: TableUsageScope,
  table: { id: string; tableName: string },
  filter: { types?: string[]; search?: string }
): SqlQuery {
  const p = new SqlParams();
  const branch = `${p.add(s.branchId)}::uuid`;
  const def = `${p.add(s.defaultBranchId)}::uuid`;
  const refs = refsCte(p, s, table);
  const tableId = p.add(table.id);
  const types = filter.types?.length ? `AND a.type = ANY(${p.add(filter.types)}::text[])` : '';
  const search = filter.search
    ? `AND COALESCE(meta.app_name, a.name) ILIKE ${p.add(`%${filter.search.replace(/[\\%_]/g, '\\$&')}%`)}`
    : '';
  const sql = `WITH ${refs},
    app_use AS (
      SELECT r.app_id,
             (array_agg(r.branch_id ORDER BY (r.branch_id = ${def}) DESC, r.branch_id))[1] AS use_branch_id,
             ${s.checkReleased ? 'COALESCE(bool_or(r.is_released), FALSE)' : 'FALSE'} AS in_released_version,
             bool_and(r.may_use) AS may_use
      FROM refs r WHERE r.table_id = ${tableId}::uuid GROUP BY r.app_id
    ),
    meta AS (
      SELECT DISTINCT ON (mv.app_id) mv.app_id, mv.app_name, mv.slug FROM app_versions mv
      WHERE mv.app_id IN (SELECT app_id FROM app_use)
      ORDER BY mv.app_id, (NOT ${bindBranch(appVersionOnBranch('mv', 'b'), 'b', branch)}) ASC, mv.is_stub ASC, mv.updated_at DESC
    )
    SELECT a.id, a.type::text AS type, COALESCE(meta.slug, a.slug) AS slug, COALESCE(meta.app_name, a.name) AS name,
           u.id AS owner_id, u.first_name AS owner_first_name, u.last_name AS owner_last_name,
           fa.folder_id AS folder_id, au.use_branch_id, au.in_released_version, au.may_use
    FROM app_use au
    JOIN apps a ON a.id = au.app_id
    LEFT JOIN meta ON meta.app_id = a.id
    LEFT JOIN users u ON u.id = a.user_id
    LEFT JOIN folder_apps fa ON fa.app_id = a.id AND fa.branch_id = au.use_branch_id
    WHERE TRUE ${types} ${search}`;
  return { sql, params: p.values };
}

// The foreign-key identities come from the tenant database; the combined count and page live in the main database.
export function tableDependentsPageQuery(
  uses: SqlQuery | null,
  foreignKeys: { id: string; name: string }[],
  defaultBranchId: string | null,
  pagination: DependentPagination
): SqlQuery {
  const p = new SqlParams();
  if (uses) p.values.push(...uses.params);
  const keys = p.add(JSON.stringify(foreignKeys));
  const branch = p.add(defaultBranchId);
  const limit = p.add(pagination.page_size);
  const offset = p.add((pagination.page - 1) * pagination.page_size);
  // The full lookup uses localeCompare, including equality of canonically equivalent names.
  const order = `normalize(COALESCE(name, '')) COLLATE "und-x-icu", id`;
  return {
    sql: `WITH consumers AS (
       ${uses ? `SELECT * FROM (${uses.sql}) app_consumers UNION ALL` : ''}
       SELECT fk.id, 'table'::text AS type, NULL::text AS slug, fk.name,
              NULL::uuid AS owner_id, NULL::text AS owner_first_name, NULL::text AS owner_last_name,
              NULL::uuid AS folder_id, ${branch}::uuid AS use_branch_id, FALSE AS in_released_version, FALSE AS may_use
       FROM jsonb_to_recordset(${keys}::jsonb) AS fk(id uuid, name text)
     ), page AS (
       SELECT * FROM consumers ORDER BY ${order}
       LIMIT ${limit} OFFSET ${offset}
     )
     SELECT COUNT(*)::int AS total, COUNT(*) FILTER (WHERE may_use)::int AS may_use,
            COALESCE((SELECT jsonb_agg(page ORDER BY ${order}) FROM page), '[]') AS items
     FROM consumers`,
    params: p.values,
  };
}

/** How many apps, modules and workflows use each table of the workspace, keyed by table id; absent means none. */
export function tableUseCountsQuery(s: TableUsageScope): SqlQuery {
  const p = new SqlParams();
  const sql = `WITH ${refsCte(p, s)}
    SELECT table_id, COUNT(DISTINCT app_id)::int AS count FROM refs GROUP BY table_id`;
  return { sql, params: p.values };
}

// Git-sync stubs have no content to scan, so they are counted for the whole branch scope of the workspace.
export function unhydratedQuery(s: TableUsageScope): SqlQuery {
  const p = new SqlParams();
  const org = p.add(s.organizationId);
  const scope = s.allBranches ? 'TRUE' : bindBranch(appVersionOnBranch('sv', 'b'), 'b', `${p.add(s.branchId)}::uuid`);
  return {
    sql: `SELECT COUNT(DISTINCT sv.app_id)::int AS unhydrated
          FROM app_versions sv JOIN apps sa ON sa.id = sv.app_id
          WHERE sa.organization_id = ${org} AND sa.type IN ${APP_TYPES_SQL} AND sv.is_stub = true AND ${scope}`,
    params: p.values,
  };
}
