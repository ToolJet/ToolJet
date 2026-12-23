import { appVersionOnBranch } from '@helpers/branch_scope.helper';
import { readableJson } from '@helpers/readable-json.helper';
import { SqlParams } from '@modules/apps/dashboard/sql-params';
import {
  CONSTANT_BLOCK_PATTERN,
  CONSTANT_EXPRESSION_PATTERN,
  CONSTANT_REFERENCE_PATTERN,
  CONSTANT_STORED_NAME_PATTERN,
  ReferencePrefix,
} from './helpers/constant-references';

export interface UsageScope {
  organizationId: string;
  // Both null only mid-upgrade, before a workspace has a default branch.
  branchId: string | null;
  defaultBranchId: string | null;
  // The scope of a delete with no branch: every branch.
  allBranches: boolean;
}

export interface ConstantKey {
  prefix: ReferencePrefix;
  name: string;
}

export interface DependentsFilter {
  types?: string[];
  search?: string;
}

const APP_TYPES_SQL = `('front-end', 'module', 'workflow')`;
const ALL_ENVIRONMENTS = 'All';

// A `json` column read as text: every read of one goes through readableJson so one bad escape cannot fail the page.
const jsonText = (column: string) => `${readableJson(column, 'jsonb')}::text`;

// Substitutes the `:param` placeholder of a branch helper with a positional one.
const bindBranch = (predicate: string, param: string, placeholder: string) =>
  predicate.split(`:${param}`).join(placeholder);

/**
 * `eligible`: saved, hydrated versions of the workspace's apps, modules and workflows on the branch scope.
 * `app_refs`: the (version, prefix, name) of every constant reference in them (components, pages, event handlers,
 * data queries and the version's own settings and workflow definition). `data_source_refs`: the same for global data
 * source options, one row per branch version and environment. With `only`, both keep a single constant.
 * Reference matching is one regexp pass per text for its `{{ }}` blocks and one per block, so a list of every constant costs one scan, not one per row.
 */
function usageRefsCtes(p: SqlParams, s: UsageScope, only?: ConstantKey): string {
  const org = p.add(s.organizationId);
  // A placeholder nothing refers to has no inferable type, so each is added where it is first used.
  const lazy = (value: string | null) => {
    let placeholder: string;
    return () => (placeholder ??= `${p.add(value)}::uuid`);
  };
  const branchOf = lazy(s.branchId);
  const defOf = lazy(s.defaultBranchId);
  const blockPattern = p.add(CONSTANT_BLOCK_PATTERN);
  const expressionPattern = p.add(CONSTANT_EXPRESSION_PATTERN);
  const pattern = p.add(CONSTANT_REFERENCE_PATTERN);
  const storedName = p.add(CONSTANT_STORED_NAME_PATTERN);
  // Both passes over one text, as one set of (prefix, name) matches.
  const refsIn = (text: string) =>
    `LATERAL (SELECT regexp_matches(e.x[1], ${pattern}, 'g') AS g
                FROM regexp_matches(${text}, ${expressionPattern}, 'g') AS e(x)
              UNION ALL
              SELECT regexp_matches(b.x[1], ${storedName}) AS g
                FROM regexp_matches(${text}, ${blockPattern}, 'g') AS b(x)) AS m`;
  const filter = only ? `AND m.g[2] = ${p.add(only.prefix)} AND m.g[3] = ${p.add(only.name)}` : '';
  const versionScope = s.allBranches ? '' : `AND ${bindBranch(appVersionOnBranch('av', 'b'), 'b', branchOf())}`;
  const sourceScope = s.allBranches
    ? ''
    : `AND (dsv.branch_id = ${branchOf()} OR (dsv.branch_id = ${defOf()} AND NOT EXISTS (
          SELECT 1 FROM data_source_versions own WHERE own.data_source_id = dsv.data_source_id AND own.branch_id = ${branchOf()}
        )))`;
  const inEligible = (column: string) => `${column} IN (SELECT id FROM eligible)`;
  const componentText = [
    'properties',
    'styles',
    'general_properties',
    'general_styles',
    'validation',
    'display_preferences',
  ]
    .map((c) => jsonText(`c.${c}`))
    .join(', ');
  const versionText = ['definition', 'global_settings', 'page_settings'].map((c) => jsonText(`av.${c}`)).join(', ');

  return `eligible AS (
      SELECT av.id, av.app_id, COALESCE(av.branch_id, ${defOf()}) AS branch_id
      FROM app_versions av JOIN apps a ON a.id = av.app_id
      WHERE a.organization_id = ${org} AND a.type IN ${APP_TYPES_SQL} AND av.is_stub = false ${versionScope}
    ),
    version_texts AS (
      SELECT pg.app_version_id AS version_id, concat_ws(' ', ${componentText}) AS t
        FROM components c JOIN pages pg ON pg.id = c.page_id WHERE ${inEligible('pg.app_version_id')}
      UNION ALL
      SELECT app_version_id, concat_ws(' ', page_header::text, page_footer::text, variables::text, hidden::text)
        FROM pages WHERE ${inEligible('app_version_id')}
      UNION ALL
      SELECT app_version_id, event::text FROM event_handlers WHERE ${inEligible('app_version_id')}
      UNION ALL
      SELECT app_version_id, ${jsonText('options')} FROM data_queries WHERE ${inEligible('app_version_id')}
      UNION ALL
      SELECT av.id, concat_ws(' ', ${versionText}) FROM app_versions av WHERE ${inEligible('av.id')}
    ),
    app_refs AS (
      SELECT DISTINCT vt.version_id, m.g[2] AS prefix, m.g[3] AS name
      FROM version_texts vt
      CROSS JOIN ${refsIn('vt.t')}
      WHERE TRUE ${filter}
    ),
    data_source_refs AS (
      SELECT DISTINCT dsv.data_source_id, dsv.branch_id, o.environment_id, m.g[2] AS prefix, m.g[3] AS name
      FROM data_source_version_options o
      JOIN data_source_versions dsv ON dsv.id = o.data_source_version_id AND dsv.is_active
      JOIN data_sources data_source ON data_source.id = dsv.data_source_id
        AND data_source.organization_id = ${org} AND data_source.scope = 'global' AND data_source.type <> 'static'
      CROSS JOIN ${refsIn('o.options::text')}
      WHERE TRUE ${sourceScope} ${filter}
    )`;
}

export interface SqlQuery {
  sql: string;
  params: unknown[];
}

export interface DependentRow {
  id: string;
  type: 'app' | 'module' | 'workflow' | 'data_source';
  slug: string | null;
  name: string | null;
  owner_id: string | null;
  owner_first_name: string | null;
  owner_last_name: string | null;
  folder_id: string | null;
  use_branch_id: string;
  in_released_version: boolean;
  environments: string[];
}

export interface DependentsPage {
  total: number;
  environments: number;
  unhydrated: number;
  rows: DependentRow[];
}

/**
 * Apps, modules, workflows and data sources that reference one constant, one row each, sorted by name then id.
 * An app's uses are per version, so it lists as `All` environments; a data source lists the environments whose
 * options hold the reference. `summary.environments` is the environments the constant is in use in: every one of
 * the workspace once any app, module or workflow uses it, else the data source environments.
 */
export function dependentsQueries(
  s: UsageScope & { checkReleased: boolean },
  key: ConstantKey,
  f: DependentsFilter,
  limit: number,
  offset: number
): { summary: SqlQuery; page: SqlQuery; unhydrated: SqlQuery } {
  const build = (finish: (p: SqlParams) => string): SqlQuery => {
    const p = new SqlParams();
    const branch = `${p.add(s.branchId)}::uuid`;
    const def = `${p.add(s.defaultBranchId)}::uuid`;
    const onBranch = (alias: string) => bindBranch(appVersionOnBranch(alias, 'b'), 'b', branch);
    const types = f.types?.length ? `AND type = ANY(${p.add(f.types)}::text[])` : '';
    const search = f.search ? `AND name ILIKE ${p.add(`%${f.search.replace(/[\\%_]/g, '\\$&')}%`)}` : '';
    const sql = `WITH ${usageRefsCtes(p, s, key)},
    app_use AS (
      SELECT ev.app_id,
             (array_agg(ev.branch_id ORDER BY (ev.branch_id = ${def}) DESC, ev.branch_id))[1] AS use_branch_id,
             ${s.checkReleased ? 'COALESCE(bool_or(ev.id = a.current_version_id), FALSE)' : 'FALSE'} AS in_released_version
      FROM app_refs r JOIN eligible ev ON ev.id = r.version_id JOIN apps a ON a.id = ev.app_id
      GROUP BY ev.app_id
    ),
    meta AS (
      SELECT DISTINCT ON (mv.app_id) mv.app_id, mv.app_name, mv.slug FROM app_versions mv
      WHERE mv.app_id IN (SELECT app_id FROM app_use)
      ORDER BY mv.app_id, (NOT ${onBranch('mv')}) ASC, mv.is_stub ASC, mv.updated_at DESC
    ),
    data_source_use AS (
      SELECT r.data_source_id,
             (array_agg(r.branch_id ORDER BY (r.branch_id = ${def}) DESC, r.branch_id))[1] AS use_branch_id
      FROM data_source_refs r GROUP BY r.data_source_id
    ),
    entities AS (
      SELECT a.id, CASE a.type WHEN 'front-end' THEN 'app' ELSE a.type END AS type,
             COALESCE(meta.slug, a.slug) AS slug, COALESCE(meta.app_name, a.name) AS name,
             u.id AS owner_id, u.first_name AS owner_first_name, u.last_name AS owner_last_name,
             fa.folder_id AS folder_id, au.use_branch_id, au.in_released_version,
             ARRAY['${ALL_ENVIRONMENTS}']::text[] AS environments
      FROM app_use au
      JOIN apps a ON a.id = au.app_id
      LEFT JOIN meta ON meta.app_id = a.id
      LEFT JOIN users u ON u.id = a.user_id
      LEFT JOIN folder_apps fa ON fa.app_id = a.id AND fa.branch_id = au.use_branch_id
      UNION ALL
      SELECT data_source.id, 'data_source', NULL::text,
             (SELECT v.name FROM data_source_versions v WHERE v.data_source_id = data_source.id AND v.branch_id = du.use_branch_id),
             u.id, u.first_name, u.last_name, NULL::uuid, du.use_branch_id, FALSE,
             (SELECT COALESCE(array_agg(e.name ORDER BY e.priority), ARRAY[]::text[]) FROM app_environments e
              WHERE e.organization_id = ${p.add(s.organizationId)}
                AND e.id IN (SELECT x.environment_id FROM data_source_refs x WHERE x.data_source_id = data_source.id))
      FROM data_source_use du
      JOIN data_sources data_source ON data_source.id = du.data_source_id
      LEFT JOIN users u ON u.id = data_source.created_by
    ),
    scoped AS (SELECT * FROM entities WHERE TRUE ${types} ${search})
    ${finish(p)}`;
    return { sql, params: p.values };
  };

  const summary = build(
    (p) => `SELECT COUNT(*)::int AS total,
      CASE WHEN COALESCE(bool_or('${ALL_ENVIRONMENTS}' = ANY(environments)), FALSE)
           THEN (SELECT COUNT(*)::int FROM app_environments WHERE organization_id = ${p.add(s.organizationId)})
           ELSE (SELECT COUNT(DISTINCT x)::int FROM scoped s2, unnest(s2.environments) x) END AS environments
    FROM scoped`
  );
  const page = build(
    (p) => `SELECT * FROM scoped ORDER BY name ASC, id ASC LIMIT ${p.add(limit)} OFFSET ${p.add(offset)}`
  );
  return { summary, page, unhydrated: unhydratedQuery(s) };
}

// Git-sync stubs have no content to scan, so they are counted for the whole branch scope and workspace.
function unhydratedQuery(s: UsageScope): SqlQuery {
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

/** How many apps, modules, workflows and data sources reference each constant, keyed by prefix and name. */
export function usageCountsQuery(s: UsageScope): SqlQuery {
  const p = new SqlParams();
  const sql = `WITH ${usageRefsCtes(p, s)}
    SELECT prefix, name, COUNT(*)::int AS count FROM (
      SELECT DISTINCT ev.app_id AS id, r.prefix, r.name FROM app_refs r JOIN eligible ev ON ev.id = r.version_id
      UNION
      SELECT DISTINCT data_source_id, prefix, name FROM data_source_refs
    ) uses GROUP BY prefix, name`;
  return { sql, params: p.values };
}
