import * as request from 'supertest';
import { PostgresQueryRunner } from 'typeorm/driver/postgres/PostgresQueryRunner';
import { AbilityService } from '@modules/ability/interfaces/IService';
import { APP_TYPES } from '@modules/apps/constants';
import { ResourceType } from '@modules/group-permissions/constants';
import { getPermissionResourceForAppType } from '@modules/folder-apps/util.service';
import {
  createAdmin,
  createBuilder,
  createUserGroupPermissions,
  getDefaultDataSource,
  getTooljetDbDataSource,
  initTestApp,
  resolveOrSeedDefaultBranch,
  withRealTransactions,
} from 'test-helper';
import { measure } from './measure';

jest.retryTimes(0);
const samples = Number(process.env.BENCH_SAMPLES ?? 100);
const grants = Number(process.env.BENCH_GRANTS ?? 1000);
const types = (process.env.BENCH_TYPE ?? 'front-end,module').split(',') as APP_TYPES[];
const report = (values: Record<string, unknown>) =>
  process.stdout.write('DASHBOARD ' + JSON.stringify({ edition: 'ce', grants, ...values }) + '\n');

const granularTypes = {
  [APP_TYPES.FRONT_END]: ResourceType.APP,
  [APP_TYPES.MODULE]: ResourceType.MODULE,
  [APP_TYPES.WORKFLOW]: ResourceType.WORKFLOWS,
};

async function seedApps(workspace: string, owner: string, branch: string, type: APP_TYPES): Promise<string[]> {
  const db = getDefaultDataSource();
  return db.transaction(async (manager) => {
    await manager.query("SET LOCAL statement_timeout = '60s'");
    // Only the disposable clone is modified. Keep foreign key checks active.
    await manager.query('ALTER TABLE app_versions DISABLE TRIGGER USER');
    await manager.query(
      `WITH added AS (
        INSERT INTO apps (user_id, organization_id, type)
        SELECT $1, $2, $3 FROM generate_series(1, $4::int) RETURNING id
      )
      INSERT INTO app_versions (app_id, branch_id, name, app_name, slug, icon, icon_color, status, version_type, is_stub, updated_at)
      SELECT a.id, $5, 'v'||v, 'Report '||a.id::text, a.id::text||'-'||v, 'blocks', 'purple',
        (CASE WHEN v=1 THEN 'DRAFT' ELSE 'PUBLISHED' END)::version_status_enum, 'version'::app_version_type,
        false, now()-v*interval '1 day' FROM added a CROSS JOIN generate_series(1,3) v`,
      [owner, workspace, type, grants + 1, branch]
    );
    await manager.query('ALTER TABLE app_versions ENABLE TRIGGER USER');
    const rows: { id: string }[] = await manager.query(
      'SELECT id FROM apps WHERE organization_id = $1 AND type = $2 ORDER BY id',
      [workspace, type]
    );
    return rows.map((row) => row.id);
  });
}

async function seedGrants(group: string, type: APP_TYPES, ids: string[]) {
  // Equivalent to grantAppPermission's granular -> apps_group_permissions ->
  // group_apps chain, batched to avoid 1000 fixture setup round trips.
  await getDefaultDataSource().query(
    `WITH granular AS (
      INSERT INTO granular_permissions (group_id, name, type, is_all)
      VALUES ($1, 'Selected resources', $2, false) RETURNING id
    ), app_permission AS (
      INSERT INTO apps_group_permissions (granular_permission_id, app_type, can_edit, can_view)
      SELECT id, $3, true, true FROM granular RETURNING id
    )
    INSERT INTO group_apps (apps_group_permissions_id, app_id)
    SELECT app_permission.id, app_id FROM app_permission CROSS JOIN unnest($4::uuid[]) AS app_id`,
    [group, granularTypes[type], type, ids]
  );
}

type PermissionCall = { resources: string[]; ms: number; editable: number | null };

/** @group platform */
it('measures a member with granular per-app grants over HTTP', async () => {
  expect(process.env.TOOLJET_EDITION).toBe('ce');
  expect(Number.isInteger(samples) && samples > 0 && samples <= 1000).toBe(true);
  expect(Number.isInteger(grants) && grants > 0 && grants <= 10000).toBe(true);
  expect(types.every((type) => Object.values(APP_TYPES).includes(type))).toBe(true);
  const { app } = await initTestApp();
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
    const ability = app.get(AbilityService);
    await app.listen(0, '127.0.0.1');
    try {
      for (const type of types) {
        const owner = await createAdmin(app, `grants-owner-${type}@tooljet.io`);
        const workspace = owner.workspace;
        const member = await createBuilder(app, `grants-member-${type}@tooljet.io`, { workspace });
        const [{ groupId }] = await createUserGroupPermissions(app, member.user, ['selected-resource-grants']);
        // Replace the default builder's workspace-wide grant with the selected-resource
        // fixture. CE's permission management UI is license gated, but its resolver reads
        // stored granular permissions. Leave group membership and role flags intact.
        await db.query(
          `UPDATE granular_permissions gp SET is_all = false
          FROM permission_groups p
          WHERE gp.group_id = p.id AND p.organization_id = $1 AND p.name = 'builder' AND gp.type = $2`,
          [workspace.id, granularTypes[type]]
        );

        const branch = (await resolveOrSeedDefaultBranch(workspace.id)).id;
        const ids = await seedApps(workspace.id, owner.user.id, branch, type);
        expect(ids).toHaveLength(grants + 1);
        const eligibleIds = ids.slice(0, grants);
        const get = () =>
          request(app.getHttpServer())
            .get('/api/v2/apps')
            .query({ type, page: 1, page_size: 50 })
            .set('Cookie', member.cookie)
            .set('tj-workspace-id', workspace.id)
            .timeout(15000);
        const before = await get();
        report({ resource: type, beforeGrants: { status: before.status, total: before.body.total ?? null } });
        expect(before.status).toBe(200);
        expect(before.body.total).toBe(0);
        await seedGrants(groupId, type, eligibleIds);
        const [fixture]: { count: number }[] = await db.query(
          `SELECT count(DISTINCT ga.app_id)::int AS count
          FROM group_users gu
          JOIN permission_groups pg ON pg.id = gu.group_id
          JOIN granular_permissions gp ON gp.group_id = pg.id
          JOIN apps_group_permissions agp ON agp.granular_permission_id = gp.id
          JOIN group_apps ga ON ga.apps_group_permissions_id = agp.id
          JOIN apps a ON a.id = ga.app_id
          WHERE gu.user_id = $1 AND pg.organization_id = $2 AND gp.type = $3
            AND NOT gp.is_all AND agp.can_edit AND agp.can_view AND a.organization_id = $2 AND a.type = $4`,
          [member.user.id, workspace.id, granularTypes[type], type]
        );
        expect(fixture.count).toBe(grants);
        report({ resource: type, fixtureGrantedApps: fixture.count });
        await db.query(
          'ANALYZE apps, app_versions, group_users, permission_groups, granular_permissions, apps_group_permissions, group_apps'
        );
        const calls: PermissionCall[] = [];
        const resolve = ability.resourceActionsPermission;
        const spy = jest.spyOn(ability, 'resourceActionsPermission').mockImplementation(async (...args) => {
          const start = performance.now();
          const result = await resolve.apply(ability, args);
          const bucket = result[getPermissionResourceForAppType(type)];
          calls.push({
            resources: args[1].resources?.map(({ resource }) => resource) ?? [],
            ms: performance.now() - start,
            editable:
              bucket && 'editableAppsId' in bucket
                ? bucket.editableAppsId.length
                : bucket && 'editableWorkflowsId' in bucket
                  ? bucket.editableWorkflowsId.length
                  : null,
          });
          return result;
        });
        try {
          const sql = jest.spyOn(PostgresQueryRunner.prototype, 'query');
          let control: Awaited<ReturnType<typeof get>>;
          let queries: typeof sql.mock.calls;
          try {
            control = await get();
            queries = [...sql.mock.calls];
          } finally {
            sql.mockRestore();
          }
          const permissionQueries = [];
          for (const [statement, parameters] of queries) {
            if (!statement.includes('FROM "permission_groups" "groupPermissions"')) continue;
            const rows: { groupApps_id?: string; app_links?: unknown[] }[] = await db.query(statement, parameters);
            permissionQueries.push({
              joinedRows: rows.length,
              links: rows.reduce((sum, row) => sum + (row.app_links?.length ?? Number(!!row.groupApps_id)), 0),
            });
          }
          report({
            resource: type,
            status: control.status,
            total: control.body.total ?? null,
            sql: queries.length,
            permissionQueries,
            permissionCalls: calls.map(({ resources, editable }) => ({ resources, editable })),
          });
          expect(control.status).toBe(200);
          // CE does not resolve workflow grants. An empty list verifies isolation only.
          if (type === APP_TYPES.WORKFLOW) {
            expect(control.body).toMatchObject({ total: 0, items: [] });
            report({ resource: type, diagnostic: 'No workflow grants in CE', timings: 'skipped' });
            continue;
          }
          expect(control.body.total).toBe(eligibleIds.length);
          expect(control.body.items).toHaveLength(Math.min(eligibleIds.length, 50));
          const permitted = new Set(eligibleIds);
          for (const item of control.body.items) {
            expect(permitted.has(item.id)).toBe(true);
            expect(item.actions.edit).toBe(true);
          }
          const traces: PermissionCall[][] = [];
          const metrics = await measure(
            async () => {
              calls.length = 0;
              const start = performance.now();
              const result = await get();
              const ms = performance.now() - start;
              expect(result.status).toBe(200);
              traces.push([...calls]);
              return { body: result.body, ms, bytes: Buffer.byteLength(result.text) };
            },
            [control.body],
            1,
            samples
          );
          const timed = traces.slice(-samples);
          const phaseTimes = new Map<string, number[]>();
          for (const trace of timed) {
            for (const call of trace) {
              const key = call.resources.join(',') || 'coarse';
              const phase = phaseTimes.get(key) ?? [];
              phase.push(call.ms);
              phaseTimes.set(key, phase);
            }
          }
          const permissionResolution = [...phaseTimes.entries()].map(([resources, times]) => {
            times.sort((a, b) => a - b);
            const percentile = (p: number) => Number(times[Math.ceil(times.length * p) - 1].toFixed(2));
            return { resources, callsPerRequest: times.length / samples, p50: percentile(0.5), p95: percentile(0.95) };
          });
          report({
            resource: type,
            role: 'builder',
            pageSize: 50,
            ...metrics,
            permissionCallsPerRequest: timed.reduce((sum, trace) => sum + trace.length, 0) / samples,
            permissionResolution,
          });
        } finally {
          spy.mockRestore();
        }
      }
    } finally {
      app.getHttpServer().close();
    }
  });
});
