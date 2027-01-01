import { randomUUID } from 'crypto';
import * as request from 'supertest';
import { PostgresQueryRunner } from 'typeorm/driver/postgres/PostgresQueryRunner';
import {
  createAdmin,
  getDefaultDataSource,
  initTestApp,
  resolveOrSeedDefaultBranch,
  seedDashboardApp,
  withRealTransactions,
} from 'test-helper';

jest.retryTimes(0);
const edition = process.env.TOOLJET_EDITION;
const itemCounts = (process.env.BENCH_ITEMS ?? '1,10,50').split(',').map(Number);
const samples = Number(process.env.BENCH_SAMPLES ?? 100);

/** @group platform */
it('measures the bulk app delete', async () => {
  const { app } = await initTestApp(edition === 'ee' ? { plan: 'basic' } : {});
  await withRealTransactions(async () => {
    const db = getDefaultDataSource();
    expect(await db.query('SELECT current_database() AS name')).toEqual([{ name: process.env.DASHBOARD_BENCH_DB }]);
    const admin = await createAdmin(app, 'owner-bench@tooljet.io');
    const org = admin.workspace.id;
    const branch = (await resolveOrSeedDefaultBranch(org)).id;
    const { app: seed } = await seedDashboardApp(app, { user: admin.user, name: 'Seed' });
    // Copies the seed app and its versions, so a sample costs two statements to prepare.
    const spare = async (count: number) => {
      const ids = Array.from({ length: count }, () => randomUUID());
      await db.query(
        `INSERT INTO apps SELECT (jsonb_populate_record(a, to_jsonb(a) ||
           jsonb_build_object('id', i, 'name', i, 'slug', i, 'co_relation_id', i))).* FROM apps a, unnest($1::uuid[]) i WHERE a.id = $2`,
        [ids, seed.id]
      );
      await db.query(
        `INSERT INTO app_versions SELECT (jsonb_populate_record(v, to_jsonb(v) || jsonb_build_object(
           'id', gen_random_uuid(), 'app_id', i, 'co_relation_id', gen_random_uuid(), 'app_name', i, 'slug', i))).*
         FROM app_versions v, unnest($1::uuid[]) i WHERE v.app_id = $2`,
        [ids, seed.id]
      );
      return ids;
    };
    await app.listen(0, '127.0.0.1');
    try {
      for (const items of itemCounts) {
        const times: number[] = [];
        let statements = 0;
        // The first run warms up and counts statements; it is not timed.
        for (let i = 0; i <= samples; i++) {
          const ids = await spare(items);
          const probe = i === 0 && jest.spyOn(PostgresQueryRunner.prototype, 'query');
          const start = performance.now();
          const result = await request(app.getHttpServer())
            .post('/api/v2/apps/bulk-delete')
            .set('Cookie', admin.cookie)
            .set('tj-workspace-id', org)
            .send({ app_ids: ids, type: 'front-end', branch_id: branch })
            .timeout(120000);
          const ms = performance.now() - start;
          if (probe) {
            statements = probe.mock.calls.length;
            probe.mockRestore();
          } else times.push(ms);
          expect(result.body).toEqual({ blocked_ids: [] });
          expect(await db.query('SELECT id FROM apps WHERE id = ANY($1::uuid[])', [ids])).toEqual([]);
        }
        times.sort((a, b) => a - b);
        const at = (q: number) => Math.round(times[Math.ceil(q * times.length) - 1] * 100) / 100;
        const values = { edition, resource: 'app-bulk-delete', items, statements, p50: at(0.5), p95: at(0.95) };
        process.stdout.write('DASHBOARD ' + JSON.stringify(values) + '\n');
      }
    } finally {
      app.getHttpServer().close();
    }
  });
});
