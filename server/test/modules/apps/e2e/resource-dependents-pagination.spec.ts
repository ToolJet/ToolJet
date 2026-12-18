import { INestApplication } from '@nestjs/common';
import { randomUUID } from 'crypto';
import { QueryDeepPartialEntity } from 'typeorm/query-builder/QueryPartialEntity';
import { App } from '@entities/app.entity';
import { AppVersion, AppVersionStatus } from '@entities/app_version.entity';
import { Component } from '@entities/component.entity';
import { DataQuery } from '@entities/data_query.entity';
import { DataSource } from '@entities/data_source.entity';
import { InternalTable } from '@entities/internal_table.entity';
import { InternalTableRelation } from '@entities/internal_table_relation.entity';
import { Page } from '@entities/page.entity';
import { APP_TYPES } from '@modules/apps/constants';
import {
  findModuleDependents,
  findModuleUses,
  findModuleVersionsForPins,
} from '@modules/modules/dependents.repository';
import { resolvePins, versionRefs } from '@modules/modules/dependents.pin';
import {
  findWorkflowDependents,
  findWorkflowUses,
  findWorkflowVersionsForPins,
} from '@modules/workflows/dependents.repository';
import { isFloatingPin, resolveWorkflowPins } from '@modules/workflows/dependents.pin';
import { groupDependentsByApp } from '@modules/apps/dashboard/dependent-grouping';
import { countTableUses, findTableDependents } from '@modules/tooljet-db/dependents';
import {
  closeTestApp,
  createAdmin,
  getDefaultDataSource,
  getTooljetDbDataSource,
  initTestApp,
  resolveOrSeedDefaultBranch,
  saveEntity,
  seedDashboardApp,
  uniqueEmail,
  updateEntity,
} from 'test-helper';

/** @group platform */
describe('Resource dependents pagination', () => {
  let app: INestApplication;

  beforeAll(async () => {
    ({ app } = await initTestApp());
  });

  afterAll(async () => {
    await closeTestApp(app);
  }, 60_000);

  it('should page distinct consumers, merge pin aliases and foreign keys, and retain totals outside the page', async () => {
    const manager = getDefaultDataSource().manager;
    const tooljetDbManager = getTooljetDbDataSource().manager;
    const { user, workspace } = await createAdmin(app, uniqueEmail('resource-pagination'));
    const organizationId = workspace.id;
    const branchId = (await resolveOrSeedDefaultBranch(organizationId)).id;
    const module = await seedDashboardApp(app, { user, name: 'Shared module', type: 'module', released: true });
    const workflow = await seedDashboardApp(app, { user, name: 'Shared workflow', type: 'workflow', released: true });
    const moduleRef = randomUUID();
    const workflowRef = randomUUID();
    const versionRef = randomUUID();
    await updateEntity(App, module.app.id, { co_relation_id: moduleRef });
    await updateEntity(App, workflow.app.id, { co_relation_id: workflowRef });
    await updateEntity(AppVersion, module.version.id, {
      name: 'v1',
      moduleReferenceId: versionRef,
      status: AppVersionStatus.PUBLISHED,
    });
    await updateEntity(AppVersion, workflow.version.id, { name: 'v1', status: AppVersionStatus.PUBLISHED });
    const workflowSource = await saveEntity(DataSource, {
      name: 'workflows',
      kind: 'workflows',
      type: 'static',
      scope: 'global',
      organizationId,
    });
    const tableSource = await saveEntity(DataSource, {
      name: 'tooljetdb',
      kind: 'tooljetdb',
      type: 'static',
      scope: 'global',
      organizationId,
    });
    const table = await saveEntity(InternalTable, {
      tableName: 'orders',
      organizationId,
      co_relation_id: randomUUID(),
    });
    const child = await saveEntity(InternalTable, {
      tableName: 'Consumer_0250',
      organizationId,
      co_relation_id: randomUUID(),
    });
    const parentRelation = randomUUID();
    const childRelation = randomUUID();
    const currentEnvironmentId = module.version.currentEnvironmentId;
    await manager.insert(InternalTableRelation, [
      { id: parentRelation, internalTableId: table.id, environmentId: currentEnvironmentId, branchId },
      { id: childRelation, internalTableId: child.id, environmentId: currentEnvironmentId, branchId },
    ]);
    const schema = `"workspace_${organizationId}"`;
    await tooljetDbManager.query(`CREATE SCHEMA IF NOT EXISTS ${schema}`);
    await tooljetDbManager.query(`CREATE TABLE ${schema}."${parentRelation}" (id integer PRIMARY KEY)`);
    await tooljetDbManager.query(
      `CREATE TABLE ${schema}."${childRelation}" (parent_id integer REFERENCES ${schema}."${parentRelation}"(id))`
    );

    const consumers = Array.from({ length: 1000 }, (_, i) => ({
      id: randomUUID(),
      versionId: randomUUID(),
      pageId: randomUUID(),
      slug: randomUUID(),
      name: ['alpha', 'Alpha', 'Álpha', 'A\u0301lpha'][i] ?? `Consumer_${String(Math.floor(i / 2)).padStart(4, '0')}`,
      type: i % 2 === 0 ? APP_TYPES.FRONT_END : APP_TYPES.MODULE,
    }));
    await manager.insert(
      App,
      consumers.map(({ id, name, type }) => ({ id, name, type, organizationId, userId: user.id }))
    );
    await manager.insert(
      AppVersion,
      consumers.map(({ id, versionId, slug, name }) => ({
        id: versionId,
        appId: id,
        name: 'v1',
        appName: name,
        slug,
        branchId,
        currentEnvironmentId,
      }))
    );
    await manager.insert(
      Page,
      consumers.map(({ versionId, pageId }) => ({
        id: pageId,
        appVersionId: versionId,
        name: 'Home',
        handle: 'home',
        index: 1,
        autoComputeLayout: true,
      }))
    );
    await manager.insert(
      Component,
      consumers.flatMap(({ pageId }, i) =>
        ['v1', i < 500 ? versionRef : module.version.id, 'old'].map((pin, index) => ({
          name: `viewer${index}`,
          type: 'ModuleViewer',
          pageId,
          properties: { moduleAppId: { value: moduleRef }, moduleVersionId: { value: pin } },
          styles: {},
          validation: {},
        }))
      ) as unknown as QueryDeepPartialEntity<Component>[]
    );
    await manager.insert(
      DataQuery,
      consumers.flatMap(({ versionId }, i) => [
        {
          name: 'named',
          dataSourceId: workflowSource.id,
          appVersionId: versionId,
          options: { workflowId: workflowRef, workflowVersionId: 'v1' },
        },
        {
          name: 'floating',
          dataSourceId: workflowSource.id,
          appVersionId: versionId,
          options: { workflowId: workflow.app.id, workflowVersionId: '' },
        },
        {
          name: 'table_query',
          dataSourceId: tableSource.id,
          appVersionId: versionId,
          options:
            i % 2
              ? { operation: 'sql_execution', sql_execution: { sqlQuery: 'SELECT * FROM orders' } }
              : { operation: 'list_rows', table_id: table.id },
        },
      ]) as unknown as QueryDeepPartialEntity<DataQuery>[]
    );
    const scope = { organizationId, branchId, defaultBranchId: branchId, allBranches: true, checkReleased: true };
    const pagination = { page: 19, page_size: 50 };
    const types = [APP_TYPES.FRONT_END, APP_TYPES.MODULE];
    const moduleParams = {
      ...scope,
      moduleId: module.app.id,
      coRelationId: moduleRef,
      currentVersionId: module.version.id,
      types,
    };
    const moduleRows = await findModuleUses(manager, moduleParams);
    const modulePins = [...new Set(moduleRows.map((row) => row.pin))];
    const versions = await findModuleVersionsForPins(manager, module.app.id, versionRefs(modulePins));
    const resolvedModule = resolvePins(modulePins, versions, module.version.id, branchId, branchId);
    const moduleExpected = groupDependentsByApp(
      moduleRows.map((row) => ({ row, ...resolvedModule.get(row.pin) })),
      branchId,
      (use) => use.name === 'v1'
    );
    const modulePage = await findModuleDependents(manager, { ...moduleParams, ...pagination, version: 'v1' });
    expect(modulePage.items).toHaveLength(50);
    expect(modulePage.items.map(({ id, pin }) => ({ id, pin }))).toEqual(
      moduleExpected.slice(900, 950).map(({ shown }) => ({ id: shown.row.id, pin: shown.row.pin }))
    );
    expect(modulePage.total).toBe(1000);
    expect(modulePage.options).toEqual(
      expect.arrayContaining([
        expect.objectContaining({ version_name: 'v1', count: 1000, reference_id: versionRef, released: true }),
        expect.objectContaining({ version_name: 'old', count: 1000, reference_id: null }),
      ])
    );
    expect(await findModuleDependents(manager, { ...moduleParams, ...pagination, page: 21, version: 'v1' })).toEqual({
      ...modulePage,
      items: [],
    });

    const workflowParams = {
      ...scope,
      workflowId: workflow.app.id,
      coRelationId: workflowRef,
      currentVersionId: workflow.version.id,
      types,
    };
    const workflowRows = await findWorkflowUses(manager, workflowParams);
    const workflowPins = [...new Set(workflowRows.map((row) => row.pin))];
    const workflowVersions = await findWorkflowVersionsForPins(
      manager,
      workflow.app.id,
      branchId,
      workflowPins.filter((pin) => !isFloatingPin(pin))
    );
    const resolvedWorkflow = resolveWorkflowPins(workflowPins, workflowVersions, 'v1');
    const workflowExpected = groupDependentsByApp(
      workflowRows.map((row) => ({ row, ...resolvedWorkflow.get(row.pin) })),
      branchId,
      (use) => use.name === 'v1'
    );
    const workflowPage = await findWorkflowDependents(manager, { ...workflowParams, ...pagination, version: 'v1' });
    expect(workflowPage.items).toHaveLength(50);
    expect(workflowPage.items.map(({ id, pin }) => ({ id, pin }))).toEqual(
      workflowExpected.slice(900, 950).map(({ shown }) => ({ id: shown.row.id, pin: shown.row.pin }))
    );
    expect(workflowPage.total).toBe(1000);
    expect(workflowPage.options).toEqual([
      expect.objectContaining({ version_name: 'v1', count: 1000, released: true }),
    ]);
    expect(
      await findWorkflowDependents(manager, { ...workflowParams, ...pagination, page: 21, version: 'v1' })
    ).toEqual({ ...workflowPage, items: [] });

    const fullTable = await findTableDependents(manager, tooljetDbManager, { table, scope });
    const tablePage = await findTableDependents(manager, tooljetDbManager, { table, scope, pagination });
    expect(tablePage).toEqual({
      items: fullTable.items.slice(900, 950),
      summary: { total: 1001, exact: 501, mayUse: 500, unhydrated: 0 },
    });
    expect((await countTableUses(manager, tooljetDbManager, scope)).get(table.id)).toBe(tablePage.summary.total);
    const finalPage = await findTableDependents(manager, tooljetDbManager, {
      table,
      scope,
      pagination: { ...pagination, page: 21 },
    });
    expect(finalPage).toEqual({ summary: tablePage.summary, items: fullTable.items.slice(1000) });
    const empty = await findTableDependents(manager, tooljetDbManager, {
      table,
      scope,
      pagination: { ...pagination, page: 22 },
    });
    expect(empty).toEqual({ summary: tablePage.summary, items: [] });
    const mixed = await findTableDependents(manager, tooljetDbManager, {
      table,
      scope,
      search: 'Consumer_0250',
      pagination: { page: 1, page_size: 1 },
    });
    expect(mixed.summary.total).toBe(3);
    const mixedFull = await findTableDependents(manager, tooljetDbManager, { table, scope, search: 'Consumer_0250' });
    expect(mixed.items).toEqual(mixedFull.items.slice(0, 1));
    for (const page of [2, 3]) {
      const next = await findTableDependents(manager, tooljetDbManager, {
        table,
        scope,
        search: 'Consumer_0250',
        pagination: { page, page_size: 1 },
      });
      expect(next.items).toEqual(mixedFull.items.slice(page - 1, page));
    }
    const first = await findTableDependents(manager, tooljetDbManager, {
      table,
      scope,
      pagination: { page: 1, page_size: 50 },
    });
    expect(first.items).toEqual(fullTable.items.slice(0, 50));
    const foreignKey = await findTableDependents(manager, tooljetDbManager, {
      table,
      scope,
      types: ['table'],
      pagination,
    });
    expect(foreignKey.summary.total).toBe(1);
    const firstForeignKey = await findTableDependents(manager, tooljetDbManager, {
      table,
      scope,
      types: ['table'],
      pagination: { ...pagination, page: 1 },
    });
    expect(firstForeignKey.items).toMatchObject([{ id: child.id, detail: 'Foreign key: parent_id -> orders.id' }]);
  });
});
