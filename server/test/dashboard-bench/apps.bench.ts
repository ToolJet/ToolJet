import * as request from 'supertest';
import { PostgresQueryRunner } from 'typeorm/driver/postgres/PostgresQueryRunner';
import {
  createAdmin,
  createBuilder,
  createEndUser,
  createFolder,
  getDefaultDataSource,
  getTooljetDbDataSource,
  initTestApp,
  resolveOrSeedDefaultBranch,
  withRealTransactions,
} from 'test-helper';
import { Load, measure } from './measure';

jest.retryTimes(0);
const edition = process.env.TOOLJET_EDITION;
const resource = process.env.BENCH_TYPE ?? 'front-end';
const rounds = Number(process.env.BENCH_ROUNDS ?? 10);
const sizes = (process.env.BENCH_SIZES ?? '100').split(',').map(Number);
const clients = (process.env.BENCH_CLIENTS ?? '1,4,16').split(',').map(Number);
const report = (values: Record<string, unknown>) =>
  process.stdout.write('DASHBOARD ' + JSON.stringify({ edition, resource, ...values }) + '\n');

async function seed(org: string, owner: string, branch: string, folder: string, from: number, size: number) {
  const db = getDefaultDataSource();
  const start = performance.now();
  await db.transaction(async (manager) => {
    await manager.query("SET LOCAL statement_timeout = '60s'");
    // Bound fixture cost on large synthetic inserts. Keep FK checks active.
    // Only the disposable clone is altered, under this transaction's exclusive lock.
    if (size >= 1000) await manager.query('ALTER TABLE app_versions DISABLE TRIGGER USER');
    await manager.query(
      `WITH added AS (
      INSERT INTO apps (user_id,organization_id,type)
      SELECT $1,$2,$5 FROM generate_series(1,$3::int) RETURNING id
    )
    INSERT INTO app_versions (app_id,branch_id,name,app_name,slug,icon,icon_color,status,version_type,is_stub,updated_at)
    SELECT a.id,$4,'v'||v,'Report '||a.id::text,a.id::text||'-'||v,'blocks','purple',
      (CASE WHEN v=1 THEN 'DRAFT' ELSE 'PUBLISHED' END)::version_status_enum,'version'::app_version_type,
      false,now()-v*interval '1 day' FROM added a CROSS JOIN generate_series(1,3) v`,
      [owner, org, size - from, branch, resource]
    );
    if (size >= 1000) await manager.query('ALTER TABLE app_versions ENABLE TRIGGER USER');
    if (!from)
      await manager.query(
        `INSERT INTO folder_apps(folder_id,app_id,branch_id)
      SELECT $1,id,$2 FROM apps WHERE organization_id=$3 ORDER BY id LIMIT 30`,
        [folder, branch, org]
      );
  });
  report({ size, from, seedMs: Math.round(performance.now() - start) });
}

async function explain(load: Load) {
  const db = getDefaultDataSource();
  const probe = jest.spyOn(PostgresQueryRunner.prototype, 'query');
  try {
    await load(0);
    if (resource === 'module') {
      const visibility = probe.mock.calls.filter(([sql]) => /^SELECT "apps"\."id".*FROM "apps" "apps"/i.test(sql));
      expect(visibility).toHaveLength(1);
      const [sql, params] = visibility[0];
      const rows: { id: string }[] = await db.query(sql, params);
      report({ visibilityRows: rows.length, uniqueIds: new Set(rows.map((row) => row.id)).size });
    }
    const statements = probe.mock.calls.filter(
      ([sql]) => /^\s*WITH\b/i.test(sql) && /\bapp_versions\b/i.test(sql) && /\bfolder_apps\b/i.test(sql)
    );
    expect(statements).toHaveLength(1);
    const [statement, parameters] = statements[0];
    const plan = await db.transaction(async (manager) => {
      await manager.query('SET TRANSACTION READ ONLY');
      await manager.query("SET LOCAL statement_timeout = '15s'");
      return manager.query('EXPLAIN (ANALYZE, BUFFERS, FORMAT JSON) ' + statement, parameters);
    });
    return plan[0]['QUERY PLAN'][0];
  } finally {
    probe.mockRestore();
  }
}

/** @group platform */
it('keeps serial responses stable under independent HTTP sessions', async () => {
  expect(['front-end', 'module']).toContain(resource);
  expect(Number.isInteger(rounds) && rounds > 0 && rounds <= 1000).toBe(true);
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
    const workspace = admin.workspace;
    const org = workspace.id;
    const branch = (await resolveOrSeedDefaultBranch(org)).id;
    const folder = await createFolder(app, { name: 'Performance', type: resource, organizationId: org });
    const sessions = [admin];
    const roles = [createAdmin, createBuilder, createEndUser, createAdmin];
    for (let i = 1; i < Math.max(...clients); i++) {
      sessions.push(await roles[i % roles.length](app, 'bench-' + i + '@tooljet.io', { workspace }));
    }
    expect(new Set(sessions.map((s) => s.user.id)).size).toBe(sessions.length);
    await app.listen(0, '127.0.0.1');
    try {
      let previous = 0;
      for (const size of sizes) {
        await seed(org, admin.user.id, branch, folder.id, previous, size);
        previous = size;
        for (const stats of process.env.BENCH_GROWTH === '1' ? ['natural', 'analyzed'] : ['analyzed']) {
          if (stats === 'analyzed')
            await db.query('ANALYZE apps, app_versions, folder_apps, user_app_activity, folders, users');
          // Module grants vary by edition. A non-owner can only open the folder
          // when the same session can see it on the first root page.
          const folderAccess = new Set<number>();
          const cases = [
            ['root', {}, size - 29],
            ['search', { search: 'Report' }, size],
            ['folder', { folder_id: folder.id }, 30],
          ] as const;
          for (const [mode, params, total] of cases) {
            for (const page of mode === 'root' ? [1, 10, 50] : [50]) {
              const load = async (index: number) => {
                const start = performance.now();
                const result = await request(app.getHttpServer())
                  .get('/api/v2/apps')
                  .query({ type: resource, page: 1, page_size: page, ...params })
                  .set('Cookie', sessions[index].cookie)
                  .set('tj-workspace-id', org)
                  .timeout(15000);
                const ms = performance.now() - start;
                const endUser = index % roles.length === 2;
                const expected = mode === 'folder' && !folderAccess.has(index) ? 404 : 200;
                if (
                  mode === 'root' &&
                  page === 50 &&
                  result.body.items?.some((row: { id: string }) => row.id === folder.id)
                ) {
                  folderAccess.add(index);
                }
                if (result.status !== expected)
                  report({ size, stats, mode, index, page, status: result.status, error: result.body.message });
                expect(result.status).toBe(expected);
                if (endUser && mode !== 'folder') expect(result.body.items).toEqual([]);
                if (index === 0) {
                  expect(result.status).toBe(200);
                  expect(result.body.total).toBe(total);
                  expect(new Set(result.body.items.map((row: { id: string }) => row.id)).size).toBe(
                    result.body.items.length
                  );
                  expect(result.body.items).toHaveLength(Math.min(total, page));
                }
                return {
                  body: result.status === 404 ? result.body.message : result.body,
                  ms,
                  bytes: Buffer.byteLength(result.text),
                };
              };
              const context = { size, stats, mode, pageSize: page };
              if (page === 50 && process.env.BENCH_PLANS === '1') report({ ...context, plan: await explain(load) });
              const controls: unknown[] = [];
              for (let i = 0; i < sessions.length; i++) controls.push((await load(i)).body);
              for (const concurrency of clients) {
                report({ ...context, ...(await measure(load, controls, concurrency, rounds)) });
              }
            }
          }
        }
      }
    } finally {
      app.getHttpServer().close();
    }
  });
});
