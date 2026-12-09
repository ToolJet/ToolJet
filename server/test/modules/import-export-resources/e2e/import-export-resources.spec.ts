/**
 * Import/Export Resources E2E Tests
 *
 * Verifies the v2 import/export/clone endpoints:
 *   POST /api/v2/resources/export | export apps
 *   POST /api/v2/resources/import | import apps (round-trip)
 *   POST /api/v2/resources/clone  | clone an app
 *
 * @group platform
 */
import * as request from 'supertest';
import { INestApplication } from '@nestjs/common';
import { getDataSourceToken } from '@nestjs/typeorm';
import { DataSource } from 'typeorm';
import { v4 as uuidv4 } from 'uuid';
import {
  initTestApp,
  createAdmin,
  createBuilder,
  createEndUser,
  createGroupPermission,
  createUserGroupPermissions,
  grantAppPermission,
  createApplication,
  createApplicationVersion,
  ensureAppEnvironments,
  closeTestApp,
  saveEntity,
  updateEntity,
  findEntity,
  findEntities,
  findEntityOrFail,
  countEntities,
  resolveOrSeedDefaultBranch,
  getDefaultDataSource,
} from 'test-helper';
import { App } from '@entities/app.entity';
import { AppVersion } from '@entities/app_version.entity';
import { Page } from '@entities/page.entity';
import { Component } from '@entities/component.entity';
import { Layout } from '@entities/layout.entity';
import { WorkspaceBranch } from '@entities/workspace_branch.entity';
import { OrganizationGitSync } from '@entities/organization_git_sync.entity';
import { OrganizationGitHttps } from '@entities/gitsync_entities/organization_git_https.entity';
import { GroupPermissions } from '@entities/group_permissions.entity';
import { GranularPermissions } from '@entities/granular_permissions.entity';
import { GroupUsers } from '@entities/group_users.entity';
import { ResourceType } from '@modules/group-permissions/constants';
import { InternalTable } from '@entities/internal_table.entity';

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

describe('ImportExportResourcesController', () => {
  let app: INestApplication;

  beforeAll(async () => {
    ({ app } = await initTestApp());
  });

  afterAll(async () => {
    await closeTestApp(app);
  }, 60_000);

  /** Creates an app with a version, ready for export/clone operations. */
  async function seedApp(admin: Awaited<ReturnType<typeof createAdmin>>) {
    const application = await createApplication(app, {
      name: 'export-test-app',
      user: admin.user as any,
    });
    await createApplicationVersion(app, application as any);
    return application;
  }

  /** Minimal git config so getDetails() resolves the workspace as git-enabled. No live git
   * is touched — import only writes DB rows. */
  async function enableGitSync(organizationId: string) {
    const orgGitSync = await saveEntity(OrganizationGitSync, {
      organizationId,
      autoCommit: false,
      isBranchingEnabled: true,
    } as any);
    await saveEntity(OrganizationGitHttps, {
      configId: orgGitSync.id,
      httpsUrl: 'https://github.com/tooljet-test/e2e-fixture',
      githubBranch: 'main',
      githubAppId: 'test-app-id',
      githubInstallationId: 'test-installation-id',
      githubPrivateKey: 'dummy-key-not-dereferenced',
      isEnabled: true,
      isFinalized: true,
    } as any);
    await resolveOrSeedDefaultBranch(organizationId);
  }

  /** Seed a non-default (feature) WorkspaceBranch so imports can target it. */
  async function createFeatureBranch(organizationId: string, name: string): Promise<WorkspaceBranch> {
    const defaultBranch = await resolveOrSeedDefaultBranch(organizationId);
    return saveEntity(WorkspaceBranch, {
      organizationId,
      name,
      isDefault: false,
      sourceBranchId: defaultBranch.id,
    } as any);
  }

  type Admin = Awaited<ReturnType<typeof createAdmin>>;

  async function exportApp(admin: Admin, appId: string, branchId?: string) {
    const query = branchId ? `?branch_id=${branchId}` : '';
    const res = await request(app.getHttpServer())
      .post(`/api/v2/resources/export${query}`)
      .set('tj-workspace-id', admin.user.defaultOrganizationId)
      .set('Cookie', admin.cookie)
      .send({ app: [{ id: appId }], organization_id: admin.user.defaultOrganizationId })
      .expect(201);
    return res.body;
  }

  async function importPayload(admin: Admin, exportBody: any, appName: string, branchId?: string) {
    const query = branchId ? `?branch_id=${branchId}` : '';
    const res = await request(app.getHttpServer())
      .post(`/api/v2/resources/import${query}`)
      .set('tj-workspace-id', admin.user.defaultOrganizationId)
      .set('Cookie', admin.cookie)
      .send({
        organization_id: admin.user.defaultOrganizationId,
        tooljet_version: exportBody.tooljet_version,
        app: exportBody.app.map((a: any) => ({ ...a, appName })),
        ...(branchId && { branchId }),
      });
    if (res.status !== 201) {
      // Surface the reason (e.g. license / branch gate) instead of a bare status.
      throw new Error(`import failed: ${res.status} ${JSON.stringify(res.body)}`);
    }
    return res.body;
  }

  /** Create a module app (with a co_relation_id) + a front-end consumer app whose home page
   * embeds it via a ModuleViewer. Returns both so exports carry the module. */
  async function seedModuleAndConsumer(admin: Admin) {
    const moduleApp = await createApplication(app, {
      name: 'shared-module',
      user: admin.user as any,
      type: 'module',
    } as any);
    const moduleCoRelationId = uuidv4();
    await updateEntity(App, moduleApp.id, { co_relation_id: moduleCoRelationId } as any);
    await createApplicationVersion(app, moduleApp as any);

    const consumerApp = await createApplication(app, {
      name: 'module-consumer',
      user: admin.user as any,
      type: 'front-end',
    } as any);
    const consumerVersion = await createApplicationVersion(app, consumerApp as any);
    const homePage = await findEntityOrFail(Page, { appVersionId: consumerVersion.id } as any);
    await saveEntity(Component, {
      name: 'moduleviewer1',
      type: 'ModuleViewer',
      pageId: homePage.id,
      properties: { moduleAppId: { value: moduleCoRelationId }, moduleVersionId: { value: '' } },
      general: {},
      styles: {},
      generalStyles: {},
      validation: {},
    } as any);
    return { consumerApp, moduleCoRelationId };
  }

  /** All ModuleViewer moduleAppId values across the org's front-end apps. */
  async function moduleViewerRefs(organizationId: string): Promise<string[]> {
    const rows: Array<{ mid: string }> = await getDefaultDataSource().query(
      `SELECT c.properties->'moduleAppId'->>'value' AS mid
           FROM components c
           JOIN pages p ON p.id = c.page_id
           JOIN app_versions av ON av.id = p.app_version_id
           JOIN apps a ON a.id = av.app_id
          WHERE a.organization_id = $1 AND a.type = 'front-end' AND c.type = 'ModuleViewer'`,
      [organizationId]
    );
    return rows.map((r) => r.mid);
  }

  describe('import variable preflight', () => {
    async function payload() {
      const admin = await createAdmin(app, 'variable-import@tooljet.io');
      const source = await seedApp(admin);
      const body = await exportApp(admin, source.id);
      body.organization_id = admin.user.defaultOrganizationId;
      body.app[0].appName = 'Variables import';
      const definition = body.app[0].definition.appV2;
      definition.appVersions[0].globalSettings = { variables: {} };
      return { admin, body, definition };
    }

    it.each([{}, null, undefined])('should preserve supported empty maps %j (201)', async (map) => {
      const { admin, body, definition } = await payload();
      definition.appVersions[0].globalSettings.variables = map;
      definition.pages[0].variables = map;
      const result = await importPayload(admin, body, 'Empty maps');
      const version = await findEntityOrFail(AppVersion, { appId: result.imports.app[0].id });
      const page = await findEntityOrFail(Page, { appVersionId: version.id });
      expect(version.globalSettings.variables).toEqual(map);
      expect(page.variables).toEqual(map ?? null);
    });

    it.each(['app', 'page'])(
      'should reject ID-keyed %s imports with a clear error and no new app (400)',
      async (scope) => {
        const { admin, body, definition } = await payload();
        const map = { old: { id: 'old', name: 'source', value: '1', fxActive: false } };
        if (scope === 'app') definition.appVersions[0].globalSettings.variables = map;
        else definition.pages[0].variables = map;
        const before = await countEntities(App);
        const response = await request(app.getHttpServer())
          .post('/api/v2/resources/import')
          .set('tj-workspace-id', admin.user.defaultOrganizationId)
          .set('Cookie', admin.cookie)
          .send(body)
          .expect(400);
        expect(response.body).toMatchObject({
          statusCode: 400,
          message: expect.stringContaining('ID-keyed variable definitions are not supported'),
        });
        expect(await countEntities(App)).toBe(before);
      }
    );

    it.each(['__proto__', 'constructor', 'prototype', 'toString', 'valueOf'])(
      'should reject reserved name %s before request transformation (400)',
      async (name) => {
        const { admin, body, definition } = await payload();
        definition.appVersions[0].globalSettings.variables = JSON.parse(`{"${name}":{"value":"1","fxActive":false}}`);
        const before = await countEntities(App);
        const response = await request(app.getHttpServer())
          .post('/api/v2/resources/import')
          .set('tj-workspace-id', admin.user.defaultOrganizationId)
          .set('Cookie', admin.cookie)
          .send(body)
          .expect(400);
        expect(response.body).toMatchObject({ statusCode: 400, message: expect.stringContaining(name) });
        expect(await countEntities(App)).toBe(before);
      }
    );

    it.each([[], false, 0, ''])('should reject malformed page map %j without importing anything (400)', async (map) => {
      const { admin, body, definition } = await payload();
      definition.pages[0].variables = map;
      const before = await countEntities(App);
      const response = await request(app.getHttpServer())
        .post('/api/v2/resources/import')
        .set('tj-workspace-id', admin.user.defaultOrganizationId)
        .set('Cookie', admin.cookie)
        .send(body)
        .expect(400);
      expect(response.body).toMatchObject({ statusCode: 400, message: expect.stringContaining('variables') });
      expect(await countEntities(App)).toBe(before);
    });

    it('should reject an invalid later app before importing earlier apps or tables (400)', async () => {
      const { admin, body, definition } = await payload();
      const invalid = structuredClone(body.app[0]);
      invalid.definition.appV2.appVersions[0].globalSettings.variables = { broken: null };
      body.app.push(invalid);
      // If preflight is delayed, this malformed table payload is processed first instead.
      body.tooljet_database = [{ id: uuidv4(), table_name: 'must_not_be_created', schema: {} }];
      const appsBefore = await countEntities(App);
      const tablesBefore = await countEntities(InternalTable);
      const response = await request(app.getHttpServer())
        .post('/api/v2/resources/import')
        .set('tj-workspace-id', admin.user.defaultOrganizationId)
        .set('Cookie', admin.cookie)
        .send(body)
        .expect(400);
      expect(response.body).toMatchObject({ statusCode: 400, message: expect.stringContaining('broken') });
      expect(await countEntities(App)).toBe(appsBefore);
      expect(await countEntities(InternalTable)).toBe(tablesBefore);
      expect(definition.appVersions[0].globalSettings.variables).toEqual({});
    });

    it('should reject statically detectable cycles (400)', async () => {
      const { admin, body, definition } = await payload();
      definition.appVersions[0].globalSettings.variables = {
        a: { value: '{{variables .b}}', fxActive: false },
        b: { value: '{{variables.a}}', fxActive: false },
      };
      const response = await request(app.getHttpServer())
        .post('/api/v2/resources/import')
        .set('tj-workspace-id', admin.user.defaultOrganizationId)
        .set('Cookie', admin.cookie)
        .send(body)
        .expect(400);
      expect(response.body).toMatchObject({ statusCode: 400, message: expect.stringContaining('circular') });
    });

    it('should reject module page variables (400)', async () => {
      const { admin, body, definition } = await payload();
      definition.type = 'module';
      definition.pages[0].variables = { local: { value: '1', fxActive: false } };
      const response = await request(app.getHttpServer())
        .post('/api/v2/resources/import')
        .set('tj-workspace-id', admin.user.defaultOrganizationId)
        .set('Cookie', admin.cookie)
        .send(body)
        .expect(400);
      expect(response.body).toMatchObject({ statusCode: 400, message: expect.stringContaining('local') });
    });
  });

  describe('POST /api/v2/resources/export | export apps', () => {
    it('should allow an admin to export an app (201)', async () => {
      const admin = await createAdmin(app, 'admin@tooljet.io');
      const application = await seedApp(admin);

      const response = await request(app.getHttpServer())
        .post('/api/v2/resources/export')
        .set('tj-workspace-id', admin.user.defaultOrganizationId)
        .set('Cookie', admin.cookie)
        .send({
          app: [{ id: application.id }],
          organization_id: admin.user.defaultOrganizationId,
        })
        .expect(201);

      expect(response.body).toHaveProperty('app');
      expect(Array.isArray(response.body.app)).toBe(true);
      expect(response.body.app.length).toEqual(1);
      expect(response.body).toHaveProperty('tooljet_version');
    });

    it('should deny export for an end-user (403)', async () => {
      const admin = await createAdmin(app, 'admin@tooljet.io');
      const application = await seedApp(admin);
      const endUser = await createEndUser(app, 'viewer@tooljet.io', {
        workspace: admin.workspace,
      });

      await request(app.getHttpServer())
        .post('/api/v2/resources/export')
        .set('tj-workspace-id', endUser.user.defaultOrganizationId)
        .set('Cookie', endUser.cookie)
        .send({
          app: [{ id: application.id }],
          organization_id: endUser.user.defaultOrganizationId,
        })
        .expect(403);
    });
    /** A builder whose role keeps app-create but whose "all apps" grant is turned off. */
    async function createBuilderWithoutAppAccess(admin: Admin, email: string) {
      const orgId = admin.user.defaultOrganizationId;
      const builder = await createBuilder(app, email, { workspace: admin.workspace });
      const builderGroup = await findEntityOrFail(GroupPermissions, { organizationId: orgId, name: 'builder' });
      const appsGranular = await findEntityOrFail(GranularPermissions, {
        groupId: builderGroup.id,
        type: ResourceType.APP,
      } as any);
      await updateEntity(GranularPermissions, appsGranular.id, { isAll: false } as any);

      expect(builderGroup.appCreate).toBe(true);
      expect((await findEntityOrFail(GranularPermissions, { id: appsGranular.id } as any)).isAll).toBe(false);
      const memberships = await findEntities(GroupUsers, { where: { userId: builder.user.id } } as any);
      expect(memberships.map((m: GroupUsers) => m.groupId)).toEqual([builderGroup.id]);
      return builder;
    }

    function exportAs(user: Admin, body: Record<string, unknown>) {
      return request(app.getHttpServer())
        .post('/api/v2/resources/export')
        .set('tj-workspace-id', user.user.defaultOrganizationId)
        .set('Cookie', user.cookie)
        .send(body);
    }

    it("should not export another workspace's ToolJet Database table", async () => {
      const adminA = await createAdmin(app, 'admin@tooljet.io');
      const adminB = await createAdmin(app, 'admin-b@tooljet.io');
      const orgB = adminB.user.defaultOrganizationId;
      expect(orgB).not.toBe(adminA.user.defaultOrganizationId);

      const table = await saveEntity(InternalTable, {
        id: uuidv4(),
        organizationId: orgB,
        tableName: 'workspace_b_table',
      } as any);
      const tjdb = app.get<DataSource>(getDataSourceToken('tooljetDb'));
      await tjdb.query(`CREATE SCHEMA "workspace_${orgB}"`);
      await tjdb.query(`CREATE TABLE "workspace_${orgB}"."${table.id}" (id integer PRIMARY KEY)`);

      const response = await exportAs(adminA, {
        organization_id: orgB,
        tooljet_database: [{ table_id: table.id }],
      }).expect(201);
      expect(response.body.tooljet_database).toBeUndefined();
      expect(JSON.stringify(response.body)).not.toContain('workspace_b_table');
    });

    it('should deny export of an app the user cannot view, even with app-create (403)', async () => {
      const admin = await createAdmin(app, 'admin@tooljet.io');
      const application = await seedApp(admin);
      const builder = await createBuilderWithoutAppAccess(admin, 'builder@tooljet.io');

      await exportAs(builder, {
        app: [{ id: application.id }],
        organization_id: admin.user.defaultOrganizationId,
      }).expect(403);
    });

    it('should allow export once the user is granted edit on the app, not view (403 then 201)', async () => {
      const admin = await createAdmin(app, 'admin@tooljet.io');
      const orgId = admin.user.defaultOrganizationId;
      const application = await seedApp(admin);
      const builder = await createBuilderWithoutAppAccess(admin, 'builder@tooljet.io');
      const body = { app: [{ id: application.id }], organization_id: orgId };

      const viewers = await createGroupPermission(app, { name: 'export-viewers', organizationId: orgId });
      await grantAppPermission(app, application as any, viewers.id, { read: true });
      await createUserGroupPermissions(app, { ...builder.user, organizationId: orgId } as any, ['export-viewers']);
      await exportAs(builder, body).expect(403);

      const editors = await createGroupPermission(app, { name: 'export-editors', organizationId: orgId });
      await grantAppPermission(app, application as any, editors.id, { update: true });
      await createUserGroupPermissions(app, { ...builder.user, organizationId: orgId } as any, ['export-editors']);
      const response = await exportAs(builder, body).expect(201);
      expect(response.body.app).toHaveLength(1);
    });

    it('should deny export of a workflow the user cannot edit, even with all apps editable (403)', async () => {
      const admin = await createAdmin(app, 'admin@tooljet.io');
      const orgId = admin.user.defaultOrganizationId;
      const workflow = await createApplication(app, { name: 'export-wf', user: admin.user as any, type: 'workflow' });
      await createApplicationVersion(app, workflow as any);
      const builder = await createBuilder(app, 'builder@tooljet.io', { workspace: admin.workspace });
      const builderGroup = await findEntityOrFail(GroupPermissions, { organizationId: orgId, name: 'builder' } as any);
      const workflowsGranular = await findEntityOrFail(GranularPermissions, {
        groupId: builderGroup.id,
        type: ResourceType.WORKFLOWS,
      } as any);
      await updateEntity(GranularPermissions, workflowsGranular.id, { isAll: false } as any);

      await exportAs(builder, { app: [{ id: workflow.id }], organization_id: orgId }).expect(403);
    });

    it('should allow a builder with table access but without app-create to export a ToolJet Database table (201)', async () => {
      const admin = await createAdmin(app, 'admin@tooljet.io');
      const orgId = admin.user.defaultOrganizationId;
      const builder = await createBuilder(app, 'builder@tooljet.io', { workspace: admin.workspace });
      const builderGroup = await findEntityOrFail(GroupPermissions, { organizationId: orgId, name: 'builder' } as any);
      await updateEntity(GroupPermissions, builderGroup.id, { appCreate: false, tjdbCRUD: true } as any);
      await ensureAppEnvironments(app, orgId);

      const table = await saveEntity(InternalTable, {
        id: uuidv4(),
        organizationId: orgId,
        tableName: 'own_table',
      } as any);
      const tjdb = app.get<DataSource>(getDataSourceToken('tooljetDb'));
      await tjdb.query(`CREATE SCHEMA IF NOT EXISTS "workspace_${orgId}"`);
      await tjdb.query(`CREATE TABLE "workspace_${orgId}"."${table.id}" (id integer PRIMARY KEY)`);

      const response = await exportAs(builder, {
        organization_id: orgId,
        tooljet_database: [{ table_id: table.id }],
      }).expect(201);
      expect(response.body.tooljet_database).toHaveLength(1);
    });

    it('should deny a builder without ToolJet Database create access exporting a table (403)', async () => {
      const admin = await createAdmin(app, 'admin@tooljet.io');
      const orgId = admin.user.defaultOrganizationId;
      const builder = await createBuilder(app, 'builder@tooljet.io', { workspace: admin.workspace });
      const builderGroup = await findEntityOrFail(GroupPermissions, { organizationId: orgId, name: 'builder' } as any);
      await updateEntity(GroupPermissions, builderGroup.id, { tjdbCRUD: false } as any);
      await ensureAppEnvironments(app, orgId);

      const table = await saveEntity(InternalTable, {
        id: uuidv4(),
        organizationId: orgId,
        tableName: 'own_table',
      } as any);
      const tjdb = app.get<DataSource>(getDataSourceToken('tooljetDb'));
      await tjdb.query(`CREATE SCHEMA IF NOT EXISTS "workspace_${orgId}"`);
      await tjdb.query(`CREATE TABLE "workspace_${orgId}"."${table.id}" (id integer PRIMARY KEY)`);

      await exportAs(builder, { organization_id: orgId, tooljet_database: [{ table_id: table.id }] }).expect(403);
    });
  });

  // A bundle can hold several apps, modules and workflows plus ToolJet Database tables; each needs the
  // permission to create it.
  describe('POST /api/v2/resources/import | every resource in the bundle is authorized', () => {
    async function bundleAndBuilder(email: string, builderPermissions: Partial<GroupPermissions>) {
      const admin = await createAdmin(app, `${email}-admin@tooljet.io`);
      const orgId = admin.user.defaultOrganizationId;
      const body = await exportApp(admin, (await seedApp(admin)).id);
      const builder = await createBuilder(app, `${email}@tooljet.io`, { workspace: admin.workspace });
      const builderGroup = await findEntityOrFail(GroupPermissions, { organizationId: orgId, name: 'builder' } as any);
      await updateEntity(GroupPermissions, builderGroup.id, builderPermissions);
      return { orgId, body, builder };
    }

    const entryOfType = (entry: any, type: string, appName: string) => {
      const copy = JSON.parse(JSON.stringify(entry));
      copy.appName = appName;
      copy.definition.appV2.type = type;
      return copy;
    };

    function importAs(user: Admin, orgId: string, body: Record<string, unknown>) {
      return request(app.getHttpServer())
        .post('/api/v2/resources/import')
        .set('tj-workspace-id', orgId)
        .set('Cookie', user.cookie)
        .send({ organization_id: orgId, ...body });
    }

    it('should let a builder with app-create import an app (201)', async () => {
      const { orgId, body, builder } = await bundleAndBuilder('import-app', { appCreate: true });

      await importAs(builder, orgId, {
        tooljet_version: body.tooljet_version,
        app: [{ ...body.app[0], appName: 'imported app' }],
      }).expect(201);
    });

    it('should refuse a bundle with a module for a builder without module-create (403)', async () => {
      const { orgId, body, builder } = await bundleAndBuilder('import-module', {
        appCreate: true,
        moduleCreate: false,
      });

      await importAs(builder, orgId, {
        tooljet_version: body.tooljet_version,
        app: [{ ...body.app[0], appName: 'first app' }, entryOfType(body.app[0], 'module', 'bundled module')],
      }).expect(403);
      expect(await findEntities(App, { where: { organizationId: orgId, name: 'bundled module' } })).toHaveLength(0);
    });

    it('should refuse a workflow for a builder with app-create but without workflow-create (403)', async () => {
      const { orgId, body, builder } = await bundleAndBuilder('import-workflow', {
        appCreate: true,
        workflowCreate: false,
      });

      await importAs(builder, orgId, {
        tooljet_version: body.tooljet_version,
        app: [entryOfType(body.app[0], 'workflow', 'bundled workflow')],
      }).expect(403);
    });

    it('should refuse an entry of an unknown type (403)', async () => {
      const { orgId, body, builder } = await bundleAndBuilder('import-unknown', { appCreate: true });

      await importAs(builder, orgId, {
        tooljet_version: body.tooljet_version,
        app: [entryOfType(body.app[0], 'something-else', 'unknown type')],
      }).expect(403);
    });

    it('should refuse ToolJet Database tables for a builder without table access (403)', async () => {
      const { orgId, body, builder } = await bundleAndBuilder('import-tables', { appCreate: true, tjdbCRUD: false });

      await importAs(builder, orgId, {
        tooljet_version: body.tooljet_version,
        app: [{ ...body.app[0], appName: 'app with tables' }],
        tooljet_database: [{ id: uuidv4(), table_name: 'bundled_table', schema: { columns: [] } }],
      }).expect(403);
      expect(await findEntities(InternalTable, { where: { organizationId: orgId } })).toHaveLength(0);
    });
  });

  // Regression for tj-ee#5465 (cross-org import/clone via body.organization_id).
  describe('POST /api/v2/resources/import | cross-tenant organization_id', () => {
    it('should not allow an admin to import an app into a different organization via body.organization_id', async () => {
      const attacker = await createAdmin(app, 'attacker@tooljet.io');
      const victimOrgAdmin = await createAdmin(app, 'victim-org-admin@tooljet.io');
      const attackerApp = await seedApp(attacker);
      const exportBody = await exportApp(attacker, attackerApp.id);

      const appCountBefore = await countEntities(App, {
        organizationId: victimOrgAdmin.user.defaultOrganizationId,
      } as any);

      await request(app.getHttpServer())
        .post('/api/v2/resources/import')
        .set('tj-workspace-id', attacker.user.defaultOrganizationId)
        .set('Cookie', attacker.cookie)
        .send({
          organization_id: victimOrgAdmin.user.defaultOrganizationId,
          tooljet_version: exportBody.tooljet_version,
          app: exportBody.app.map((a: any) => ({ ...a, appName: 'planted-by-attacker' })),
        })
        .expect(403);

      const appCountAfter = await countEntities(App, {
        organizationId: victimOrgAdmin.user.defaultOrganizationId,
      } as any);
      expect(appCountAfter).toBe(appCountBefore);
    });
  });

  describe('POST /api/v2/resources/import | import apps (round-trip)', () => {
    it('should allow an admin to import an exported payload (round-trip)', async () => {
      const admin = await createAdmin(app, 'admin@tooljet.io');
      const application = await seedApp(admin);

      // Export first
      const exportResponse = await request(app.getHttpServer())
        .post('/api/v2/resources/export')
        .set('tj-workspace-id', admin.user.defaultOrganizationId)
        .set('Cookie', admin.cookie)
        .send({
          app: [{ id: application.id }],
          organization_id: admin.user.defaultOrganizationId,
        })
        .expect(201);

      // Import the exported payload back
      const importResponse = await request(app.getHttpServer())
        .post('/api/v2/resources/import')
        .set('tj-workspace-id', admin.user.defaultOrganizationId)
        .set('Cookie', admin.cookie)
        .send({
          organization_id: admin.user.defaultOrganizationId,
          tooljet_version: exportResponse.body.tooljet_version,
          app: exportResponse.body.app,
        })
        .expect(201);

      expect(importResponse.body).toHaveProperty('imports');
      expect(importResponse.body.success).toBe(true);
    });
  });

  describe('POST /api/v2/resources/import | layout sizing', () => {
    // A FlexContainer child's grow and minimum width live on its layout. Import copied widthPx and fillWidth but
    // dropped these two, so after a round trip the children lost how they share a row.
    it("keeps a flex child layout's grow and minWidthPx through export and import", async () => {
      const admin = await createAdmin(app, 'admin@tooljet.io');
      const application = await seedApp(admin);
      const version = await findEntityOrFail(AppVersion, { appId: application.id } as any);
      const page = await findEntityOrFail(Page, { appVersionId: version.id } as any);
      const child = await saveEntity(Component, {
        name: 'flexchild1',
        type: 'Text',
        pageId: page.id,
        properties: {},
      } as any);
      await saveEntity(Layout, {
        type: 'desktop',
        top: 0,
        left: 0,
        width: 10,
        height: 40,
        dimensionUnit: 'count',
        grow: 2,
        minWidthPx: 120,
        componentId: child.id,
      } as any);

      const exported = await request(app.getHttpServer())
        .post('/api/v2/resources/export')
        .set('tj-workspace-id', admin.user.defaultOrganizationId)
        .set('Cookie', admin.cookie)
        .send({ app: [{ id: application.id }], organization_id: admin.user.defaultOrganizationId })
        .expect(201);
      const imported = await request(app.getHttpServer())
        .post('/api/v2/resources/import')
        .set('tj-workspace-id', admin.user.defaultOrganizationId)
        .set('Cookie', admin.cookie)
        .send({
          organization_id: admin.user.defaultOrganizationId,
          tooljet_version: exported.body.tooljet_version,
          app: exported.body.app,
        })
        .expect(201);

      const importedAppId = imported.body.imports.app[0].id;
      const importedVersion = await findEntityOrFail(AppVersion, { appId: importedAppId } as any);
      const importedPage = await findEntityOrFail(Page, { appVersionId: importedVersion.id } as any);
      const importedChild = await findEntityOrFail(Component, { pageId: importedPage.id, name: 'flexchild1' } as any);
      const layout = await findEntityOrFail(Layout, { componentId: importedChild.id, type: 'desktop' } as any);
      expect(layout).toMatchObject({ grow: 2, minWidthPx: 120 });
    });
  });

  describe('POST /api/v2/resources/clone | clone an app', () => {
    it('should allow an admin to clone an app', async () => {
      const admin = await createAdmin(app, 'admin@tooljet.io');
      const application = await seedApp(admin);

      const response = await request(app.getHttpServer())
        .post('/api/v2/resources/clone')
        .set('tj-workspace-id', admin.user.defaultOrganizationId)
        .set('Cookie', admin.cookie)
        .send({
          app: [{ id: application.id, name: 'cloned-app' }],
          organization_id: admin.user.defaultOrganizationId,
        })
        .expect(201);

      expect(response.body).toHaveProperty('imports');
      expect(response.body.success).toBe(true);
    });
  });

  describe('POST /api/v2/resources/clone | cross-tenant organization_id', () => {
    it('should not allow an admin to clone their own app into a different organization via body.organization_id', async () => {
      const attacker = await createAdmin(app, 'attacker-clone@tooljet.io');
      const victimOrgAdmin = await createAdmin(app, 'victim-org-admin-clone@tooljet.io');
      const attackerApp = await seedApp(attacker);

      const appCountBefore = await countEntities(App, {
        organizationId: victimOrgAdmin.user.defaultOrganizationId,
      } as any);

      await request(app.getHttpServer())
        .post('/api/v2/resources/clone')
        .set('tj-workspace-id', attacker.user.defaultOrganizationId)
        .set('Cookie', attacker.cookie)
        .send({
          app: [{ id: attackerApp.id, name: 'planted-clone' }],
          organization_id: victimOrgAdmin.user.defaultOrganizationId,
        })
        .expect(403);

      const appCountAfter = await countEntities(App, {
        organizationId: victimOrgAdmin.user.defaultOrganizationId,
      } as any);
      expect(appCountAfter).toBe(appCountBefore);
    });
  });

  describe("POST /api/v2/resources/clone | another workspace's branch", () => {
    it('should reject a body branchId from another workspace (400) and save nothing on that branch', async () => {
      const attacker = await createAdmin(app, 'attacker-branch-clone@tooljet.io');
      const victim = await createAdmin(app, 'victim-branch-clone@tooljet.io');
      const victimBranch = await resolveOrSeedDefaultBranch(victim.user.defaultOrganizationId);
      const attackerApp = await seedApp(attacker);

      const response = await request(app.getHttpServer())
        .post('/api/v2/resources/clone')
        .set('tj-workspace-id', attacker.user.defaultOrganizationId)
        .set('Cookie', attacker.cookie)
        .send({
          app: [{ id: attackerApp.id, name: 'clonesquat' }],
          organization_id: attacker.user.defaultOrganizationId,
          branchId: victimBranch.id,
        });

      expect(response.body).toMatchObject({ statusCode: 400, message: 'Branch not found in this workspace' });
      expect(await countEntities(AppVersion, { branchId: victimBranch.id } as any)).toBe(0);
    });
  });

  describe('POST /api/v2/resources/import | branch-draft version naming', () => {
    it('git NOT enabled → the imported version keeps its input name (not a UUID)', async () => {
      const admin = await createAdmin(app, 'admin@tooljet.io');
      const application = await seedApp(admin);

      const exportBody = await exportApp(admin, application.id);
      const inputName: string = exportBody.app[0].definition.appV2.appVersions[0].name;

      const imports = await importPayload(admin, exportBody, 'imported-nogit');
      const importedId: string = imports.imports.app[0].id;

      const versions = await findEntities(AppVersion, { where: { appId: importedId } } as any);
      expect(versions).toHaveLength(1);
      expect(versions[0].name).toBe(inputName);
      expect(versions[0].name).not.toMatch(UUID_RE);
    });

    it('git enabled + feature branch → the imported branch draft gets a random UUID name', async () => {
      const admin = await createAdmin(app, 'admin@tooljet.io');
      await enableGitSync(admin.user.defaultOrganizationId);
      const feat = await createFeatureBranch(admin.user.defaultOrganizationId, 'feat-naming');
      const application = await seedApp(admin);

      const exportBody = await exportApp(admin, application.id);
      const inputName: string = exportBody.app[0].definition.appV2.appVersions[0].name;

      const imports = await importPayload(admin, exportBody, 'imported-git', feat.id);
      const importedId: string = imports.imports.app[0].id;

      const versions = await findEntities(AppVersion, { where: { appId: importedId } } as any);
      const branchVersion = versions.find((v) => v.versionType === 'branch');
      expect(branchVersion).toBeDefined();
      expect(branchVersion!.branchId).toBe(feat.id);
      expect(branchVersion!.name).not.toBe(inputName);
      expect(branchVersion!.name).toMatch(UUID_RE);
    });
  });

  describe('POST /api/v2/resources/import | module connection & reuse', () => {
    it('single branch: importing a file that embeds a module connects it, and re-import with a different app name reuses the same module', async () => {
      const admin = await createAdmin(app, 'admin@tooljet.io');
      const orgId = admin.user.defaultOrganizationId;
      const { consumerApp, moduleCoRelationId } = await seedModuleAndConsumer(admin);

      const exportBody = await exportApp(admin, consumerApp.id);
      // The export must carry the embedded module for the import to reconnect it.
      expect(exportBody.app[0].definition.appV2.modules?.length).toBeGreaterThan(0);

      const moduleCountBefore = await countEntities(App, { organizationId: orgId, type: 'module' } as any);

      await importPayload(admin, exportBody, 'consumer-copy-1');
      await importPayload(admin, exportBody, 'consumer-copy-2'); // different app name

      // Both imports reuse the existing module — no duplicate module app created.
      const moduleCountAfter = await countEntities(App, { organizationId: orgId, type: 'module' } as any);
      expect(moduleCountAfter).toBe(moduleCountBefore);

      // The module identity survives, and every consumer's ModuleViewer points at it (connected).
      const moduleApp = await findEntity(App, { co_relation_id: moduleCoRelationId, type: 'module' } as any);
      expect(moduleApp).toBeTruthy();
      const refs = await moduleViewerRefs(orgId);
      expect(refs.length).toBeGreaterThanOrEqual(3); // seed consumer + 2 imports
      expect(refs.every((r) => r === moduleCoRelationId)).toBe(true);
    });
  });
});
