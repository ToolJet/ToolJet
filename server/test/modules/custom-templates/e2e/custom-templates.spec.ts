import * as request from 'supertest';
import { INestApplication } from '@nestjs/common';
import { readFileSync } from 'fs';
import { join } from 'path';
import { dbTransactionWrap } from '@helpers/database.helper';
import { CustomTemplatesService } from '@modules/custom-templates/service';
import { TemplatesService } from '@modules/templates/service';
import { CodeModeSourceService } from '@modules/code-mode-source/service';
import { GitSyncConfigsUtilService } from '@modules/git-sync-configs/util.service';
import { WorkspaceBranch } from '@entities/workspace_branch.entity';
import { ImportExportResourcesService } from '@modules/import-export-resources/service';
import { EntityManager } from 'typeorm';
import { User } from '@entities/user.entity';
import { AppVersion } from '@entities/app_version.entity';
import { App } from '@entities/app.entity';
import { Component } from '@entities/component.entity';
import { Page } from '@entities/page.entity';
import {
  buildTestSession,
  closeTestApp,
  createApplication,
  createApplicationVersion,
  createBuilder,
  createEndUser,
  createUser,
  initTestApp,
  resolveOrSeedDefaultBranch,
  withRealTransactionsThenReset,
} from 'test-helper';

/** @group platform */
describe('CustomTemplatesController', () => {
  let app: INestApplication;
  let admin: { orgId: string; cookie: string[]; appId: string; versionId: string; user: User };
  let otherOrg: { orgId: string; cookie: string[]; appId: string; versionId: string; user: User };

  const as = (who: { orgId: string; cookie: string[] }, req: request.Test) =>
    req.set('tj-workspace-id', who.orgId).set('Cookie', who.cookie);
  const http = () => request(app.getHttpServer());

  const seedUser = async (email: string, userType?: string) => {
    const { user, organization } = await createUser(app, { email, userType });
    const appEntity = await createApplication(app, { name: `${email} app`, user });
    const version = await createApplicationVersion(app, appEntity);
    const { tokenCookie } = await buildTestSession(user, organization.id);
    return { orgId: organization.id, cookie: tokenCookie, appId: appEntity.id, versionId: version.id, user };
  };

  const body = (who: { appId: string; versionId: string }, extra: Record<string, unknown> = {}) => ({
    app_id: who.appId,
    version_id: who.versionId,
    name: 'Sales Dashboard',
    include_tjdb_schema: false,
    ...extra,
  });

  beforeAll(async () => {
    ({ app } = await initTestApp({ edition: 'ce' }));
    admin = await seedUser('ct-admin@tooljet.io');
    otherOrg = await seedUser('ct-other@tooljet.io');
  });

  afterAll(async () => {
    await closeTestApp(app);
  }, 60_000);

  describe('POST /api/custom_templates', () => {
    it('should save a workspace template from an app version', async () => {
      const res = await as(admin, http().post('/api/custom_templates')).send(body(admin));

      expect(res.statusCode).toBe(201);
      expect(res.body).toMatchObject({
        id: expect.any(String),
        name: 'Sales Dashboard',
        handle: 'sales-dashboard',
        tooljet_version: expect.any(String),
        can_manage: true,
        metadata: expect.objectContaining({ buildMode: 'visual' }),
        warnings: [],
      });
    });

    it('should give a second template with the same name a distinct handle', async () => {
      await as(admin, http().post('/api/custom_templates')).send(body(admin));
      const res = await as(admin, http().post('/api/custom_templates')).send(body(admin));

      expect(res.statusCode).toBe(201);
      expect(res.body.handle).toBe('sales-dashboard-2');
    });

    it('should return 404 for an app of another workspace', async () => {
      const res = await as(admin, http().post('/api/custom_templates')).send(body(otherOrg));

      expect(res.statusCode).toBe(404);
    });

    it('should reject a name longer than 90 characters', async () => {
      const res = await as(admin, http().post('/api/custom_templates')).send(body(admin, { name: 'x'.repeat(91) }));

      expect(res.statusCode).toBe(400);
    });
  });

  describe('GET /api/custom_templates', () => {
    it('should not leak workspace templates of another workspace, nor definitions', async () => {
      await as(admin, http().post('/api/custom_templates')).send(body(admin));
      const res = await as(otherOrg, http().get('/api/custom_templates'));

      expect(res.statusCode).toBe(200);
      const names = res.body.custom_templates.map((t: { name: string }) => t.name);
      expect(names).not.toContain('Sales Dashboard');
      const own = await as(admin, http().get('/api/custom_templates'));
      expect(own.body.custom_templates.map((t: { name: string }) => t.name)).toContain('Sales Dashboard');
      expect(JSON.stringify(res.body)).not.toContain('"definition"');
    });
  });

  describe('PUT /api/custom_templates/:id', () => {
    it('should replace the stored copy and keep id and handle', async () => {
      const created = await as(admin, http().post('/api/custom_templates')).send(body(admin, { name: 'To Update' }));
      const before = created.body;

      const res = await as(admin, http().put(`/api/custom_templates/${before.id}`)).send({
        app_id: admin.appId,
        version_id: admin.versionId,
        description: 'Updated',
        include_tjdb_schema: false,
      });

      expect(res.statusCode).toBe(200);
      expect(res.body).toMatchObject({
        id: before.id,
        handle: before.handle,
        description: 'Updated',
      });
    });

    it('should return 404 for a template of another workspace', async () => {
      const created = await as(admin, http().post('/api/custom_templates')).send(body(admin, { name: 'Private' }));

      const res = await as(otherOrg, http().put(`/api/custom_templates/${created.body.id}`)).send({
        app_id: otherOrg.appId,
        version_id: otherOrg.versionId,
        include_tjdb_schema: false,
      });

      expect(res.statusCode).toBe(404);
    });
  });

  describe('DELETE /api/custom_templates/:id', () => {
    it('should delete a template and drop it from the list', async () => {
      const created = await as(admin, http().post('/api/custom_templates')).send(body(admin, { name: 'Doomed' }));

      const del = await as(admin, http().delete(`/api/custom_templates/${created.body.id}`));
      const list = await as(admin, http().get('/api/custom_templates'));

      expect(del.statusCode).toBe(204);
      expect(list.body.custom_templates.map((t: { id: string }) => t.id)).not.toContain(created.body.id);
    });

    it('should return 401 without a session', async () => {
      const res = await http().get('/api/custom_templates');

      expect(res.statusCode).toBe(401);
    });
  });

  describe('creating an app from a template', () => {
    const saveTemplate = async (who = admin, extra: Record<string, unknown> = {}) => {
      const res = await as(who, http().post('/api/custom_templates')).send(body(who, extra));
      expect(res.statusCode).toBe(201);
      return res.body.id as string;
    };
    const createApp = (who: { orgId: string; cookie: string[] }, id: string, appName: string) =>
      as(who, http().post(`/api/custom_templates/${id}/apps`)).send({ appName });

    it('should create an app in the caller workspace from a workspace template', async () => {
      const id = await saveTemplate();

      const res = await createApp(admin, id, 'From template');

      expect(res.statusCode).toBe(201);
      expect(res.body.app[0]).toMatchObject({ id: expect.any(String) });
      expect(res.body.app[0].id).not.toBe(admin.appId);
    });

    it('should create a second app from the same template', async () => {
      const id = await saveTemplate();

      const first = await createApp(admin, id, 'Copy one');
      const second = await createApp(admin, id, 'Copy two');

      expect([first.statusCode, second.statusCode]).toEqual([201, 201]);
      expect(second.body.app[0].id).not.toBe(first.body.app[0].id);
    });

    it('should return 404 for a workspace template of another workspace', async () => {
      const id = await saveTemplate();

      const res = await createApp(otherOrg, id, 'Sneaky');

      expect(res.statusCode).toBe(404);
    });

    it('should suggest the template name as the default app name', async () => {
      const id = await saveTemplate(admin, { name: 'Ops Console' });

      const res = await as(admin, http().get(`/api/custom_templates/${id}/default-name`));

      expect(res.statusCode).toBe(200);
      expect(res.body).toEqual({ name: 'Ops Console' });
    });

    it('should list the plugins the template needs', async () => {
      const id = await saveTemplate();

      const res = await as(admin, http().get(`/api/custom_templates/${id}/plugins`));

      expect(res.statusCode).toBe(200);
      expect(res.body).toMatchObject({
        plugins_to_be_installed: expect.anything(),
        plugins_detail_by_id: expect.anything(),
      });
    });

    it('should reject an empty app name', async () => {
      const id = await saveTemplate();

      const res = await createApp(admin, id, '');

      expect(res.statusCode).toBe(400);
    });
  });

  describe('stored bundles saved on another ToolJet version', () => {
    const storeBundle = async (id: string, version: string, definition?: Record<string, unknown>) =>
      dbTransactionWrap(async (manager) => {
        await manager.query('UPDATE custom_templates SET tooljet_version = $1 WHERE id = $2', [version, id]);
        if (definition) {
          await manager.query('UPDATE custom_template_definitions SET definition = $1 WHERE template_id = $2', [
            JSON.stringify(definition),
            id,
          ]);
        }
      });
    const saveTemplate = async () => {
      const res = await as(admin, http().post('/api/custom_templates')).send(body(admin));
      return res.body.id as string;
    };

    it('should create an app from a bundle saved on an older version, like a built-in template', async () => {
      const id = await saveTemplate();
      // A real bundle from an older release: the built-in templates are stored at 3.20.x
      const older = JSON.parse(
        readFileSync(join(__dirname, '../../../../templates/access-operations/definition.json'), 'utf-8')
      );
      // The test workspace has no ToolJet Database schema or default data sources, and this test is about the
      // version-based upgrade of components, pages and settings, so those are left out
      older.tooljet_database = [];
      const definition = older.app[0].definition.appV2;
      definition.dataSources = [];
      definition.dataQueries = [];
      definition.dataSourceOptions = [];
      await storeBundle(id, older.tooljet_version, older);

      const res = await as(admin, http().post(`/api/custom_templates/${id}/apps`)).send({ appName: 'From old bundle' });

      expect(res.statusCode).toBe(201);
      expect(res.body.app[0]).toMatchObject({ id: expect.any(String) });
    });

    it('should refuse to create an app from a bundle saved on a newer version', async () => {
      const id = await saveTemplate();
      await storeBundle(id, '99.0.0');

      const res = await as(admin, http().post(`/api/custom_templates/${id}/apps`)).send({ appName: 'From the future' });

      expect(res.statusCode).toBe(400);
    });
  });

  describe('builders in one workspace', () => {
    type Member = { orgId: string; cookie: string[]; appId: string; versionId: string };
    let workspaceAdmin: Member;
    let creator: Member;
    let colleague: Member;

    const seedBuilder = async (email: string, workspace: Parameters<typeof createBuilder>[2]['workspace']) => {
      const { user, workspace: org, cookie } = await createBuilder(app, email, { workspace });
      // Seeded users all share one name, so give each builder their own to tell who saved and who updated
      await dbTransactionWrap((manager: EntityManager) =>
        manager.update(User, user.id, { firstName: email.split('@')[0], lastName: 'Builder' })
      );
      const appEntity = await createApplication(app, { name: `${email} app`, user });
      const version = await createApplicationVersion(app, appEntity);
      return { orgId: org.id, cookie, appId: appEntity.id, versionId: version.id };
    };

    beforeAll(async () => {
      const { user, organization } = await createUser(app, { email: 'ct-ws-admin@tooljet.io' });
      const appEntity = await createApplication(app, { name: 'ws admin app', user });
      const version = await createApplicationVersion(app, appEntity);
      const { tokenCookie } = await buildTestSession(user, organization.id);
      workspaceAdmin = { orgId: organization.id, cookie: tokenCookie, appId: appEntity.id, versionId: version.id };
      creator = await seedBuilder('ct-builder-1@tooljet.io', organization);
      colleague = await seedBuilder('ct-builder-2@tooljet.io', organization);
    });

    const saveAs = async (who: Member) => {
      const res = await as(who, http().post('/api/custom_templates')).send(body(who, { name: 'Builder Template' }));
      expect(res.statusCode).toBe(201);
      return res.body.id as string;
    };
    const updateAs = (who: Member, id: string) =>
      as(who, http().put(`/api/custom_templates/${id}`)).send({
        app_id: who.appId,
        version_id: who.versionId,
        description: 'edited',
        include_tjdb_schema: false,
      });

    it('should let a builder save a template and update or delete their own', async () => {
      const id = await saveAs(creator);

      const update = await updateAs(creator, id);
      const del = await as(creator, http().delete(`/api/custom_templates/${id}`));

      expect([update.statusCode, del.statusCode]).toEqual([200, 204]);
    });

    it('should let another builder update it and show who saved and who updated it', async () => {
      const id = await saveAs(creator);

      const update = await updateAs(colleague, id);
      const list = await as(colleague, http().get('/api/custom_templates'));

      expect(update.statusCode).toBe(200);
      expect(list.body.custom_templates).toContainEqual(
        expect.objectContaining({
          id,
          created_by_name: 'ct-builder-1 Builder',
          updated_by_name: 'ct-builder-2 Builder',
          can_manage: false,
        })
      );
    });

    it('should forbid another builder from deleting it', async () => {
      const id = await saveAs(creator);

      const del = await as(colleague, http().delete(`/api/custom_templates/${id}`));

      expect(del.statusCode).toBe(403);
    });

    it('should let the workspace admin update and delete a builder’s template', async () => {
      const id = await saveAs(creator);

      const update = await updateAs(workspaceAdmin, id);
      const del = await as(workspaceAdmin, http().delete(`/api/custom_templates/${id}`));

      expect([update.statusCode, del.statusCode]).toEqual([200, 204]);
    });

    it('should refuse an end user who cannot build apps', async () => {
      const { workspace, cookie } = await createEndUser(app, 'ct-end-user@tooljet.io', { workspace: undefined });

      const res = await as({ orgId: workspace.id, cookie }, http().get('/api/custom_templates'));

      expect(res.statusCode).toBe(403);
    });
  });

  describe('applying a template to an existing app', () => {
    // A failed assertion must not leave a mock behind for the retry or the next test
    afterEach(() => jest.restoreAllMocks());

    const versionsOf = (appId: string) =>
      dbTransactionWrap((manager) => manager.find(AppVersion, { where: { appId }, order: { createdAt: 'ASC' } }));
    const saveTemplate = async (who: typeof admin) =>
      (await as(who, http().post('/api/custom_templates')).send(body(who, { name: 'Apply Me' }))).body.id as string;

    it('should add a new draft version and leave the existing ones untouched', async () => {
      const id = await saveTemplate(admin);
      const before = await versionsOf(admin.appId);

      const result = await app
        .get(CustomTemplatesService)
        .applyToApp(admin.user, id, 'workspace', admin.appId, admin.versionId);

      const after = await versionsOf(admin.appId);
      expect(after).toHaveLength(before.length + 1);
      expect(after.map((v) => [v.id, v.name])).toEqual(expect.arrayContaining(before.map((v) => [v.id, v.name])));
      const added = after.find((v) => v.id === result.versionId);
      expect(added).toMatchObject({
        appId: admin.appId,
        status: 'DRAFT',
        appName: before[0].appName,
        slug: before[0].slug,
      });
    });

    it('should allow applying the same template twice', async () => {
      const id = await saveTemplate(admin);
      const service = app.get(CustomTemplatesService);
      const user = admin.user;

      const first = await service.applyToApp(user, id, 'workspace', admin.appId, admin.versionId);
      const second = await service.applyToApp(user, id, 'workspace', admin.appId, admin.versionId);

      expect(first.versionId).not.toBe(second.versionId);
    });

    it('should count an app whose version holds code as Code mode, whatever its app row says', async () => {
      const codeApp = await seedUser('ct-code-source@tooljet.io');
      const id = await saveTemplate(codeApp);
      jest.spyOn(app.get(CodeModeSourceService), 'effectiveBuildMode').mockResolvedValue('code');
      const before = await versionsOf(codeApp.appId);

      await expect(
        app.get(CustomTemplatesService).applyToApp(codeApp.user, id, 'workspace', codeApp.appId, codeApp.versionId)
      ).rejects.toMatchObject({ status: 400, message: 'A visual mode template cannot be applied to a code mode app' });
      expect(await versionsOf(codeApp.appId)).toHaveLength(before.length);
      jest.restoreAllMocks();
    });

    it('should save a template from such an app as a Code mode template', async () => {
      const codeApp = await seedUser('ct-code-source-save@tooljet.io');
      jest.spyOn(app.get(CodeModeSourceService), 'effectiveBuildMode').mockResolvedValue('code');

      const res = await as(codeApp, http().post('/api/custom_templates')).send(body(codeApp, { name: 'Code Source' }));
      jest.restoreAllMocks();

      expect(res.statusCode).toBe(201);
      expect(res.body.metadata).toMatchObject({ buildMode: 'code' });
    });

    it('should refuse a visual template on a Code mode app', async () => {
      const codeApp = await seedUser('ct-code-app@tooljet.io');
      const id = await saveTemplate(codeApp);
      await dbTransactionWrap((manager) => manager.update(App, { id: codeApp.appId }, { buildMode: 'code' }));
      const before = await versionsOf(codeApp.appId);

      await expect(
        app.get(CustomTemplatesService).applyToApp(codeApp.user, id, 'workspace', codeApp.appId, codeApp.versionId)
      ).rejects.toMatchObject({ status: 400 });
      expect(await versionsOf(codeApp.appId)).toHaveLength(before.length);
    });

    it('should refuse to apply in a workspace locked by an expired git plan, whatever the apply mode', async () => {
      const id = await saveTemplate(admin);
      jest.spyOn(app.get(GitSyncConfigsUtilService), 'isGitEditLocked').mockResolvedValue(true);
      const before = await versionsOf(admin.appId);

      await expect(
        app.get(CustomTemplatesService).applyToApp(admin.user, id, 'workspace', admin.appId, admin.versionId)
      ).rejects.toMatchObject({ status: 403 });
      expect(await versionsOf(admin.appId)).toHaveLength(before.length);
      jest.restoreAllMocks();
    });

    describe('over HTTP', () => {
      const applyBody = (who: typeof admin, templateId: string, source = 'workspace', extra = {}) => ({
        template_id: templateId,
        source,
        app_id: who.appId,
        version_id: who.versionId,
        ...extra,
      });

      it('should report the apply mode', async () => {
        const res = await as(admin, http().get('/api/custom_templates/apply-mode'));

        expect(res.statusCode).toBe(200);
        expect(res.body).toEqual({ mode: 'new_version' });
      });

      it('should apply a workspace template and return the new version', async () => {
        const id = await saveTemplate(admin);

        const res = await as(admin, http().post('/api/custom_templates/apply')).send(applyBody(admin, id));

        expect(res.statusCode).toBe(200);
        expect(res.body).toEqual({ app_id: admin.appId, version_id: expect.any(String), mode: 'new_version' });
        expect(res.body.version_id).not.toBe(admin.versionId);
      });

      it('should refuse an unknown built-in template and an unknown source', async () => {
        const unknown = await as(admin, http().post('/api/custom_templates/apply')).send(
          applyBody(admin, 'no-such-template', 'builtin')
        );
        const badSource = await as(admin, http().post('/api/custom_templates/apply')).send(
          applyBody(admin, 'x', 'elsewhere')
        );

        expect([unknown.statusCode, badSource.statusCode]).toEqual([400, 400]);
      });

      it('should return 404 for a template of another workspace', async () => {
        const id = await saveTemplate(otherOrg);

        const res = await as(admin, http().post('/api/custom_templates/apply')).send(applyBody(admin, id));

        expect(res.statusCode).toBe(404);
      });

      it('should refuse an end user who cannot build apps', async () => {
        const { workspace, cookie } = await createEndUser(app, 'ct-apply-end-user@tooljet.io', {
          workspace: undefined,
        });

        const res = await as({ orgId: workspace.id, cookie }, http().get('/api/custom_templates/apply-mode'));

        expect(res.statusCode).toBe(403);
      });
    });

    describe('on a git-synced workspace', () => {
      const setUp = async (email: string) => {
        const who = await seedUser(email);
        await dbTransactionWrap((manager) => manager.update(AppVersion, { id: who.versionId }, { status: 'DRAFT' }));
        const id = await saveTemplate(who);
        jest.spyOn(app.get(TemplatesService), 'isGitSyncEnabled').mockResolvedValue(true);
        return { who, id };
      };
      afterEach(() => jest.restoreAllMocks());

      it('should report that the draft is replaced', async () => {
        const { who } = await setUp('ct-git-mode@tooljet.io');

        await expect(app.get(CustomTemplatesService).getApplyMode(who.user)).resolves.toBe('replace_draft');
      });

      it('should change nothing until the replacement is confirmed', async () => {
        const { who, id } = await setUp('ct-git-unconfirmed@tooljet.io');
        const before = await versionsOf(who.appId);

        await expect(
          app.get(CustomTemplatesService).applyToApp(who.user, id, 'workspace', who.appId, who.versionId)
        ).rejects.toMatchObject({ status: 409 });
        expect((await versionsOf(who.appId)).map((v) => v.id)).toEqual(before.map((v) => v.id));
      });

      it('should replace the draft in place and keep its identity', async () => {
        const { who, id } = await setUp('ct-git-replace@tooljet.io');
        const [old] = await versionsOf(who.appId);

        await dbTransactionWrap((manager) =>
          manager.update(AppVersion, { id: who.versionId }, { isSynced: true, gitTreeSha: 'old-tree-sha' })
        );
        const importSpy = jest.spyOn(app.get(ImportExportResourcesService), 'import');

        const result = await app
          .get(CustomTemplatesService)
          .applyToApp(who.user, id, 'workspace', who.appId, who.versionId, true);

        // The import must share the transaction that deleted the draft, or a failed import would lose it
        const [, , , , , importManager, importedInto] = importSpy.mock.calls[0];
        expect(importManager).toBeInstanceOf(EntityManager);
        expect(importedInto).toBe(who.appId);

        const after = await versionsOf(who.appId);
        expect(result).toMatchObject({ appId: who.appId, mode: 'replace_draft' });
        expect(after).toHaveLength(1);
        expect(after[0]).toMatchObject({
          id: result.versionId,
          name: old.name,
          co_relation_id: old.co_relation_id,
          branchId: old.branchId,
          versionType: old.versionType,
          status: 'DRAFT',
          isSynced: true,
          gitTreeSha: null,
          hasUncommittedChanges: true,
        });
        expect(after[0].id).not.toBe(old.id);
      });

      it('should replace a draft on a feature branch, where the importer renames the version', async () => {
        const { who, id } = await setUp('ct-git-feature-branch@tooljet.io');
        const defaultBranch = await resolveOrSeedDefaultBranch(who.user.organizationId);
        const feature = await dbTransactionWrap((manager) =>
          manager.save(
            manager.create(WorkspaceBranch, {
              organizationId: who.user.organizationId,
              name: 'feature-x',
              isDefault: false,
              sourceBranchId: defaultBranch.id,
            })
          )
        );
        await dbTransactionWrap((manager) =>
          manager.update(AppVersion, { id: who.versionId }, { branchId: feature.id })
        );
        jest.spyOn(app.get(GitSyncConfigsUtilService), 'getDetails').mockResolvedValue({
          isEnabled: true,
          isMultiBranchingEnabled: true,
          options: { defaultBranch: { id: defaultBranch.id } },
        } as Awaited<ReturnType<GitSyncConfigsUtilService['getDetails']>>);
        const [old] = await versionsOf(who.appId);

        const result = await app
          .get(CustomTemplatesService)
          .applyToApp({ ...who.user, branchId: feature.id } as User, id, 'workspace', who.appId, who.versionId, true);

        const after = await versionsOf(who.appId);
        expect(after).toHaveLength(1);
        expect(after[0]).toMatchObject({ id: result.versionId, name: old.name, branchId: feature.id });
      });

      it('should keep the draft when the import fails', async () => {
        await withRealTransactionsThenReset(async () => {
          const { who, id } = await setUp('ct-git-rollback@tooljet.io');
          const importer = app.get(ImportExportResourcesService);
          const realImport = importer.import.bind(importer);
          // The import writes the new version first, then fails: only a shared transaction takes that write back
          jest.spyOn(importer, 'import').mockImplementation(async (...args) => {
            await realImport(...args);
            throw new Error('import failed');
          });

          await expect(
            app.get(CustomTemplatesService).applyToApp(who.user, id, 'workspace', who.appId, who.versionId, true)
          ).rejects.toThrow('import failed');

          expect((await versionsOf(who.appId)).map((v) => v.id)).toEqual([who.versionId]);
        });
      });

      it('should refuse to replace a synced draft on the default branch under multi-branch git sync', async () => {
        const { who, id } = await setUp('ct-git-synced-default@tooljet.io');
        await dbTransactionWrap((manager) => manager.update(AppVersion, { id: who.versionId }, { isSynced: true }));
        const [draft] = await versionsOf(who.appId);
        jest.spyOn(app.get(GitSyncConfigsUtilService), 'getDetails').mockResolvedValue({
          isEnabled: true,
          isMultiBranchingEnabled: true,
          options: { defaultBranch: { id: draft.branchId } },
        } as Awaited<ReturnType<GitSyncConfigsUtilService['getDetails']>>);
        const importSpy = jest.spyOn(app.get(ImportExportResourcesService), 'import');

        await expect(
          app.get(CustomTemplatesService).applyToApp(who.user, id, 'workspace', who.appId, who.versionId, true)
        ).rejects.toMatchObject({ status: 403 });
        expect(importSpy).not.toHaveBeenCalled();
        expect((await versionsOf(who.appId)).map((v) => v.id)).toEqual([who.versionId]);
      });

      it('should refuse to replace a version that is not a draft', async () => {
        const { who, id } = await setUp('ct-git-published@tooljet.io');
        await dbTransactionWrap((manager) =>
          manager.update(AppVersion, { id: who.versionId }, { status: 'PUBLISHED' })
        );

        await expect(
          app.get(CustomTemplatesService).applyToApp(who.user, id, 'workspace', who.appId, who.versionId, true)
        ).rejects.toMatchObject({ status: 400 });
        expect(await versionsOf(who.appId)).toHaveLength(1);
      });
    });

    it('should not apply a template to an app of another workspace', async () => {
      const id = await saveTemplate(admin);

      await expect(
        app.get(CustomTemplatesService).applyToApp(admin.user, id, 'workspace', otherOrg.appId, otherOrg.versionId)
      ).rejects.toMatchObject({ status: 404 });
    });
  });

  describe('versions added or replaced by a template', () => {
    let owner: typeof admin;
    let seeded = 0;
    beforeEach(async () => {
      owner = await seedUser(`ct-versions-${seeded++}@tooljet.io`);
    });

    const saveTemplate = async (name: string) =>
      (await as(owner, http().post('/api/custom_templates')).send(body(owner, { name }))).body.id as string;
    const apply = (id: string) =>
      app.get(CustomTemplatesService).applyToApp(owner.user, id, 'workspace', owner.appId, owner.versionId);

    it('should name the new version so that it can still be edited', async () => {
      const result = await apply(await saveTemplate('Quarterly sales: EMEA dashboard'));

      const version = await dbTransactionWrap((manager: EntityManager) =>
        manager.findOneByOrFail(AppVersion, { id: result.versionId })
      );
      expect(version.name).toMatch(/^Quarterly-sales-[0-9a-f]{8}$/);
    });

    it('should keep visual components of other versions when a Code mode template is applied', async () => {
      await dbTransactionWrap(async (manager: EntityManager) => {
        await manager.update(App, owner.appId, { buildMode: 'code' as App['buildMode'] });
      });
      const id = await saveTemplate('Code template');
      const component = await dbTransactionWrap(async (manager: EntityManager) => {
        const page = await manager.save(
          manager.create(Page, { name: 'Home', handle: 'legacy', index: 9, appVersionId: owner.versionId })
        );
        return manager.save(
          manager.create(Component, {
            name: 'button1',
            type: 'Button',
            pageId: page.id,
            properties: {},
            styles: {},
            validation: {},
          })
        );
      });

      await apply(id);

      await expect(
        dbTransactionWrap((manager: EntityManager) => manager.countBy(Component, { id: component.id }))
      ).resolves.toBe(1);
    });

    it('should not replace the released version', async () => {
      const id = await saveTemplate('Released');
      await dbTransactionWrap(async (manager: EntityManager) => {
        await manager.update(AppVersion, { id: owner.versionId }, { status: 'DRAFT' as AppVersion['status'] });
        await manager.update(App, owner.appId, { currentVersionId: owner.versionId });
      });
      jest.spyOn(app.get(TemplatesService), 'isGitSyncEnabled').mockResolvedValue(true);

      await expect(
        app.get(CustomTemplatesService).applyToApp(owner.user, id, 'workspace', owner.appId, owner.versionId, true)
      ).rejects.toMatchObject({ status: 400 });
      jest.restoreAllMocks();
    });

    it('should show "updated by" only after an update, with both names in the response', async () => {
      const id = await saveTemplate('People');
      const list = await as(owner, http().get('/api/custom_templates'));
      expect(list.body.custom_templates.find((t: { id: string }) => t.id === id).updated_by_name).toBeNull();

      const updated = await as(owner, http().put(`/api/custom_templates/${id}`)).send({
        app_id: owner.appId,
        version_id: owner.versionId,
        include_tjdb_schema: false,
      });

      expect(updated.body).toMatchObject({
        created_by_name: expect.any(String),
        updated_by_name: expect.any(String),
      });
    });
  });

  describe('input and target checks', () => {
    let owner: typeof admin;
    let seeded = 0;
    // Earlier tests reset the database, so these cannot reuse the session made in beforeAll
    beforeEach(async () => {
      owner = await seedUser(`ct-checks-${seeded++}@tooljet.io`);
    });
    const save = (extra: Record<string, unknown> = {}) =>
      as(owner, http().post('/api/custom_templates')).send(body(owner, extra));
    const seedOfType = async (type: string) => {
      const appEntity = await createApplication(app, { name: `${type} target`, user: owner.user });
      const version = await createApplicationVersion(app, appEntity);
      await dbTransactionWrap((manager: EntityManager) =>
        manager.update(App, appEntity.id, { type: type as App['type'] })
      );
      return { appId: appEntity.id, versionId: version.id };
    };

    it.each(['workflow', 'module'])('should not save a %s as a template, nor apply one to it', async (type) => {
      const target = await seedOfType(type);
      const saved = await as(owner, http().post('/api/custom_templates')).send(body({ ...owner, ...target }));
      const template = await save();

      const applied = await as(owner, http().post('/api/custom_templates/apply')).send({
        template_id: template.body.id,
        source: 'workspace',
        app_id: target.appId,
        version_id: target.versionId,
      });

      expect([saved.statusCode, applied.statusCode]).toEqual([400, 400]);
    });

    it('should trim names and refuse blank ones', async () => {
      const blank = await save({ name: '    ' });
      const padded = await save({ name: '  Padded  ' });

      expect(blank.statusCode).toBe(400);
      expect(padded.body.name).toBe('Padded');
    });

    it('should count a name in code points, like the column', async () => {
      const res = await save({ name: '❤️'.repeat(90) });

      expect(res.statusCode).toBe(400);
    });

    it('should limit the description length', async () => {
      const res = await save({ description: 'd'.repeat(1001) });

      expect(res.statusCode).toBe(400);
    });

    it('should keep finding handles past 51 templates of one name', async () => {
      const handles = new Set<string>();
      for (let i = 0; i < 53; i++) handles.add((await save({ name: 'Repeated' })).body.handle);

      expect(handles.size).toBe(53);
      expect(handles).toContain('repeated-53');
    }, 120_000);

    it('should refuse an app name with a path separator', async () => {
      const template = await save();

      const res = await as(owner, http().post(`/api/custom_templates/${template.body.id}/apps`)).send({
        appName: 'Sales/Q4',
      });

      expect(res.statusCode).toBe(400);
    });

    it('should answer 404 for a non-uuid workspace template id', async () => {
      const res = await as(owner, http().post('/api/custom_templates/apply')).send({
        template_id: 'customer-support',
        source: 'workspace',
        app_id: owner.appId,
        version_id: owner.versionId,
      });

      expect(res.statusCode).toBe(404);
    });
  });
});
