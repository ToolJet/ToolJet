import { randomUUID } from 'crypto';
import * as request from 'supertest';
import { PostgresQueryRunner } from 'typeorm/driver/postgres/PostgresQueryRunner';
import {
  createAdmin,
  createFolder,
  getDefaultDataSource,
  getTooljetDbDataSource,
  initTestApp,
  resolveOrSeedDefaultBranch,
  withRealTransactions,
} from 'test-helper';
import { seedQueries, seedSources } from './data-sources.fixtures';

jest.retryTimes(0);
const edition = process.env.TOOLJET_EDITION;
const list = (value: string) => value.split(',').map(Number);
const sizes = list(process.env.BENCH_SIZES ?? '1000');
const itemCounts = list(process.env.BENCH_ITEMS ?? '1,10,50');
const samples = Number(process.env.BENCH_SAMPLES ?? 20);
// Data queries per source, and sources owned by another workspace (with as many queries each).
const fanOut = Number(process.env.BENCH_QUERIES ?? 10);
const noise = Number(process.env.BENCH_NOISE ?? 0);
const report = (values: Record<string, unknown>) =>
  process.stdout.write('DASHBOARD ' + JSON.stringify({ edition, resource: 'data-source-bulk', ...values }) + '\n');

/** @group platform */
it('measures the data sources bulk operations', async () => {
  expect(sizes.every((n, i) => [100, 1000, 10000].includes(n) && n > (sizes[i - 1] ?? 0))).toBe(true);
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
    const folderIn = async (name: string) =>
      (await createFolder(app, { name, type: 'data_source', organizationId: org })).id;
    const target = await folderIn('Move target');
    if (noise) {
      const other = await createAdmin(app, 'noise-bench@tooljet.io');
      const otherBranch = (await resolveOrSeedDefaultBranch(other.workspace.id)).id;
      await seedSources(other.workspace.id, other.user.id, otherBranch, 0, noise);
      await seedQueries(otherBranch, other.user.id, other.workspace.id, 0, fanOut);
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
        await seedQueries(branch, admin.user.id, org, previous, fanOut);
        previous = size;
        await db.query('ANALYZE data_sources, data_source_versions, data_queries, app_versions, apps, folders');
        const used: string[] = (
          await db.query(
            `SELECT data_source_id AS id FROM data_source_versions WHERE branch_id = $1 ORDER BY name LIMIT $2`,
            [branch, Math.max(...itemCounts)]
          )
        ).map((row) => row.id);

        // Sources a sample may delete: no queries, unnumbered names so seedQueries never matches them.
        const spare = async (count: number) => {
          const ids = Array.from({ length: count }, () => randomUUID());
          await db.query(
            `WITH added AS (
               INSERT INTO data_sources (id, name, kind, type, scope, organization_id, created_by)
               SELECT id, 'ds', 'restapi', 'default', 'global', $2, $3 FROM unnest($1::uuid[]) id RETURNING id
             )
             INSERT INTO data_source_versions (data_source_id, branch_id, name, is_active)
             SELECT id, $4, 'Spare ' || id::text, true FROM added`,
            [ids, org, admin.user.id, branch]
          );
          return ids;
        };

        const post = async (path: string, body: Record<string, unknown>, blocked: string[]) => {
          const start = performance.now();
          const result = await request(app.getHttpServer())
            .post(`/api/v2/data-sources/${path}`)
            .set('Cookie', admin.cookie)
            .set('tj-workspace-id', org)
            .send(body)
            .timeout(120000);
          const ms = performance.now() - start;
          expect(result.status).toBe(200);
          expect([...result.body.blocked_ids].sort()).toEqual([...blocked].sort());
          return ms;
        };
        const timed = async (context: Record<string, unknown>, sample: () => Promise<() => Promise<number>>) => {
          const times: number[] = [];
          let statements = 0;
          // The first run warms up and counts statements; it is not timed.
          for (let i = 0; i <= samples; i++) {
            const run = await sample();
            const probe = i === 0 && jest.spyOn(PostgresQueryRunner.prototype, 'query');
            const ms = await run();
            if (probe) {
              statements = probe.mock.calls.length;
              probe.mockRestore();
            } else times.push(ms);
          }
          times.sort((a, b) => a - b);
          const at = (q: number) => Math.round(times[Math.ceil(q * times.length) - 1] * 100) / 100;
          report({
            size,
            noise,
            fanOut,
            dropIndex: dropIndex ?? null,
            ...context,
            statements,
            p50: at(0.5),
            p95: at(0.95),
          });
        };

        for (const items of itemCounts) {
          const selected = used.slice(0, items);
          await timed(
            { operation: 'delete-refused', items },
            async () => () => post('bulk-delete', { data_source_ids: selected, branch_id: branch }, selected)
          );
          // With a branch the version row goes (the UI's path); without one the data source does.
          for (const [operation, scope] of [
            ['delete-on-branch', { branch_id: branch }],
            ['delete-whole', {}],
          ] as const) {
            await timed({ operation, items }, async () => {
              const ids = await spare(items);
              return () => post('bulk-delete', { data_source_ids: ids, ...scope }, []);
            });
          }
          const move = { data_source_ids: selected, folder_id: target, branch_id: branch };
          const remove = { data_source_ids: selected, branch_id: branch };
          await timed({ operation: 'move', items }, async () => {
            await post('bulk-remove', remove, []);
            return () => post('bulk-move', move, []);
          });
          await timed({ operation: 'remove', items }, async () => {
            await post('bulk-move', move, []);
            return () => post('bulk-remove', remove, []);
          });
          // One source with queries in each folder: every folder is deleted, every source stays.
          let round = 0;
          await timed({ operation: 'delete-folders', items }, async () => {
            const folders: string[] = [];
            await db.query(`DELETE FROM folder_data_sources WHERE data_source_id = ANY($1::uuid[])`, [selected]);
            round++;
            for (const [i, id] of selected.entries()) {
              folders.push(await folderIn(`Bulk ${size}-${items}-${round}-${i}`));
              await db.query(
                `INSERT INTO folder_data_sources (folder_id, data_source_id, branch_id) VALUES ($1, $2, $3)`,
                [folders[i], id, branch]
              );
            }
            const body = { folder_ids: folders, mode: 'folder_and_data_sources', branch_id: branch };
            return () => post('folders/bulk-delete', body, []);
          });
        }
      }
    } finally {
      app.getHttpServer().close();
    }
  });
});
