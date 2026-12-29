import * as request from 'supertest';
import {
  createAdmin,
  getDefaultDataSource,
  getTooljetDbDataSource,
  initTestApp,
  resolveOrSeedDefaultBranch,
  withRealTransactions,
} from 'test-helper';
import { seedSources } from './data-sources.fixtures';
import { Load, measure } from './measure';

jest.retryTimes(0);
const samples = Number(process.env.BENCH_SAMPLES ?? 100);
const clients = (process.env.BENCH_CLIENTS ?? '1,4').split(',').map(Number);
const report = (values: Record<string, unknown>) =>
  process.stdout.write('DASHBOARD ' + JSON.stringify({ edition: 'ce', resource: 'auth', ...values }) + '\n');

/** @group platform */
it('measures authenticated HTTP requests with real database transactions', async () => {
  expect(process.env.TOOLJET_EDITION).toBe('ce');
  expect(Number.isInteger(samples) && samples > 0).toBe(true);
  expect(clients.every((n) => [1, 4, 16].includes(n))).toBe(true);
  const { app } = await initTestApp();
  await withRealTransactions(async () => {
    for (const [connection, suffix] of [
      [getDefaultDataSource(), ''],
      [getTooljetDbDataSource(), '_tjdb'],
    ] as const) {
      expect(await connection.query('SELECT current_database() AS name')).toEqual([
        { name: process.env.DASHBOARD_BENCH_DB + suffix },
      ]);
    }
    const admin = await createAdmin(app, 'auth-bench-owner@tooljet.io');
    const workspace = admin.workspace;
    const branch = (await resolveOrSeedDefaultBranch(workspace.id)).id;
    const sessions = [admin];
    for (let i = 1; i < Math.max(...clients); i++) {
      sessions.push(await createAdmin(app, `auth-bench-${i}@tooljet.io`, { workspace }));
    }
    await seedSources(workspace.id, admin.user.id, branch, 0, 100);
    await getDefaultDataSource().query('ANALYZE data_sources, data_source_versions');
    await app.listen(0, '127.0.0.1');
    try {
      const cases = [
        { mode: 'workspace-context', path: '/api/workspace-context/organizations', params: {}, explicit: false },
        {
          mode: 'workspace-context',
          path: '/api/workspace-context/organizations',
          params: { branch_id: branch },
          explicit: true,
        },
        { mode: 'data-sources', path: '/api/v2/data-sources', params: { page: 1, page_size: 50 }, explicit: false },
        {
          mode: 'data-sources',
          path: '/api/v2/data-sources',
          params: { page: 1, page_size: 50, branch_id: branch },
          explicit: true,
        },
      ];
      for (const { mode, path, params, explicit } of cases) {
        const load: Load = async (index) => {
          const start = performance.now();
          const result = await request(app.getHttpServer())
            .get(path)
            .query(params)
            .set('Cookie', sessions[index].cookie)
            .set('tj-workspace-id', workspace.id)
            .timeout(15000);
          const ms = performance.now() - start;
          if (result.status !== 200) report({ mode, explicit, status: result.status });
          expect(result.status).toBe(200);
          if (mode === 'data-sources') {
            expect(result.body.total).toBe(100);
            expect(result.body.items).toHaveLength(50);
          } else {
            expect(result.body).toContainEqual(expect.objectContaining({ id: workspace.id }));
          }
          return { body: result.body, ms, bytes: Buffer.byteLength(result.text) };
        };
        const controls = await Promise.all(sessions.map((_, i) => load(i).then((r) => r.body)));
        for (const concurrency of clients) {
          report({ mode, explicit, ...(await measure(load, controls, concurrency, Math.ceil(samples / concurrency))) });
        }
      }
    } finally {
      app.getHttpServer().close();
    }
  });
});
