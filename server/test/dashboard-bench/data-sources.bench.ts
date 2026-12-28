import * as request from 'supertest';
import { PostgresQueryRunner } from 'typeorm/driver/postgres/PostgresQueryRunner';
import {
  createAdmin,
  createBuilder,
  createFolder,
  getDefaultDataSource,
  getTooljetDbDataSource,
  initTestApp,
  resolveOrSeedDefaultBranch,
  withRealTransactions,
} from 'test-helper';
import { Load, measure } from './measure';
import { observeDashboard } from './telemetry';

jest.retryTimes(0);
const telemetry = process.env.BENCH_OTEL;
const observe = telemetry === 'on' ? observeDashboard() : undefined;
const edition = process.env.TOOLJET_EDITION;
const list = (value: string) => value.split(',').map(Number);
const sizes = list(process.env.BENCH_SIZES ?? '100');
const clients = list(process.env.BENCH_CLIENTS ?? '1,4,16');
const samples = Number(process.env.BENCH_SAMPLES ?? 100);
// Sources owned by another workspace, and data queries per source (usage counts read them).
const noise = Number(process.env.BENCH_NOISE ?? 0);
const fanOut = Number(process.env.BENCH_QUERIES ?? 0);
const report = (values: Record<string, unknown>) =>
  process.stdout.write('DASHBOARD ' + JSON.stringify({ edition, resource: 'data-source', ...values }) + '\n');

async function seedSources(org: string, owner: string, branch: string, from: number, to: number) {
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

// Large fixtures outlive the test connection's statement timeout.
const slowInsert = (sql: string, params: unknown[]) =>
  getDefaultDataSource().transaction(async (manager) => {
    await manager.query("SET LOCAL statement_timeout = '180s'");
    await manager.query(sql, params);
  });

async function explain(load: Load) {
  const db = getDefaultDataSource();
  const probe = jest.spyOn(PostgresQueryRunner.prototype, 'query');
  try {
    await load(0);
    const statements = probe.mock.calls.filter(
      ([sql]) => /^\s*WITH\b/i.test(sql) && /\bdata_source_versions\b/i.test(sql)
    );
    expect(statements.length).toBeGreaterThan(0);
    const plans = [];
    for (const [sql, params] of [...statements]) {
      const rows = await db.query('EXPLAIN (ANALYZE, BUFFERS, FORMAT JSON) ' + sql, params);
      plans.push(rows[0]['QUERY PLAN'][0]);
    }
    return plans;
  } finally {
    probe.mockRestore();
  }
}

/** @group platform */
it('measures the data sources list under independent HTTP sessions', async () => {
  if (telemetry !== undefined) {
    expect(['on', 'off']).toContain(telemetry);
    expect(Number.isSafeInteger(samples) && samples >= 100).toBe(true);
  }
  expect(sizes.every((n, i) => [100, 1000, 10000].includes(n) && n > (sizes[i - 1] ?? 0))).toBe(true);
  expect(clients.every((n) => [1, 4, 16].includes(n))).toBe(true);
  const { app } = await initTestApp(edition === 'ee' ? { plan: 'basic' } : {});
  await withRealTransactions(async () => {
    const db = getDefaultDataSource();
    for (const [connection, suffix] of [
      [db, ''],
      [getTooljetDbDataSource(), '_tjdb'],
    ] as const) {
      expect(await connection.query('SELECT current_database() AS name')).toEqual([
        { name: process.env.DASHBOARD_BENCH_DB + suffix },
      ]);
    }
    const admin = await createAdmin(app, 'owner-bench@tooljet.io');
    const org = admin.workspace.id;
    const branch = (await resolveOrSeedDefaultBranch(org)).id;
    const folder = await createFolder(app, { name: 'Performance', type: 'data_source', organizationId: org });
    const sessions = [admin];
    const roles = [createAdmin, createBuilder, createAdmin, createAdmin];
    for (let i = 1; i < Math.max(...clients); i++) {
      sessions.push(await roles[i % roles.length](app, `bench-${i}@tooljet.io`, { workspace: admin.workspace }));
    }
    if (noise) {
      const other = await createAdmin(app, 'noise-bench@tooljet.io');
      const otherBranch = (await resolveOrSeedDefaultBranch(other.workspace.id)).id;
      await seedSources(other.workspace.id, other.user.id, otherBranch, 0, noise);
    }
    // Compares a run without an index the migrations create. The name is checked because DDL takes no parameters.
    const dropIndex = process.env.BENCH_DROP_INDEX;
    if (dropIndex) {
      expect(dropIndex).toMatch(/^idx_[a-z_]+$/);
      await db.query(`DROP INDEX ${dropIndex}`);
    }
    await app.listen(0, '127.0.0.1');
    try {
      let previous = 0;
      for (const size of sizes) {
        await seedSources(org, admin.user.id, branch, previous, size);
        const added = `SELECT data_source_id AS id FROM data_source_versions
          WHERE branch_id = $1 AND substring(name FROM 8)::int > $2`;
        // Three editors per source: the list reads the latest one for "modified by".
        await slowInsert(
          `INSERT INTO user_data_source_activity (user_id, data_source_id, branch_id, last_viewed_at, last_edited_at)
           SELECT u, s.id, $1, now(), now() FROM (${added}) s CROSS JOIN unnest($3::uuid[]) u`,
          [branch, previous, sessions.slice(0, 3).map((s) => s.user.id)]
        );
        if (!previous)
          await slowInsert(
            `INSERT INTO folder_data_sources (folder_id, data_source_id, branch_id)
             SELECT $2, data_source_id, $1 FROM data_source_versions WHERE branch_id = $1 ORDER BY name LIMIT 30`,
            [branch, folder.id]
          );
        if (fanOut) {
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
             SELECT s.id, version.id, 'q' || q FROM (${added}) s CROSS JOIN version CROSS JOIN generate_series(1, $5::int) q`,
            [branch, previous, admin.user.id, org, fanOut]
          );
          await db.query('ALTER TABLE data_queries ENABLE TRIGGER USER');
        }
        previous = size;
        await db.query(
          'ANALYZE data_sources, data_source_versions, folder_data_sources, user_data_source_activity, data_queries, app_versions, apps, folders, users'
        );

        const cases = [
          ['root', 1, {}, size - 29],
          ['root', 10, {}, size - 29],
          ['root', 50, {}, size - 29],
          ['search-broad', 50, { search: 'Source' }, size],
          ['search-none', 50, { search: 'nomatch' }, 0],
          ['folder', 50, { folder_id: folder.id }, 30],
        ] as const;
        for (const [mode, pageSize, params, total] of cases) {
          // Compare matching pages in each mode when measuring instrumentation overhead.
          if (telemetry && (pageSize !== 50 || mode === 'search-none')) continue;
          const load: Load = async (index) => {
            const start = performance.now();
            const result = await request(app.getHttpServer())
              .get('/api/v2/data-sources')
              .query({ page: 1, page_size: pageSize, ...params })
              .set('Cookie', sessions[index].cookie)
              .set('tj-workspace-id', org)
              .timeout(30000);
            const ms = performance.now() - start;
            expect(result.status).toBe(200);
            if (index === 0) expect(result.body.total).toBe(total);
            return { body: result.body, ms, bytes: Buffer.byteLength(result.text) };
          };
          const context = { size, noise, fanOut, dropIndex: dropIndex ?? null, mode, pageSize };
          if (pageSize === 50 && process.env.BENCH_PLANS === '1') report({ ...context, plans: await explain(load) });
          const controls: unknown[] = [];
          for (let i = 0; i < sessions.length; i++) controls.push((await load(i)).body);
          for (const concurrency of clients) {
            const rounds = Math.ceil(samples / concurrency);
            const label = mode.startsWith('search') ? 'search' : mode;
            const before = await observe?.(label);
            const result = await measure(load, controls, concurrency, rounds);
            if (observe && before) {
              const after = await observe(label);
              // Two warmup batches also traverse the service.
              expect(after.lists - before.lists).toBe(result.n + 2 * concurrency);
              expect(after.queries - before.queries).toBeGreaterThanOrEqual(result.n);
            }
            report({ ...context, telemetry, ...result });
          }
        }
      }
    } finally {
      app.getHttpServer().close();
    }
  });
});
