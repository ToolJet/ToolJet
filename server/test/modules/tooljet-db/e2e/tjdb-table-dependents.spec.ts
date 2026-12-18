import { INestApplication } from '@nestjs/common';
import * as request from 'supertest';
import { randomUUID } from 'crypto';
import { App } from '@entities/app.entity';
import { FolderApp } from '@entities/folder_app.entity';
import { AppVersion } from '@entities/app_version.entity';
import { DataQuery } from '@entities/data_query.entity';
import { DataSource as DataSourceEntity } from '@entities/data_source.entity';
import { Organization } from '@entities/organization.entity';
import { User } from '@entities/user.entity';
import { ResourceType } from '@modules/group-permissions/constants';
import { WorkspaceBranch } from '@entities/workspace_branch.entity';
import * as dependentsModule from '@modules/tooljet-db/dependents';
import {
  closeTestApp,
  createAdmin,
  createFolder,
  createApplicationVersion,
  createGroupPermission,
  createUser,
  ensureAppEnvironments,
  getDefaultDataSource,
  getTooljetDbDataSource,
  grantAppPermission,
  grantFolderPermission,
  initTestApp,
  login,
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

type TableOptions = (ids: { target: string; other: string }) => Record<string, unknown>;

/** @group database */
describe('TooljetDbController table dependents', () => {
  let nestApp: INestApplication;

  beforeAll(async () => {
    ({ app: nestApp } = await initTestApp());
  });

  afterAll(async () => {
    await closeTestApp(nestApp);
  }, 60_000);

  const sql = (text: string, params: unknown[]) => getDefaultDataSource().query(text, params);

  const dependents = (cookie: string[], orgId: string, tableId: string, query: Record<string, unknown> = {}) =>
    request(nestApp.getHttpServer())
      .get(`/api/tooljet-db/organizations/${orgId}/table/${tableId}/dependents`)
      .query(query)
      .set(HEADERS(cookie, orgId));

  const listTables = (cookie: string[], orgId: string, query: Record<string, unknown> = {}) =>
    request(nestApp.getHttpServer())
      .get(`/api/tooljet-db/organizations/${orgId}/tables`)
      .query(query)
      .set(HEADERS(cookie, orgId));

  /** A workspace with an admin, the default branch, its environments, the TJDB tenant schema and a tooljetdb data source. */
  async function setup(prefix: string) {
    expect(getTooljetDbDataSource()).toBeTruthy();
    const admin = await createAdmin(nestApp, uniqueEmail(prefix));
    const orgId = admin.workspace.id;
    const defaultBranch = await resolveOrSeedDefaultBranch(orgId);
    await ensureAppEnvironments(nestApp, orgId);
    await getTooljetDbDataSource().query(`CREATE SCHEMA IF NOT EXISTS "workspace_${orgId}"`);
    const [role] = await getTooljetDbDataSource().query(`SELECT 1 FROM pg_roles WHERE rolname = $1`, [`user_${orgId}`]);
    if (!role) await getTooljetDbDataSource().query(`CREATE ROLE "user_${orgId}"`);
    const tooljetDbSource = await saveEntity(DataSourceEntity, {
      name: 'tooljetdb',
      kind: 'tooljetdb',
      type: 'static',
      scope: 'global',
      organizationId: orgId,
    } as Partial<DataSourceEntity>);
    return { admin, orgId, defaultBranch, sourceId: tooljetDbSource.id };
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

  /** An app, module or workflow with one saved version holding one query per entry of `queries`. */
  async function seedConsumer(
    ws: Workspace,
    opts: {
      name: string;
      type?: string;
      branchId?: string;
      stub?: boolean;
      released?: boolean;
      owner?: User;
      queries?: Record<string, unknown>[];
    }
  ) {
    const { app, version } = await seedDashboardApp(nestApp, {
      user: opts.owner ?? ws.admin.user,
      name: opts.name,
      type: opts.type,
      branchId: opts.branchId,
      released: opts.released,
    });
    await updateEntity(AppVersion, version.id, { appName: opts.name } as Partial<AppVersion>);
    const queryIds: string[] = [];
    for (const options of opts.queries ?? []) {
      const query = await saveEntity(DataQuery, {
        name: `q-${randomUUID().slice(0, 8)}`,
        options,
        dataSourceId: ws.sourceId,
        appVersionId: version.id,
      } as Partial<DataQuery>);
      queryIds.push(query.id);
    }
    if (opts.stub) await updateEntity(AppVersion, version.id, { isStub: true });
    return { app, version, queryIds };
  }

  async function featureBranch(orgId: string) {
    return saveEntity(WorkspaceBranch, {
      organizationId: orgId,
      name: `feature-${randomUUID().slice(0, 8)}`,
      isDefault: false,
    } as WorkspaceBranch);
  }

  const listRows = (tableId: string) => ({ operation: 'list_rows', table_id: tableId });
  const rawSql = (sqlQuery: string) => ({ operation: 'sql_execution', sql_execution: { sqlQuery } });

  describe('GET /api/tooljet-db/organizations/:organizationId/table/:tableId/dependents | Shape', () => {
    it('should answer the envelope with the consuming app, its owner and the exact and may use counts', async () => {
      const ws = await setup('tjdep-shape');
      const tableId = await createTable(ws, 'shape_tbl');
      const { app } = await seedConsumer(ws, {
        name: 'Orders app',
        released: true,
        queries: [listRows(tableId)],
      });

      const res = await dependents(ws.admin.cookie, ws.orgId, tableId);

      expect(res.statusCode).toBe(200);
      expect(res.body).toEqual({
        resource: { id: tableId, name: 'shape_tbl' },
        summary: { total: 1, exact: 1, may_use: 0, unhydrated: 0 },
        items: [
          {
            id: app.id,
            slug: expect.any(String),
            name: 'Orders app',
            type: 'app',
            branch_id: ws.defaultBranch.id,
            owner: { id: ws.admin.user.id, name: expect.any(String) },
            has_access: true,
            in_released_version: true,
            may_use: false,
            detail: null,
          },
        ],
        page: 1,
        page_size: 50,
      });
    });

    it('should list an app once when it uses the table in a list rows query and in a join', async () => {
      const ws = await setup('tjdep-once');
      const tableId = await createTable(ws, 'once_tbl');
      const otherId = await createTable(ws, 'once_other_tbl');
      await seedConsumer(ws, {
        name: 'Busy app',
        queries: [
          listRows(tableId),
          { operation: 'join_tables', join_table: { from: { name: otherId }, joins: [{ table: tableId }] } },
        ],
      });

      const res = await dependents(ws.admin.cookie, ws.orgId, tableId);

      expect(res.body).toMatchObject({ summary: { total: 1, exact: 1, may_use: 0 }, items: [{ name: 'Busy app' }] });
    });

    it('should list a module and a workflow with their own type', async () => {
      const ws = await setup('tjdep-types');
      const tableId = await createTable(ws, 'types_tbl');
      await seedConsumer(ws, { name: 'A module', type: 'module', queries: [listRows(tableId)] });
      await seedConsumer(ws, { name: 'B workflow', type: 'workflow', queries: [listRows(tableId)] });

      const res = await dependents(ws.admin.cookie, ws.orgId, tableId);

      expect(res.body.items).toMatchObject([
        { name: 'A module', type: 'module' },
        { name: 'B workflow', type: 'workflow' },
      ]);
    });

    it('should count a reference held by a draft or an older version', async () => {
      const ws = await setup('tjdep-versions');
      const tableId = await createTable(ws, 'versions_tbl');
      const { app } = await seedConsumer(ws, { name: 'Old version app', queries: [listRows(tableId)] });
      const newer = await createApplicationVersion(nestApp, app as App & { organizationId: string }, { name: 'v2' });
      await updateEntity(App, app.id, { currentVersionId: newer.id });

      const res = await dependents(ws.admin.cookie, ws.orgId, tableId);

      expect(res.body).toMatchObject({ summary: { total: 1 }, items: [{ name: 'Old version app' }] });
    });
  });

  describe('GET /api/tooljet-db/organizations/:organizationId/table/:tableId/dependents | Visual references', () => {
    const SHAPES: Record<string, TableOptions> = {
      'a list rows query': ({ target }) => listRows(target),
      'the primary table of a join': ({ target, other }) => ({
        operation: 'join_tables',
        join_table: { from: { name: target }, joins: [{ table: other }] },
      }),
      'the joined table of a join': ({ target, other }) => ({
        operation: 'join_tables',
        join_table: { from: { name: other }, joins: [{ table: target }] },
      }),
      'the left field of a join condition': ({ target, other }) => ({
        operation: 'join_tables',
        join_table: {
          from: { name: other },
          joins: [{ table: other, conditions: { conditionsList: [{ leftField: { table: target }, rightField: {} }] } }],
        },
      }),
      'the right field of a join condition': ({ target, other }) => ({
        operation: 'join_tables',
        join_table: {
          from: { name: other },
          joins: [{ table: other, conditions: { conditionsList: [{ leftField: {}, rightField: { table: target } }] } }],
        },
      }),
      'a condition of the join as a whole': ({ target, other }) => ({
        operation: 'join_tables',
        join_table: {
          from: { name: other },
          joins: [],
          conditions: { conditionsList: [{ leftField: { table: target }, rightField: {} }] },
        },
      }),
      'an aggregate keyed by id': ({ target, other }) => ({
        operation: 'join_tables',
        join_table: {
          from: { name: other },
          joins: [],
          aggregates: { a1: { aggFx: 'sum', column: 'x', table_id: target } },
        },
      }),
      'an aggregate in a list': ({ target, other }) => ({
        operation: 'join_tables',
        join_table: { from: { name: other }, joins: [], aggregates: [{ aggFx: 'sum', column: 'x', table_id: target }] },
      }),
    };

    it.each(Object.keys(SHAPES))('should list an app that uses the table as %s, exactly', async (shape) => {
      const ws = await setup('tjdep-visual');
      const target = await createTable(ws, 'visual_tbl');
      const other = await createTable(ws, 'visual_other_tbl');
      await seedConsumer(ws, { name: 'Referencing app', queries: [SHAPES[shape]({ target, other })] });
      await seedConsumer(ws, { name: 'Bystander app', queries: [SHAPES[shape]({ target: other, other: other })] });

      const res = await dependents(ws.admin.cookie, ws.orgId, target);

      expect(res.body).toMatchObject({
        summary: { total: 1, exact: 1, may_use: 0 },
        items: [{ name: 'Referencing app', may_use: false }],
      });
    });

    it('should not read join options left on a query whose operation is no longer a join', async () => {
      const ws = await setup('tjdep-stale');
      const target = await createTable(ws, 'stale_tbl');
      const other = await createTable(ws, 'stale_other_tbl');
      await seedConsumer(ws, {
        name: 'Stale app',
        queries: [{ ...listRows(other), join_table: { from: { name: target }, joins: [] } }],
      });

      const res = await dependents(ws.admin.cookie, ws.orgId, target);

      expect(res.body).toMatchObject({ summary: { total: 0 }, items: [] });
    });
  });

  describe('GET /api/tooljet-db/organizations/:organizationId/table/:tableId/dependents | Raw SQL', () => {
    it('should list an app whose raw SQL names the table, flagged may use', async () => {
      const ws = await setup('tjdep-sql');
      const tableId = await createTable(ws, 'sql_orders');
      await seedConsumer(ws, {
        name: 'SQL app',
        queries: [rawSql('SELECT * FROM sql_orders WHERE id = {{components.input1.value}}')],
      });

      const res = await dependents(ws.admin.cookie, ws.orgId, tableId);

      expect(res.body).toMatchObject({
        summary: { total: 1, exact: 0, may_use: 1 },
        items: [{ name: 'SQL app', may_use: true }],
      });
    });

    it.each([
      ['a string literal', `SELECT 'sql_cases' AS label`],
      ['a different letter case', 'SELECT * FROM SQL_CASES'],
      ['a quoted identifier', 'SELECT * FROM "sql_cases"'],
      ['a schema-qualified name', 'SELECT * FROM public.sql_cases'],
      ['a comment', 'SELECT 1 -- from sql_cases'],
    ])('should flag a raw SQL query that mentions the name in %s as may use', async (_label, sqlQuery) => {
      const ws = await setup('tjdep-sql-text');
      const tableId = await createTable(ws, 'sql_cases');
      await seedConsumer(ws, { name: 'Mention app', queries: [rawSql(sqlQuery)] });

      const res = await dependents(ws.admin.cookie, ws.orgId, tableId);

      expect(res.body).toMatchObject({ summary: { total: 1, may_use: 1 }, items: [{ may_use: true }] });
    });

    it.each([
      ['a longer name containing it', 'SELECT * FROM sql_short_archive'],
      ['a longer name ending in it', 'SELECT * FROM old_sql_short'],
      ['a binding that mentions it', 'SELECT * FROM other WHERE a = {{components.sql_short.value}}'],
      ['a binding that holds the whole table name', 'SELECT * FROM {{queries.pick.data}}'],
    ])('should not match a raw SQL query with %s', async (_label, sqlQuery) => {
      const ws = await setup('tjdep-sql-miss');
      const tableId = await createTable(ws, 'sql_short');
      await seedConsumer(ws, { name: 'Miss app', queries: [rawSql(sqlQuery)] });

      const res = await dependents(ws.admin.cookie, ws.orgId, tableId);

      expect(res.body).toMatchObject({ summary: { total: 0 }, items: [] });
    });

    it('should not read raw SQL text left on a query that is not a raw SQL operation', async () => {
      const ws = await setup('tjdep-sql-stale');
      const tableId = await createTable(ws, 'sql_stale_tbl');
      const other = await createTable(ws, 'sql_stale_other');
      await seedConsumer(ws, {
        name: 'Stale SQL app',
        queries: [{ ...listRows(other), sql_execution: { sqlQuery: 'SELECT * FROM sql_stale_tbl' } }],
      });

      const res = await dependents(ws.admin.cookie, ws.orgId, tableId);

      expect(res.body).toMatchObject({ summary: { total: 0 } });
    });

    it('should not read visual table options left on a query switched to raw SQL', async () => {
      const ws = await setup('tjdep-visual-stale');
      const tableId = await createTable(ws, 'visual_stale_tbl');
      await createTable(ws, 'visual_stale_other');
      await seedConsumer(ws, {
        name: 'Switched to SQL app',
        queries: [{ ...listRows(tableId), ...rawSql('SELECT * FROM visual_stale_other') }],
      });

      const res = await dependents(ws.admin.cookie, ws.orgId, tableId);

      expect(res.body).toMatchObject({ summary: { total: 0 }, items: [] });
    });

    it('should report an app with both a visual and a raw SQL use as exact', async () => {
      const ws = await setup('tjdep-mixed');
      const tableId = await createTable(ws, 'mixed_tbl');
      await seedConsumer(ws, {
        name: 'Both app',
        queries: [rawSql('SELECT * FROM mixed_tbl'), listRows(tableId)],
      });
      await seedConsumer(ws, { name: 'Only SQL app', queries: [rawSql('SELECT * FROM mixed_tbl')] });

      const res = await dependents(ws.admin.cookie, ws.orgId, tableId);

      expect(res.body).toMatchObject({
        summary: { total: 2, exact: 1, may_use: 1 },
        items: [
          { name: 'Both app', may_use: false },
          { name: 'Only SQL app', may_use: true },
        ],
      });
    });
  });

  describe('GET /api/tooljet-db/organizations/:organizationId/table/:tableId/dependents | Foreign keys', () => {
    it('should list the table holding an inbound foreign key as a table with no owner and a detail line', async () => {
      const ws = await setup('tjdep-fk');
      const parentId = await createTable(ws, 'fk_parent');
      const childId = await createTable(ws, 'fk_child', [idColumn, plainColumn('parent_id')]);
      await addForeignKey(ws, 'fk_child', 'fk_parent');

      const res = await dependents(ws.admin.cookie, ws.orgId, parentId);

      expect(res.body).toMatchObject({
        summary: { total: 1, exact: 1, may_use: 0 },
        items: [
          {
            id: childId,
            slug: null,
            name: 'fk_child',
            type: 'table',
            branch_id: ws.defaultBranch.id,
            owner: null,
            has_access: true,
            in_released_version: false,
            may_use: false,
            detail: 'Foreign key: parent_id -> fk_parent.id',
          },
        ],
      });
    });

    it('should not read a foreign key held by a table outside the workspace schema', async () => {
      const ws = await setup('tjdep-fk-schema');
      const parentId = await createTable(ws, 'fkschema_parent');
      const childId = await createTable(ws, 'fkschema_child', [idColumn, plainColumn('parent_id')]);
      const [{ relation_id: parentRelation }] = await sql(
        `SELECT id AS relation_id FROM internal_table_relations WHERE internal_table_id = $1`,
        [parentId]
      );
      const [{ relation_id: childRelation }] = await sql(
        `SELECT id AS relation_id FROM internal_table_relations WHERE internal_table_id = $1`,
        [childId]
      );
      const tjdb = getTooljetDbDataSource();
      const outside = `outside_${randomUUID().slice(0, 8)}`;
      await tjdb.query(`CREATE SCHEMA "${outside}"`);
      try {
        await tjdb.query(`CREATE TABLE "${outside}"."${childRelation}" (parent_id integer)`);
        await tjdb.query(
          `ALTER TABLE "${outside}"."${childRelation}" ADD FOREIGN KEY (parent_id) REFERENCES "workspace_${ws.orgId}"."${parentRelation}" (id)`
        );

        const res = await dependents(ws.admin.cookie, ws.orgId, parentId);

        expect(res.body).toMatchObject({ summary: { total: 0 }, items: [] });
      } finally {
        await tjdb.query(`DROP SCHEMA "${outside}" CASCADE`);
      }
    });

    it('should list a table once when it holds two foreign keys into the table', async () => {
      const ws = await setup('tjdep-fk-two');
      const parentId = await createTable(ws, 'two_parent');
      await createTable(ws, 'two_child', [idColumn, plainColumn('parent_id'), plainColumn('backup_id')]);
      await addForeignKey(ws, 'two_child', 'two_parent', 'parent_id');
      await addForeignKey(ws, 'two_child', 'two_parent', 'backup_id');

      const res = await dependents(ws.admin.cookie, ws.orgId, parentId);

      expect(res.body.summary.total).toBe(1);
      expect(res.body.items[0].detail).toBe(
        'Foreign key: parent_id -> two_parent.id; Foreign key: backup_id -> two_parent.id'
      );
    });

    it('should not list a table that references itself', async () => {
      const ws = await setup('tjdep-fk-self');
      const tableId = await createTable(ws, 'self_tbl', [idColumn, plainColumn('parent_id')]);
      await addForeignKey(ws, 'self_tbl', 'self_tbl');

      const res = await dependents(ws.admin.cookie, ws.orgId, tableId);

      expect(res.body).toMatchObject({ summary: { total: 0 }, items: [] });
    });

    it('should not list a referencing table that was dropped', async () => {
      const ws = await setup('tjdep-fk-dropped');
      const parentId = await createTable(ws, 'gone_parent');
      await createTable(ws, 'gone_child', [idColumn, plainColumn('parent_id')]);
      await addForeignKey(ws, 'gone_child', 'gone_parent');
      await request(nestApp.getHttpServer())
        .delete(`/api/tooljet-db/organizations/${ws.orgId}/table/gone_child`)
        .set(HEADERS(ws.admin.cookie, ws.orgId))
        .expect(200);

      const res = await dependents(ws.admin.cookie, ws.orgId, parentId);

      expect(res.body).toMatchObject({ summary: { total: 0 }, items: [] });
    });

    it('should list apps and tables together, sorted by name', async () => {
      const ws = await setup('tjdep-fk-mixed');
      const parentId = await createTable(ws, 'both_parent');
      await createTable(ws, 'b_child', [idColumn, plainColumn('parent_id')]);
      await addForeignKey(ws, 'b_child', 'both_parent');
      await seedConsumer(ws, { name: 'a_app', queries: [listRows(parentId)] });
      await seedConsumer(ws, { name: 'c_app', queries: [listRows(parentId)] });

      const res = await dependents(ws.admin.cookie, ws.orgId, parentId);

      expect(res.body.items.map((item: { name: string; type: string }) => [item.name, item.type])).toEqual([
        ['a_app', 'app'],
        ['b_child', 'table'],
        ['c_app', 'app'],
      ]);
      expect(res.body.summary).toMatchObject({ total: 3, exact: 3, may_use: 0 });
    });
  });

  describe('GET /api/tooljet-db/organizations/:organizationId/table/:tableId/dependents | Scope and tenancy', () => {
    it('should count a stub app as unhydrated without listing it', async () => {
      const ws = await setup('tjdep-stub');
      const tableId = await createTable(ws, 'stub_tbl');
      await seedConsumer(ws, { name: 'Real app', queries: [listRows(tableId)] });
      await seedConsumer(ws, { name: 'Stub app', stub: true, queries: [listRows(tableId)] });

      const res = await dependents(ws.admin.cookie, ws.orgId, tableId);

      expect(res.body).toMatchObject({ summary: { total: 1, unhydrated: 1 }, items: [{ name: 'Real app' }] });
    });

    it('should serve the caller branch by default, another branch on request and every branch with scope=all', async () => {
      const ws = await setup('tjdep-branch');
      const tableId = await createTable(ws, 'branch_tbl');
      const feature = await featureBranch(ws.orgId);
      await seedConsumer(ws, { name: 'On default', queries: [listRows(tableId)] });
      await seedConsumer(ws, { name: 'On feature', branchId: feature.id, queries: [listRows(tableId)] });
      await seedConsumer(ws, { name: 'Stub on feature', branchId: feature.id, stub: true, queries: [] });

      const byDefault = await dependents(ws.admin.cookie, ws.orgId, tableId);
      const onFeature = await dependents(ws.admin.cookie, ws.orgId, tableId, { branch_id: feature.id });
      const everywhere = await dependents(ws.admin.cookie, ws.orgId, tableId, { scope: 'all' });

      expect(byDefault.body).toMatchObject({
        summary: { total: 1, unhydrated: 0 },
        items: [{ name: 'On default', branch_id: ws.defaultBranch.id }],
      });
      expect(onFeature.body).toMatchObject({
        summary: { total: 1, unhydrated: 1 },
        items: [{ name: 'On feature', branch_id: feature.id, in_released_version: false }],
      });
      expect(everywhere.body.summary).toMatchObject({ total: 2, unhydrated: 1 });
      expect(everywhere.body.items.map((item: { name: string }) => item.name)).toEqual(['On default', 'On feature']);
    });

    it('should report the default branch for an app on both branches under scope=all', async () => {
      const ws = await setup('tjdep-both-branches');
      const tableId = await createTable(ws, 'both_branches_tbl');
      const feature = await featureBranch(ws.orgId);
      const { app } = await seedConsumer(ws, { name: 'Both app', queries: [listRows(tableId)] });
      const onFeature = await createApplicationVersion(nestApp, app as App & { organizationId: string }, {
        name: 'feature copy',
      });
      await updateEntity(AppVersion, onFeature.id, { branchId: feature.id } as Partial<AppVersion>);
      await saveEntity(DataQuery, {
        name: 'q-feature',
        options: listRows(tableId),
        dataSourceId: ws.sourceId,
        appVersionId: onFeature.id,
      } as Partial<DataQuery>);

      const res = await dependents(ws.admin.cookie, ws.orgId, tableId, { scope: 'all' });

      expect(res.body).toMatchObject({ summary: { total: 1 }, items: [{ branch_id: ws.defaultBranch.id }] });
    });

    it('should mark in_released_version only for a use in the released version on the default branch', async () => {
      const ws = await setup('tjdep-released');
      const tableId = await createTable(ws, 'released_tbl');
      await seedConsumer(ws, { name: 'A released', released: true, queries: [listRows(tableId)] });
      await seedConsumer(ws, { name: 'B draft', queries: [listRows(tableId)] });

      const res = await dependents(ws.admin.cookie, ws.orgId, tableId);

      expect(res.body.items).toMatchObject([
        { name: 'A released', in_released_version: true },
        { name: 'B draft', in_released_version: false },
      ]);
    });

    it('should never list or count anything of another workspace', async () => {
      const ws = await setup('tjdep-tenant');
      const tableId = await createTable(ws, 'tenant_tbl');
      const other = await setup('tjdep-tenant-other');
      const otherTableId = await createTable(other, 'tenant_tbl');
      await seedConsumer(other, { name: 'Foreign id app', queries: [listRows(tableId)] });
      await seedConsumer(other, { name: 'Foreign name app', queries: [rawSql('SELECT * FROM tenant_tbl')] });
      await seedConsumer(other, { name: 'Foreign stub', stub: true, queries: [listRows(otherTableId)] });
      await seedConsumer(ws, { name: 'Own app', queries: [listRows(tableId)] });

      const res = await dependents(ws.admin.cookie, ws.orgId, tableId);
      const everywhere = await dependents(ws.admin.cookie, ws.orgId, tableId, { scope: 'all' });

      for (const body of [res.body, everywhere.body]) {
        expect(body).toMatchObject({ summary: { total: 1, unhydrated: 0 }, items: [{ name: 'Own app' }] });
      }
    });

    it('should not list an app whose query runs on a ToolJet Database source of another workspace', async () => {
      const ws = await setup('tjdep-foreign-source');
      const tableId = await createTable(ws, 'foreign_source_tbl');
      const other = await setup('tjdep-foreign-source-other');
      const { queryIds } = await seedConsumer(ws, { name: 'Misattached app', queries: [listRows(tableId)] });
      await updateEntity(DataQuery, queryIds[0], { dataSourceId: other.sourceId } as Partial<DataQuery>);
      await seedConsumer(ws, { name: 'Own app', queries: [listRows(tableId)] });

      const res = await dependents(ws.admin.cookie, ws.orgId, tableId, { scope: 'all' });

      expect(res.body.items.map((i) => i.name)).toEqual(['Own app']);
    });

    it('should use the folder grant on the branch of each dependent', async () => {
      const ws = await setup('tjdep-branch-folder');
      const { orgId: organizationId, defaultBranch } = ws;
      const tableId = await createTable(ws, 'branch_access_tbl');
      const group = await createGroupPermission(nestApp, {
        name: `tjdb-readers-${randomUUID().slice(0, 8)}`,
        organizationId,
        tjdbCRUD: true,
      });
      const email = uniqueEmail('tjdep-member');
      await createUser(nestApp, { email, groups: ['end-user', group.name], organization: ws.admin.workspace });
      const { tokenCookie } = await login(nestApp, email, 'password');
      const feature = await saveEntity(WorkspaceBranch, { organizationId, name: 'feature-access', isDefault: false });
      const { app: openable } = await seedConsumer(ws, {
        name: 'Openable',
        branchId: feature.id,
        queries: [listRows(tableId)],
      });
      const { app: locked } = await seedConsumer(ws, {
        name: 'Locked',
        branchId: feature.id,
        queries: [listRows(tableId)],
      });
      const folder = await createFolder(nestApp, { name: 'Shared', organizationId });
      await saveEntity(FolderApp, { appId: openable.id, folderId: folder.id, branchId: feature.id });
      await saveEntity(FolderApp, { appId: locked.id, folderId: folder.id, branchId: defaultBranch.id });
      await grantFolderPermission(nestApp, group.id, ResourceType.FOLDER, { folderId: folder.id, canEditApps: true });

      const res = await dependents(tokenCookie, organizationId, tableId, { scope: 'all' });
      expect(res.statusCode).toBe(200);
      expect(res.body).toMatchObject({
        summary: { total: 2 },
        items: [
          { name: 'Locked', branch_id: feature.id, has_access: false },
          { name: 'Openable', branch_id: feature.id, has_access: true },
        ],
      });
    });

    it('should return a row the caller cannot open with its name, owner and type and has_access=false', async () => {
      const ws = await setup('tjdep-noaccess');
      const tableId = await createTable(ws, 'access_tbl');
      const group = await createGroupPermission(nestApp, {
        name: `tjdb-readers-${randomUUID().slice(0, 8)}`,
        organizationId: ws.orgId,
        tjdbCRUD: true,
      });
      const email = uniqueEmail('tjdep-member');
      const { user } = await createUser(nestApp, {
        email,
        groups: ['end-user', group.name],
        organization: ws.admin.workspace as Organization,
      });
      const { tokenCookie } = await login(nestApp, email, 'password');
      const { app: granted } = await seedConsumer(ws, { name: 'A granted app', queries: [listRows(tableId)] });
      await seedConsumer(ws, { name: 'B hidden app', queries: [listRows(tableId)] });
      await grantAppPermission(nestApp, granted, group.id, { update: true, read: true });

      const res = await dependents(tokenCookie, ws.orgId, tableId);

      expect(user.id).toBeDefined();
      expect(res.statusCode).toBe(200);
      expect(res.body.items).toMatchObject([
        { name: 'A granted app', has_access: true },
        { name: 'B hidden app', type: 'app', has_access: false, owner: { id: ws.admin.user.id } },
      ]);
    });

    it('should still answer when an unrelated query holds an escaped NUL', async () => {
      const ws = await setup('tjdep-poison');
      const tableId = await createTable(ws, 'poison_tbl');
      await seedConsumer(ws, { name: 'Healthy app', queries: [listRows(tableId)] });
      const { queryIds } = await seedConsumer(ws, { name: 'Poisoned app', queries: [{ operation: 'list_rows' }] });
      await sql(`UPDATE data_queries SET options = $2::json WHERE id = $1`, [
        queryIds[0],
        '{"operation":"list_rows","note":"a\\u0000b"}',
      ]);

      const res = await dependents(ws.admin.cookie, ws.orgId, tableId);

      expect(res.statusCode).toBe(200);
      expect(res.body).toMatchObject({ summary: { total: 1 }, items: [{ name: 'Healthy app' }] });
    });

    it('should still find a reference in a query that holds an escaped NUL under another key', async () => {
      const ws = await setup('tjdep-poison-hit');
      const tableId = await createTable(ws, 'poison_hit_tbl');
      const { queryIds } = await seedConsumer(ws, { name: 'Poisoned user', queries: [{ operation: 'list_rows' }] });
      await sql(`UPDATE data_queries SET options = $2::json WHERE id = $1`, [
        queryIds[0],
        `{"operation":"list_rows","table_id":"${tableId}","note":"a\\u0000b"}`,
      ]);

      const res = await dependents(ws.admin.cookie, ws.orgId, tableId);

      expect(res.statusCode).toBe(200);
      expect(res.body).toMatchObject({ summary: { total: 1 }, items: [{ name: 'Poisoned user' }] });
    });
  });

  describe('GET /api/tooljet-db/organizations/:organizationId/table/:tableId/dependents | Filters and paging', () => {
    async function crowd() {
      const ws = await setup('tjdep-crowd');
      const tableId = await createTable(ws, 'crowd_tbl');
      await createTable(ws, 'crowd_child', [idColumn, plainColumn('parent_id')]);
      await addForeignKey(ws, 'crowd_child', 'crowd_tbl');
      await seedConsumer(ws, { name: 'Alpha app', queries: [listRows(tableId)] });
      await seedConsumer(ws, { name: 'Beta module', type: 'module', queries: [listRows(tableId)] });
      await seedConsumer(ws, { name: 'Gamma flow', type: 'workflow', queries: [rawSql('SELECT * FROM crowd_tbl')] });
      return { ws, tableId };
    }

    it('should filter by type, including table', async () => {
      const { ws, tableId } = await crowd();

      const modules = await dependents(ws.admin.cookie, ws.orgId, tableId, { type: 'module' });
      const tables = await dependents(ws.admin.cookie, ws.orgId, tableId, { type: 'table' });

      expect(modules.body).toMatchObject({ summary: { total: 1 }, items: [{ name: 'Beta module' }] });
      expect(tables.body).toMatchObject({ summary: { total: 1 }, items: [{ name: 'crowd_child' }] });
    });

    it('should filter by a name search', async () => {
      const { ws, tableId } = await crowd();

      const res = await dependents(ws.admin.cookie, ws.orgId, tableId, { search: 'ETA' });

      expect(res.body).toMatchObject({ summary: { total: 1 }, items: [{ name: 'Beta module' }] });
    });

    it('should page by name with the total of the whole filtered list', async () => {
      const { ws, tableId } = await crowd();

      const first = await dependents(ws.admin.cookie, ws.orgId, tableId, { page_size: 3, page: 1 });
      const second = await dependents(ws.admin.cookie, ws.orgId, tableId, { page_size: 3, page: 2 });
      const beyond = await dependents(ws.admin.cookie, ws.orgId, tableId, { page: 9 });

      expect(first.body.items.map((item: { name: string }) => item.name)).toEqual([
        'Alpha app',
        'Beta module',
        'crowd_child',
      ]);
      expect(second.body).toMatchObject({
        page: 2,
        page_size: 3,
        summary: { total: 4 },
        items: [{ name: 'Gamma flow' }],
      });
      expect(beyond.body).toMatchObject({ summary: { total: 4 }, items: [] });
    });

    it('should answer an unused table with 200, an empty list and a zero total', async () => {
      const ws = await setup('tjdep-empty');
      const tableId = await createTable(ws, 'empty_tbl');

      const res = await dependents(ws.admin.cookie, ws.orgId, tableId);

      expect(res.statusCode).toBe(200);
      expect(res.body).toMatchObject({
        summary: { total: 0, exact: 0, may_use: 0, unhydrated: 0 },
        items: [],
        page: 1,
        page_size: 50,
      });
    });
  });

  describe('GET /api/tooljet-db/organizations/:organizationId/table/:tableId/dependents | Errors', () => {
    it.each([
      ['a page_size above 50', { page_size: 51 }],
      ['a page below 1', { page: 0 }],
      ['a scope other than all', { scope: 'mine' }],
      ['a type that is not a dependent type', { type: 'data_source' }],
      ['a branch_id that is not a uuid', { branch_id: 'main' }],
    ])('should answer 400 for %s', async (_label, query) => {
      const ws = await setup('tjdep-400');
      const tableId = await createTable(ws, 'bad_query_tbl');

      const res = await dependents(ws.admin.cookie, ws.orgId, tableId, query);

      expect(res.statusCode).toBe(400);
    });

    it('should answer 400 for a table id that is not a uuid', async () => {
      const ws = await setup('tjdep-400-id');

      const res = await dependents(ws.admin.cookie, ws.orgId, 'not-a-uuid');

      expect(res.statusCode).toBe(400);
    });

    it('should answer 404 for an unknown table, a table of another workspace and an unknown branch', async () => {
      const ws = await setup('tjdep-404');
      const tableId = await createTable(ws, 'known_tbl');
      const other = await setup('tjdep-404-other');
      const foreignId = await createTable(other, 'foreign_tbl');

      const unknown = await dependents(ws.admin.cookie, ws.orgId, randomUUID());
      const foreign = await dependents(ws.admin.cookie, ws.orgId, foreignId);
      const branch = await dependents(ws.admin.cookie, ws.orgId, tableId, { branch_id: randomUUID() });

      expect([unknown.statusCode, foreign.statusCode, branch.statusCode]).toEqual([404, 404, 404]);
    });

    it('should answer 404 for a table that was dropped', async () => {
      const ws = await setup('tjdep-404-dropped');
      const tableId = await createTable(ws, 'dropped_tbl');
      await request(nestApp.getHttpServer())
        .delete(`/api/tooljet-db/organizations/${ws.orgId}/table/dropped_tbl`)
        .set(HEADERS(ws.admin.cookie, ws.orgId))
        .expect(200);

      const res = await dependents(ws.admin.cookie, ws.orgId, tableId);

      expect(res.statusCode).toBe(404);
    });
  });

  describe('GET /api/tooljet-db/organizations/:organizationId/tables | Used in', () => {
    async function fleet() {
      const ws = await setup('tjdep-list');
      const used = await createTable(ws, 'list_used');
      const parent = await createTable(ws, 'list_parent');
      const unused = await createTable(ws, 'list_unused');
      await createTable(ws, 'list_child', [idColumn, plainColumn('parent_id')]);
      await addForeignKey(ws, 'list_child', 'list_parent');
      await seedConsumer(ws, {
        name: 'Two uses',
        queries: [listRows(used), rawSql('SELECT * FROM list_used')],
      });
      await seedConsumer(ws, { name: 'Raw only', queries: [rawSql('SELECT * FROM list_parent')] });
      await seedConsumer(ws, { name: 'Stub', stub: true, queries: [listRows(unused)] });
      return { ws, used, parent, unused };
    }
    const countsByName = (body: { result: { table_name: string; used_in_count: number }[] }) =>
      Object.fromEntries(body.result.map((table) => [table.table_name, table.used_in_count]));

    it('should add used_in_count to each table, equal to its dependents total over every branch', async () => {
      const { ws, used, parent, unused } = await fleet();

      const res = await listTables(ws.admin.cookie, ws.orgId, { include: 'used_in' });
      const totals = await Promise.all(
        [used, parent, unused].map(
          async (id) => (await dependents(ws.admin.cookie, ws.orgId, id, { scope: 'all' })).body.summary.total as number
        )
      );

      expect(res.statusCode).toBe(200);
      expect(countsByName(res.body)).toEqual({ list_used: 1, list_parent: 2, list_unused: 0, list_child: 0 });
      expect(totals).toEqual([1, 2, 0]);
    });

    it('should keep only unused or only used tables with the used_in filter', async () => {
      const { ws } = await fleet();

      const unused = await listTables(ws.admin.cookie, ws.orgId, { used_in: 'unused' });
      const used = await listTables(ws.admin.cookie, ws.orgId, { used_in: 'used' });

      expect(unused.body.result.map((t: { table_name: string }) => t.table_name)).toEqual([
        'list_child',
        'list_unused',
      ]);
      expect(used.body.result.map((t: { table_name: string }) => t.table_name)).toEqual(['list_parent', 'list_used']);
    });

    it('should sort by usage, then name', async () => {
      const { ws } = await fleet();

      const desc = await listTables(ws.admin.cookie, ws.orgId, { sort: 'used_in_desc' });
      const asc = await listTables(ws.admin.cookie, ws.orgId, { sort: 'used_in_asc' });

      expect(desc.body.result.map((t: { table_name: string }) => t.table_name)).toEqual([
        'list_parent',
        'list_used',
        'list_child',
        'list_unused',
      ]);
      expect(asc.body.result.map((t: { table_name: string }) => t.table_name)).toEqual([
        'list_child',
        'list_unused',
        'list_used',
        'list_parent',
      ]);
    });

    it('should count every branch unless one is asked for, and keep name order with no sort', async () => {
      const { ws, used } = await fleet();
      const feature = await featureBranch(ws.orgId);
      await seedConsumer(ws, { name: 'Feature use', branchId: feature.id, queries: [listRows(used)] });

      const everywhere = await listTables(ws.admin.cookie, ws.orgId, { include: 'used_in' });
      const onFeature = await listTables(ws.admin.cookie, ws.orgId, { include: 'used_in', branch_id: feature.id });

      expect(countsByName(everywhere.body)).toMatchObject({ list_used: 2, list_parent: 2 });
      // the foreign key belongs to no branch, so it counts on any
      expect(countsByName(onFeature.body)).toMatchObject({ list_used: 1, list_parent: 1 });
      expect(everywhere.body.result.map((t: { table_name: string }) => t.table_name)).toEqual([
        'list_child',
        'list_parent',
        'list_unused',
        'list_used',
      ]);
    });

    it('should not scan usage nor add used_in_count unless the request asks for it', async () => {
      const { ws } = await fleet();
      const scan = jest.spyOn(dependentsModule, 'countTableUses');

      try {
        const plain = await listTables(ws.admin.cookie, ws.orgId);
        expect(plain.statusCode).toBe(200);
        expect(plain.body.result).toHaveLength(4);
        expect(plain.body.result.every((t: object) => !('used_in_count' in t))).toBe(true);
        expect(scan).not.toHaveBeenCalled();

        const included = await listTables(ws.admin.cookie, ws.orgId, { include: 'used_in' });
        expect(included.body.result.every((t: object) => 'used_in_count' in t)).toBe(true);
        const filtered = await listTables(ws.admin.cookie, ws.orgId, { used_in: 'used' });
        const sorted = await listTables(ws.admin.cookie, ws.orgId, { sort: 'used_in_asc' });
        expect(scan).toHaveBeenCalledTimes(3);
        expect(filtered.body.result.every((t: object) => 'used_in_count' in t)).toBe(true);
        expect(sorted.body.result.every((t: object) => 'used_in_count' in t)).toBe(true);
      } finally {
        scan.mockRestore();
      }
    });

    it('should still count when a query of the list holds an escaped NUL', async () => {
      const ws = await setup('tjdep-list-poison');
      const tableId = await createTable(ws, 'list_poison_tbl');
      await seedConsumer(ws, { name: 'Healthy app', queries: [listRows(tableId)] });
      const { queryIds } = await seedConsumer(ws, { name: 'Poisoned app', queries: [{ operation: 'list_rows' }] });
      await sql(`UPDATE data_queries SET options = $2::json WHERE id = $1`, [
        queryIds[0],
        '{"operation":"list_rows","note":"a\\u0000b"}',
      ]);

      const res = await listTables(ws.admin.cookie, ws.orgId, { include: 'used_in' });

      expect(res.statusCode).toBe(200);
      expect(countsByName(res.body)).toEqual({ list_poison_tbl: 1 });
    });

    it('should answer 400 for an unknown used_in, sort or include value and 404 for an unknown branch', async () => {
      const ws = await setup('tjdep-list-400');
      await createTable(ws, 'list_400_tbl');

      const filter = await listTables(ws.admin.cookie, ws.orgId, { used_in: 'maybe' });
      const sort = await listTables(ws.admin.cookie, ws.orgId, { sort: 'name_desc' });
      const include = await listTables(ws.admin.cookie, ws.orgId, { include: 'everything' });
      const branch = await listTables(ws.admin.cookie, ws.orgId, { include: 'used_in', branch_id: randomUUID() });

      expect([filter.statusCode, sort.statusCode, include.statusCode, branch.statusCode]).toEqual([400, 400, 400, 404]);
    });
  });
});
