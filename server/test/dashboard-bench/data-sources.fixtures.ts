import { getDefaultDataSource } from 'test-helper';

// Large fixtures outlive the test connection's statement timeout.
export const slowInsert = (sql: string, params: unknown[]) =>
  getDefaultDataSource().transaction(async (manager) => {
    await manager.query("SET LOCAL statement_timeout = '180s'");
    await manager.query(sql, params);
  });

/** Sources `Source {from+1}` to `Source {to}` of one workspace, on one branch. */
export async function seedSources(org: string, owner: string, branch: string, from: number, to: number) {
  await slowInsert(
    `WITH added AS (
       INSERT INTO data_sources (name, kind, type, scope, organization_id, created_by)
       SELECT 'ds', (ARRAY['restapi','postgresql','mysql'])[1 + n % 3], 'default', 'global', $1, $2
       FROM generate_series($4::int + 1, $5::int) n RETURNING id
     ), numbered AS (SELECT id, $4::int + row_number() OVER () AS n FROM added)
     INSERT INTO data_source_versions (data_source_id, branch_id, name, is_active, updated_at)
     SELECT id, $3, 'Source ' || n, true, now() - n * interval '1 second' FROM numbered`,
    [org, owner, branch, from, to]
  );
}

/** `fanOut` data queries, in one app of the workspace, for each source numbered above `from` on the branch. */
export async function seedQueries(branch: string, owner: string, org: string, from: number, fanOut: number) {
  const db = getDefaultDataSource();
  // Every query row would otherwise re-update the same app version. Disposable clone only.
  await db.query('ALTER TABLE data_queries DISABLE TRIGGER USER');
  await slowInsert(
    `WITH app AS (INSERT INTO apps (user_id, organization_id, type) VALUES ($3, $4, 'front-end') RETURNING id),
     version AS (
       INSERT INTO app_versions (app_id, branch_id, name, app_name, slug, icon, icon_color, status, version_type, is_stub)
       SELECT id, $1, 'v1', 'Usage ' || id::text, id::text, 'blocks', 'purple', 'DRAFT', 'version', false FROM app
       RETURNING id
     )
     INSERT INTO data_queries (data_source_id, app_version_id, name)
     SELECT v.data_source_id, version.id, 'q' || q
     FROM data_source_versions v CROSS JOIN version CROSS JOIN generate_series(1, $5::int) q
     WHERE v.branch_id = $1 AND substring(v.name FROM 8)::int > $2`,
    [branch, from, owner, org, fanOut]
  );
  await db.query('ALTER TABLE data_queries ENABLE TRIGGER USER');
}
