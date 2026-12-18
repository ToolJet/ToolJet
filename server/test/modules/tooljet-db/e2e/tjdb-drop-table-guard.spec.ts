import { INestApplication } from '@nestjs/common';
import * as request from 'supertest';
import { randomUUID } from 'crypto';
import { App } from '@entities/app.entity';
import { AppVersion } from '@entities/app_version.entity';
import { DataQuery } from '@entities/data_query.entity';
import { DataSource as DataSourceEntity } from '@entities/data_source.entity';
import { InternalTable } from '@entities/internal_table.entity';
import { InternalTableMigration } from '@entities/internal_table_migration.entity';
import { InternalTableRelation } from '@entities/internal_table_relation.entity';
import { WorkspaceBranch } from '@entities/workspace_branch.entity';
import {
  closeTestApp,
  createAdmin,
  createApplicationVersion,
  createEndUser,
  ensureAppEnvironments,
  getDefaultDataSource,
  getTooljetDbDataSource,
  initTestApp,
  resolveOrSeedDefaultBranch,
  saveEntity,
  seedDashboardApp,
  uniqueEmail,
  updateEntity,
} from 'test-helper';

const HEADERS = (cookie: string[], workspaceId: string) => ({ Cookie: cookie, 'tj-workspace-id': workspaceId });

const idColumn = {
  column_name: 'id',
  data_type: 'integer',
  constraints_type: { is_not_null: true, is_primary_key: true, is_unique: true },
};
const plainColumn = (column_name: string) => ({
  column_name,
  data_type: 'integer',
  constraints_type: { is_not_null: false, is_primary_key: false, is_unique: false },
});

// The edit route compares the key column with what the table holds.
const renameKey = { ...idColumn, constraints_type: { ...idColumn.constraints_type, is_unique: false } };

const refusal = (...lines: string[]) => `Cannot delete this table.\nUsed by:\n${lines.join('\n')}`;

/** @group database */
describe('TooljetDbController drop table | refused while the table is in use', () => {
  let nestApp: INestApplication;

  beforeAll(async () => {
    ({ app: nestApp } = await initTestApp());
  });

  afterAll(async () => {
    await closeTestApp(nestApp);
  }, 60_000);

  async function setup(prefix: string) {
    expect(getTooljetDbDataSource()).toBeTruthy();
    const admin = await createAdmin(nestApp, uniqueEmail(prefix));
    const orgId = admin.workspace.id;
    const defaultBranch = await resolveOrSeedDefaultBranch(orgId);
    await ensureAppEnvironments(nestApp, orgId);
    await getTooljetDbDataSource().query(`CREATE SCHEMA IF NOT EXISTS "workspace_${orgId}"`);
    const [role] = await getTooljetDbDataSource().query(`SELECT 1 FROM pg_roles WHERE rolname = $1`, [`user_${orgId}`]);
    if (!role) await getTooljetDbDataSource().query(`CREATE ROLE "user_${orgId}"`);
    const source = await saveEntity(DataSourceEntity, {
      name: 'tooljetdb',
      kind: 'tooljetdb',
      type: 'static',
      scope: 'global',
      organizationId: orgId,
    } as Partial<DataSourceEntity>);
    return { admin, orgId, defaultBranch, sourceId: source.id };
  }
  type Workspace = Awaited<ReturnType<typeof setup>>;

  async function createTable(ws: Workspace, tableName: string, columns: unknown[] = [idColumn]): Promise<string> {
    const res = await request(nestApp.getHttpServer())
      .post(`/api/tooljet-db/organizations/${ws.orgId}/table`)
      .set(HEADERS(ws.admin.cookie, ws.orgId))
      .send({ table_name: tableName, columns, foreign_keys: [] });
    expect([200, 201]).toContain(res.statusCode);
    return res.body.result.id;
  }

  async function addForeignKey(ws: Workspace, childName: string, parentName: string, column = 'parent_id') {
    const res = await request(nestApp.getHttpServer())
      .post(`/api/tooljet-db/organizations/${ws.orgId}/table/${childName}/foreignkey`)
      .set(HEADERS(ws.admin.cookie, ws.orgId))
      .send({
        foreign_keys: [
          {
            column_names: [column],
            referenced_table_name: parentName,
            referenced_column_names: ['id'],
            on_delete: 'NO ACTION',
            on_update: 'NO ACTION',
          },
        ],
      });
    expect([200, 201]).toContain(res.statusCode);
  }

  async function seedConsumer(
    ws: Workspace,
    opts: { name: string; type?: string; branchId?: string; stub?: boolean; queries?: Record<string, unknown>[] }
  ) {
    const { app, version } = await seedDashboardApp(nestApp, {
      user: ws.admin.user,
      name: opts.name,
      type: opts.type,
      branchId: opts.branchId,
    });
    await updateEntity(AppVersion, version.id, { appName: opts.name } as Partial<AppVersion>);
    for (const options of opts.queries ?? []) {
      await saveEntity(DataQuery, {
        name: `q-${randomUUID().slice(0, 8)}`,
        options,
        dataSourceId: ws.sourceId,
        appVersionId: version.id,
      } as Partial<DataQuery>);
    }
    if (opts.stub) await updateEntity(AppVersion, version.id, { isStub: true });
    return { app, version };
  }

  const dropTable = (ws: Workspace, tableName: string, cookie: string[] = ws.admin.cookie) =>
    request(nestApp.getHttpServer())
      .delete(`/api/tooljet-db/organizations/${ws.orgId}/table/${tableName}`)
      .set(HEADERS(cookie, ws.orgId));

  const dependents = (ws: Workspace, tableId: string, query: Record<string, unknown> = {}) =>
    request(nestApp.getHttpServer())
      .get(`/api/tooljet-db/organizations/${ws.orgId}/table/${tableId}/dependents`)
      .query(query)
      .set(HEADERS(ws.admin.cookie, ws.orgId));

  const listRows = (tableId: string) => ({ operation: 'list_rows', table_id: tableId });
  const rawSql = (sqlQuery: string) => ({ operation: 'sql_execution', sql_execution: { sqlQuery } });

  const migrationCount = (tableId: string) =>
    getDefaultDataSource().manager.count(InternalTableMigration, { where: { internalTableId: tableId } });

  /** The table, all its physical tables and the migration list untouched. */
  async function expectNothingDropped(tableId: string, migrationsBefore: number) {
    const live = await getDefaultDataSource().manager.findOne(InternalTable, { where: { id: tableId } });
    const relations = await getDefaultDataSource().manager.find(InternalTableRelation, {
      where: { internalTableId: tableId },
    });
    const present = await getTooljetDbDataSource().query(
      `SELECT tablename FROM pg_tables WHERE tablename = ANY($1::text[])`,
      [relations.map((relation) => relation.id)]
    );
    expect(live).not.toBeNull();
    expect(present).toHaveLength(relations.length);
    expect(await migrationCount(tableId)).toBe(migrationsBefore);
  }

  describe('DELETE /api/tooljet-db/organizations/:organizationId/table/:tableName | Dependents', () => {
    it('should refuse the drop of a table a visual query uses, naming the app, and change nothing', async () => {
      const ws = await setup('tjguard-visual');
      const tableId = await createTable(ws, 'visual_tbl');
      await seedConsumer(ws, { name: 'Orders app', queries: [listRows(tableId)] });
      const before = await migrationCount(tableId);

      const res = await dropTable(ws, 'visual_tbl');

      expect(res.statusCode).toBe(400);
      expect(res.body.message).toBe(refusal('Orders app'));
      await expectNothingDropped(tableId, before);
    });

    it.each([
      [
        'the primary table of a join',
        (target: string, other: string) => ({
          operation: 'join_tables',
          join_table: { from: { name: target }, joins: [{ table: other }] },
        }),
      ],
      [
        'the joined table of a join',
        (target: string, other: string) => ({
          operation: 'join_tables',
          join_table: { from: { name: other }, joins: [{ table: target }] },
        }),
      ],
    ])('should refuse the drop of a table used as %s', async (_label, shape) => {
      const ws = await setup('tjguard-join');
      const tableId = await createTable(ws, 'join_tbl');
      const otherId = await createTable(ws, 'join_other_tbl');
      await seedConsumer(ws, { name: 'Join app', queries: [shape(tableId, otherId)] });

      const res = await dropTable(ws, 'join_tbl');

      expect(res.statusCode).toBe(400);
      expect(res.body.message).toBe(refusal('Join app'));
    });

    it('should refuse the drop when only raw SQL names the table, wording it may use', async () => {
      const ws = await setup('tjguard-sql');
      const tableId = await createTable(ws, 'sql_orders');
      await seedConsumer(ws, { name: 'Billing app', queries: [rawSql('SELECT * FROM sql_orders')] });
      const before = await migrationCount(tableId);

      const res = await dropTable(ws, 'sql_orders');

      expect(res.statusCode).toBe(400);
      expect(res.body.message).toBe(refusal('Billing app (may use)'));
      await expectNothingDropped(tableId, before);
    });

    it('should refuse the drop when raw SQL mentions the name only inside a string literal', async () => {
      const ws = await setup('tjguard-sql-literal');
      await createTable(ws, 'literal_tbl');
      await seedConsumer(ws, { name: 'Label app', queries: [rawSql(`SELECT 'literal_tbl' AS label`)] });

      const res = await dropTable(ws, 'literal_tbl');

      expect(res.statusCode).toBe(400);
      expect(res.body.message).toBe(refusal('Label app (may use)'));
    });

    it('should let the drop through when the table name only reaches raw SQL through a binding', async () => {
      const ws = await setup('tjguard-sql-dynamic');
      await createTable(ws, 'dynamic_tbl');
      await seedConsumer(ws, { name: 'Dynamic app', queries: [rawSql('SELECT * FROM {{queries.pick.data}}')] });

      const res = await dropTable(ws, 'dynamic_tbl');

      expect(res.statusCode).toBe(200);
    });

    it('should refuse the drop when another table holds a foreign key into it, naming that table', async () => {
      const ws = await setup('tjguard-fk');
      const parentId = await createTable(ws, 'fk_parent');
      await createTable(ws, 'fk_child', [idColumn, plainColumn('parent_id')]);
      await addForeignKey(ws, 'fk_child', 'fk_parent');
      const before = await migrationCount(parentId);

      const res = await dropTable(ws, 'fk_parent');

      expect(res.statusCode).toBe(400);
      expect(res.body.message).toBe(refusal('fk_child (foreign key)'));
      await expectNothingDropped(parentId, before);
    });

    it('should allow the drop of a table whose only foreign key points at itself', async () => {
      const ws = await setup('tjguard-fk-self');
      await createTable(ws, 'self_tbl', [idColumn, plainColumn('parent_id')]);
      await addForeignKey(ws, 'self_tbl', 'self_tbl');

      const res = await dropTable(ws, 'self_tbl');

      expect(res.statusCode).toBe(200);
    });

    it('should let the drop through when a query switched to raw SQL keeps visual options for the table', async () => {
      const ws = await setup('tjguard-visual-stale');
      const tableId = await createTable(ws, 'visual_stale_tbl');
      await createTable(ws, 'visual_stale_other');
      await seedConsumer(ws, {
        name: 'Switched app',
        queries: [{ ...listRows(tableId), ...rawSql('SELECT * FROM visual_stale_other') }],
      });

      const res = await dropTable(ws, 'visual_stale_tbl');

      expect(res.statusCode).toBe(200);
    });

    it('should drop an unused table in every way the drop always did', async () => {
      const ws = await setup('tjguard-unused');
      const tableId = await createTable(ws, 'unused_tbl');
      const relations = await getDefaultDataSource().manager.find(InternalTableRelation, {
        where: { internalTableId: tableId },
      });

      const res = await dropTable(ws, 'unused_tbl');

      expect(res.statusCode).toBe(200);
      expect(await getDefaultDataSource().manager.findOne(InternalTable, { where: { id: tableId } })).toBeNull();
      const present = await getTooljetDbDataSource().query(
        `SELECT tablename FROM pg_tables WHERE tablename = ANY($1::text[])`,
        [relations.map((relation) => relation.id)]
      );
      expect(present).toEqual([]);
    });

    it('should allow the drop when only a git-sync stub uses the table, and show the stub as unhydrated', async () => {
      const ws = await setup('tjguard-stub');
      const tableId = await createTable(ws, 'stub_tbl');
      await seedConsumer(ws, { name: 'Stub app', stub: true, queries: [listRows(tableId)] });

      const listed = await dependents(ws, tableId, { scope: 'all' });
      const res = await dropTable(ws, 'stub_tbl');

      expect(listed.body.summary).toMatchObject({ total: 0, unhydrated: 1 });
      expect(res.statusCode).toBe(200);
    });

    it('should refuse the drop when the only user is a version on another branch', async () => {
      const ws = await setup('tjguard-branch');
      const tableId = await createTable(ws, 'branch_tbl');
      const feature = await saveEntity(WorkspaceBranch, {
        organizationId: ws.orgId,
        name: `feature-${randomUUID().slice(0, 8)}`,
        isDefault: false,
      } as WorkspaceBranch);
      await seedConsumer(ws, { name: 'Feature app', branchId: feature.id, queries: [listRows(tableId)] });

      const onDefaultBranch = await dependents(ws, tableId);
      const res = await dropTable(ws, 'branch_tbl');

      expect(onDefaultBranch.body.summary.total).toBe(0);
      expect(res.statusCode).toBe(400);
      expect(res.body.message).toBe(refusal('Feature app'));
    });

    it('should refuse the drop when only an older, superseded version uses the table', async () => {
      const ws = await setup('tjguard-superseded');
      const tableId = await createTable(ws, 'superseded_tbl');
      const { app } = await seedConsumer(ws, { name: 'Old version app', queries: [listRows(tableId)] });
      const newer = await createApplicationVersion(nestApp, app as App & { organizationId: string }, { name: 'v2' });
      await updateEntity(App, app.id, { currentVersionId: newer.id });

      const res = await dropTable(ws, 'superseded_tbl');

      expect(res.statusCode).toBe(400);
      expect(res.body.message).toBe(refusal('Old version app'));
    });

    it('should ignore a query of another workspace that names the same table', async () => {
      const ws = await setup('tjguard-tenant');
      const tableId = await createTable(ws, 'tenant_tbl');
      const other = await setup('tjguard-tenant-other');
      await createTable(other, 'tenant_tbl');
      await seedConsumer(other, { name: 'Foreign id app', queries: [listRows(tableId)] });
      await seedConsumer(other, { name: 'Foreign name app', queries: [rawSql('SELECT * FROM tenant_tbl')] });

      const res = await dropTable(ws, 'tenant_tbl');

      expect(res.statusCode).toBe(200);
    });

    it('should name a module and a workflow alongside an app', async () => {
      const ws = await setup('tjguard-types');
      const tableId = await createTable(ws, 'types_tbl');
      await seedConsumer(ws, { name: 'A app', queries: [listRows(tableId)] });
      await seedConsumer(ws, { name: 'B module', type: 'module', queries: [listRows(tableId)] });
      await seedConsumer(ws, { name: 'C workflow', type: 'workflow', queries: [listRows(tableId)] });

      const res = await dropTable(ws, 'types_tbl');

      expect(res.body.message).toBe(refusal('A app', 'B module', 'C workflow'));
    });

    it('should follow a renamed table by id for a visual query, and miss a raw SQL name that is now stale', async () => {
      const ws = await setup('tjguard-rename');
      const visualId = await createTable(ws, 'rename_visual');
      await createTable(ws, 'rename_sql');
      await seedConsumer(ws, { name: 'Visual app', queries: [listRows(visualId)] });
      await seedConsumer(ws, { name: 'Raw app', queries: [rawSql('SELECT * FROM rename_sql')] });
      for (const [from, to] of [
        ['rename_visual', 'renamed_visual'],
        ['rename_sql', 'renamed_sql'],
      ]) {
        await request(nestApp.getHttpServer())
          .patch(`/api/tooljet-db/organizations/${ws.orgId}/table/${from}`)
          .set(HEADERS(ws.admin.cookie, ws.orgId))
          .send({ table_name: from, new_table_name: to, columns: [{ old_column: renameKey, new_column: renameKey }] })
          .expect(200);
      }

      const visual = await dropTable(ws, 'renamed_visual');
      const raw = await dropTable(ws, 'renamed_sql');

      expect(visual.statusCode).toBe(400);
      expect(visual.body.message).toBe(refusal('Visual app'));
      expect(raw.statusCode).toBe(200);
    });
  });

  describe('DELETE /api/tooljet-db/organizations/:organizationId/table/:tableName | Message', () => {
    it('should name five dependents and count the rest from the true total', async () => {
      const ws = await setup('tjguard-seven');
      const tableId = await createTable(ws, 'seven_tbl');
      for (let i = 1; i <= 7; i++) await seedConsumer(ws, { name: `App ${i}`, queries: [listRows(tableId)] });

      const res = await dropTable(ws, 'seven_tbl');

      expect(res.statusCode).toBe(400);
      expect(res.body.message).toBe(refusal('App 1', 'App 2', 'App 3', 'App 4', 'App 5', 'and 2 more'));
    });

    it('should list exact dependents before raw SQL ones, even when they sort after the first fifty names', async () => {
      const ws = await setup('tjguard-fifty');
      const tableId = await createTable(ws, 'fifty_tbl');
      for (let i = 0; i < 51; i++) {
        await seedConsumer(ws, {
          name: `a${String(i).padStart(2, '0')} sql app`,
          queries: [rawSql('SELECT * FROM fifty_tbl')],
        });
      }
      await seedConsumer(ws, { name: 'zz visual app', queries: [listRows(tableId)] });

      const res = await dropTable(ws, 'fifty_tbl');

      expect(res.statusCode).toBe(400);
      expect(res.body.message).toBe(
        refusal(
          'zz visual app',
          'a00 sql app (may use)',
          'a01 sql app (may use)',
          'a02 sql app (may use)',
          'a03 sql app (may use)',
          'and 47 more'
        )
      );
    });

    it('should list exact dependents, tables included, before may use ones', async () => {
      const ws = await setup('tjguard-order');
      const tableId = await createTable(ws, 'order_tbl');
      await createTable(ws, 'order_child', [idColumn, plainColumn('parent_id')]);
      await addForeignKey(ws, 'order_child', 'order_tbl');
      await seedConsumer(ws, { name: 'A raw app', queries: [rawSql('SELECT * FROM order_tbl')] });
      await seedConsumer(ws, { name: 'B visual app', queries: [listRows(tableId)] });

      const res = await dropTable(ws, 'order_tbl');

      expect(res.body.message).toBe(refusal('B visual app', 'order_child (foreign key)', 'A raw app (may use)'));
    });
  });

  describe('DELETE /api/tooljet-db/organizations/:organizationId/table/:tableName | Other outcomes', () => {
    it('should answer 404 for a table that does not exist, as before', async () => {
      const ws = await setup('tjguard-404');

      const res = await dropTable(ws, 'no_such_tbl');

      expect(res.statusCode).toBe(404);
    });

    it('should answer 403 to a user without the drop ability, before any lookup', async () => {
      const ws = await setup('tjguard-403');
      const tableId = await createTable(ws, 'forbidden_tbl');
      await seedConsumer(ws, { name: 'Some app', queries: [listRows(tableId)] });
      const endUser = await createEndUser(nestApp, uniqueEmail('tjguard-end'), { workspace: ws.admin.workspace });

      const res = await dropTable(ws, 'forbidden_tbl', endUser.cookie);

      expect(res.statusCode).toBe(403);
    });

    it('should refuse exactly the tables the dependents lookup lists something for', async () => {
      const ws = await setup('tjguard-parity');
      const feature = await saveEntity(WorkspaceBranch, {
        organizationId: ws.orgId,
        name: `feature-${randomUUID().slice(0, 8)}`,
        isDefault: false,
      } as WorkspaceBranch);
      const tables = {
        parity_visual: await createTable(ws, 'parity_visual'),
        parity_raw: await createTable(ws, 'parity_raw'),
        parity_fk_parent: await createTable(ws, 'parity_fk_parent'),
        parity_unused: await createTable(ws, 'parity_unused'),
        parity_stub: await createTable(ws, 'parity_stub'),
        parity_feature: await createTable(ws, 'parity_feature'),
        parity_self: await createTable(ws, 'parity_self', [idColumn, plainColumn('parent_id')]),
      };
      await createTable(ws, 'parity_fk_child', [idColumn, plainColumn('parent_id')]);
      await addForeignKey(ws, 'parity_fk_child', 'parity_fk_parent');
      await addForeignKey(ws, 'parity_self', 'parity_self');
      await seedConsumer(ws, { name: 'Visual', queries: [listRows(tables.parity_visual)] });
      await seedConsumer(ws, { name: 'Raw', queries: [rawSql('SELECT * FROM parity_raw')] });
      await seedConsumer(ws, { name: 'Stub', stub: true, queries: [listRows(tables.parity_stub)] });
      await seedConsumer(ws, { name: 'Feature', branchId: feature.id, queries: [listRows(tables.parity_feature)] });

      const outcomes: Record<string, { listed: number; status: number }> = {};
      for (const [name, id] of Object.entries(tables)) {
        const listed = (await dependents(ws, id, { scope: 'all' })).body.summary.total as number;
        outcomes[name] = { listed, status: (await dropTable(ws, name)).statusCode };
      }

      expect(outcomes).toEqual({
        parity_visual: { listed: 1, status: 400 },
        parity_raw: { listed: 1, status: 400 },
        parity_fk_parent: { listed: 1, status: 400 },
        parity_unused: { listed: 0, status: 200 },
        parity_stub: { listed: 0, status: 200 },
        parity_feature: { listed: 1, status: 400 },
        parity_self: { listed: 0, status: 200 },
      });
    });
  });
});
