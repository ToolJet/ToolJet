/**
 * @group platform
 */
import {
  initTestApp,
  closeTestApp,
  createAdmin,
  createApplication,
  createApplicationVersion,
  updateEntity,
  saveEntity,
  findEntityOrFail,
  resolveOrSeedDefaultBranch,
  getDefaultDataSource,
  createWorkflowDataQuery,
} from 'test-helper';
import { DataSource as DataSourceEntity } from 'src/entities/data_source.entity';
import { INestApplication } from '@nestjs/common';
import * as request from 'supertest';
import { AppsRepository } from '@modules/apps/repository';
import { AppsSubscriber } from '@modules/apps/subscribers/apps.subscriber';
import { GitSyncConfigsUtilService } from '@modules/git-sync-configs/util.service';
import { App } from 'src/entities/app.entity';
import { AppVersion } from 'src/entities/app_version.entity';
import { WorkspaceBranch } from 'src/entities/workspace_branch.entity';
import { Page } from 'src/entities/page.entity';
import { Component } from 'src/entities/component.entity';
import { v4 as uuidv4 } from 'uuid';
import { SelectQueryBuilder } from 'typeorm';

// initTestApp() can exceed 60s when Jest restarts the worker to free memory
jest.setTimeout(120_000);

describe('AppsRepository', () => {
  describe('with a seeded app whose version has a slug', () => {
    let nestApp: INestApplication;
    let appsRepository: AppsRepository;
    let app: App;
    let version: AppVersion;
    const versionSlug = 'release-regression-slug';

    beforeAll(async () => {
      ({ app: nestApp } = await initTestApp());
      appsRepository = nestApp.get<AppsRepository>(AppsRepository);

      const admin = await createAdmin(nestApp, 'apps-repo-admin@tooljet.io');
      app = await createApplication(nestApp, { name: 'release-regression-app', user: admin.user });
      version = await createApplicationVersion(nestApp, app as App & { organizationId: string });
      // Slug resolution is keyed on app_versions.slug; the factory leaves it null.
      await updateEntity(AppVersion, version.id, { slug: versionSlug });
    });

    afterEach(() => {
      jest.resetAllMocks();
    });

    afterAll(async () => {
      await closeTestApp(nestApp);
    }, 60000);

    describe('findByIdOrSlug()', () => {
      // Regression: the slug path resolved the app through an `av.app` join that
      // never loaded the `appVersions` collection, so consumers reading
      // `app.appVersions` (e.g. external-api autoDeployApp) broke on slug input.
      it('should load appVersions when resolved by slug', async () => {
        const result = await appsRepository.findByIdOrSlug(versionSlug);

        expect(result).not.toBeNull();
        expect(result!.id).toBe(app.id);
        expect(Array.isArray(result!.appVersions)).toBe(true);
        expect(result!.appVersions.map((v) => v.id)).toContain(version.id);
      });

      it('should load appVersions when resolved by UUID', async () => {
        const result = await appsRepository.findByIdOrSlug(app.id);

        expect(result).not.toBeNull();
        expect(result!.id).toBe(app.id);
        expect(Array.isArray(result!.appVersions)).toBe(true);
        expect(result!.appVersions.map((v) => v.id)).toContain(version.id);
      });

      it('should return null for an unknown slug', async () => {
        const result = await appsRepository.findByIdOrSlug('does-not-exist-slug');

        expect(result).toBeNull();
      });

      it('should return null for an unknown UUID', async () => {
        const result = await appsRepository.findByIdOrSlug('00000000-0000-0000-0000-000000000000');

        expect(result).toBeNull();
      });
    });
  });

  // Regression: PR #16818 changed import to write apps.id as the default-branch
  // stub slug, so the real slug lives only on the feature-branch row. Both
  // findAppBySlug (PrivateAppAuthGuard) and findByIdOrSlug (external API) must
  // fall back to that row instead of returning null.
  describe('feature-branch slug resolution (PR #16818 regression)', () => {
    let nestApp: INestApplication;
    let appsRepository: AppsRepository;
    let testApp: App & { organizationId: string };
    let mainBranchId: string;
    let featBranchId: string;
    let orgId: string;
    const featureSlug = 'hydrated-feat-branch-slug';

    beforeAll(async () => {
      ({ app: nestApp } = await initTestApp());
      appsRepository = nestApp.get<AppsRepository>(AppsRepository);

      const admin = await createAdmin(nestApp, 'apps-repo-branch-slug@tooljet.io');
      orgId = admin.user.organizationId;
      testApp = (await createApplication(nestApp, { name: 'branch-slug-test-app', user: admin.user })) as App & {
        organizationId: string;
      };

      // Default branch — simulates a git-sync-enabled workspace.
      // reuse the seeded default — (organization_id, branch_name) is unique
      const mainBranch = await resolveOrSeedDefaultBranch(orgId);
      mainBranchId = mainBranch.id;

      // Feature branch.
      const featBranch = await saveEntity(WorkspaceBranch, {
        organizationId: orgId,
        name: 'feature/test',
        isDefault: false,
      });
      featBranchId = featBranch.id;

      // Default-branch version: slug = apps.id (PR #16818 stub placeholder).
      // chk_app_versions_branch_metadata requires app_name when branch_id is set.
      const mainVersion = await createApplicationVersion(nestApp, testApp);
      await updateEntity(AppVersion, mainVersion.id, {
        branchId: mainBranchId,
        slug: testApp.id,
        appName: 'branch-slug-test-app',
      });

      // Feature-branch version: holds the real canonical slug.
      const featVersion = await createApplicationVersion(nestApp, testApp);
      await updateEntity(AppVersion, featVersion.id, {
        branchId: featBranchId,
        slug: featureSlug,
        appName: 'branch-slug-test-app',
      });
    });

    afterAll(async () => {
      await closeTestApp(nestApp);
    }, 60000);

    it('findAppBySlug resolves a slug written on a feature branch (metadata propagation)', async () => {
      // trg_propagate_app_version_metadata copies metadata across an app's version rows,
      // so a per-branch-only slug (the old #16818 scenario) can no longer exist
      const result = await appsRepository.findAppBySlug(featureSlug);
      expect(result).not.toBeNull();
      expect(result!.id).toBe(testApp.id);
    });

    it('findAppBySlug returns null for a completely unknown slug', async () => {
      const result = await appsRepository.findAppBySlug('completely-unknown-slug-xyz');
      expect(result).toBeNull();
    });

    it('findByIdOrSlug resolves via the feature-branch row when default-branch has a different slug', async () => {
      const result = await appsRepository.findByIdOrSlug(featureSlug);
      expect(result).not.toBeNull();
      expect(result!.id).toBe(testApp.id);
    });

    // trg_propagate_app_version_metadata copies metadata across version rows — last write wins app-wide
    it('findByIdOrSlug resolves the app when both branches carry the same slug', async () => {
      const sharedSlug = 'shared-branch-slug';

      const admin = await createAdmin(nestApp, 'apps-repo-branch-pref@tooljet.io');
      const prefOrgId = admin.user.organizationId;
      const prefApp = (await createApplication(nestApp, { name: 'branch-pref-app', user: admin.user })) as App & {
        organizationId: string;
      };

      const mainBranch = await resolveOrSeedDefaultBranch(prefOrgId);
      const featBranch = await saveEntity(WorkspaceBranch, {
        organizationId: prefOrgId,
        name: 'feat/pref',
        isDefault: false,
      });

      const mainVer = await createApplicationVersion(nestApp, prefApp);
      await updateEntity(AppVersion, mainVer.id, {
        branchId: mainBranch.id,
        slug: sharedSlug,
        appName: 'from-default-branch',
      });

      const featVer = await createApplicationVersion(nestApp, prefApp);
      await updateEntity(AppVersion, featVer.id, {
        branchId: featBranch.id,
        slug: sharedSlug,
        appName: 'from-feature-branch',
      });

      const result = await appsRepository.findByIdOrSlug(sharedSlug);
      expect(result).not.toBeNull();
      expect(result!.id).toBe(prefApp.id);
      // propagation makes app_name uniform — feature-branch write was last
      expect(result!.name).toBe('from-feature-branch');
    });

    it('findBySlug resolves a feature-branch slug when orgId and branchId are both provided', async () => {
      const result = await appsRepository.findBySlug(featureSlug, orgId, undefined, featBranchId);
      expect(result).not.toBeNull();
      expect(result!.id).toBe(testApp.id);
    });

    it('findBySlug resolves a feature-branch-written slug without branchId (propagated to default branch)', async () => {
      // propagation stamps the slug on the default-branch row — the row this path queries
      const result = await appsRepository.findBySlug(featureSlug, orgId, undefined, undefined);
      expect(result).not.toBeNull();
      expect(result!.id).toBe(testApp.id);
    });

    it('findBySlug returns null when the slug exists in a different org (cross-org isolation)', async () => {
      // The slug was created under testApp's org in beforeAll. Querying with a
      // different orgId must return null — no cross-org data leak.
      const otherAdmin = await createAdmin(nestApp, 'apps-repo-crossorg@tooljet.io');
      const result = await appsRepository.findBySlug(
        featureSlug,
        otherAdmin.user.organizationId,
        undefined,
        featBranchId
      );
      expect(result).toBeNull();
    });
  });

  describe('no-git-sync regression', () => {
    let nestApp: INestApplication;
    let appsRepository: AppsRepository;
    let branchlessApp: App & { organizationId: string };
    let admin: Awaited<ReturnType<typeof createAdmin>>;
    const branchlessSlug = 'branchless-custom-slug';

    beforeAll(async () => {
      ({ app: nestApp } = await initTestApp());
      appsRepository = nestApp.get<AppsRepository>(AppsRepository);

      // Workspace with no WorkspaceBranch rows — simulates git-sync OFF.
      admin = await createAdmin(nestApp, 'apps-repo-nogitsync@tooljet.io');
      branchlessApp = (await createApplication(nestApp, { name: 'no-gitsync-app', user: admin.user })) as App & {
        organizationId: string;
      };
      const version = await createApplicationVersion(nestApp, branchlessApp);
      await updateEntity(AppVersion, version.id, { slug: branchlessSlug });
    });

    afterAll(async () => {
      await closeTestApp(nestApp);
    }, 60000);

    it('findBySlug resolves a branchless app by slug', async () => {
      const result = await appsRepository.findBySlug(branchlessSlug, branchlessApp.organizationId);
      expect(result).not.toBeNull();
      expect(result!.id).toBe(branchlessApp.id);
    });

    it('findAppBySlug resolves a branchless app by slug', async () => {
      const result = await appsRepository.findAppBySlug(branchlessSlug);
      expect(result).not.toBeNull();
      expect(result!.id).toBe(branchlessApp.id);
    });

    it('findByIdOrSlug resolves a branchless app by slug', async () => {
      const result = await appsRepository.findByIdOrSlug(branchlessSlug);
      expect(result).not.toBeNull();
      expect(result!.id).toBe(branchlessApp.id);
    });

    it('findByIdOrSlug resolves a branchless app by UUID', async () => {
      const result = await appsRepository.findByIdOrSlug(branchlessApp.id);
      expect(result).not.toBeNull();
      expect(result!.id).toBe(branchlessApp.id);
    });

    // Between the data phase and cleanup, a late 3.21.58 write leaves its version with no branch.
    it('findWorkflowConsumers on the default branch lists an app whose version has no branch yet', async () => {
      const db = getDefaultDataSource();
      const organizationId = branchlessApp.organizationId;
      const workflow = await createApplication(nestApp, {
        name: 'called-workflow',
        user: admin.user,
        type: 'workflow',
      });
      const [{ id: versionId, branch_id: branchId }] = await db.query(
        'SELECT id, branch_id FROM app_versions WHERE app_id = $1',
        [branchlessApp.id]
      );
      const workflowsDataSource = await saveEntity(DataSourceEntity, {
        id: uuidv4(),
        name: 'workflows',
        kind: 'workflows',
        type: 'default',
        scope: 'global',
        appVersionId: null,
        organizationId,
      });
      await createWorkflowDataQuery(nestApp, { id: versionId } as AppVersion, workflowsDataSource, {
        name: 'call-workflow',
        options: { workflowId: workflow.id },
      });
      await db.query('ALTER TABLE app_versions ALTER COLUMN branch_id DROP NOT NULL');
      try {
        await db.query('UPDATE app_versions SET branch_id = NULL WHERE id = $1', [versionId]);

        const consumers = await appsRepository.findWorkflowConsumers(organizationId, workflow.id, branchId);

        expect(consumers).toEqual([expect.objectContaining({ id: branchlessApp.id, type: 'front-end' })]);
      } finally {
        await db.query('UPDATE app_versions SET branch_id = $2 WHERE id = $1', [versionId, branchId]);
        await db.query('ALTER TABLE app_versions ALTER COLUMN branch_id SET NOT NULL');
      }
    });
  });

  // Regression: slug lookups joined one App entity per matching default-branch version row,
  // and AppsSubscriber.afterLoad ran gitSyncConfigsUtilService.getDetails for each one in
  // parallel — each opening its own pooled connection while the outer query's connection was
  // still held. An app with ~12+ versions exhausted a 25-connection pool inside a single
  // request, so /api/session?appId=<slug> and /api/apps/app-authentication-config/<slug>
  // failed with a 5s pg-pool connect timeout. Neither caller reads the hydrated fields.
  describe('slug lookups on an app with many default-branch versions', () => {
    const VERSION_COUNT = 15;
    const sharedSlug = 'many-versions-shared-slug';
    let nestApp: INestApplication;
    let appsRepository: AppsRepository;
    let manyVersionsApp: App & { organizationId: string };
    let getDetailsSpy: jest.SpyInstance;

    beforeAll(async () => {
      ({ app: nestApp } = await initTestApp());
      appsRepository = nestApp.get<AppsRepository>(AppsRepository);

      const admin = await createAdmin(nestApp, 'apps-repo-many-versions@tooljet.io');
      manyVersionsApp = (await createApplication(nestApp, {
        name: 'many-versions-app',
        user: admin.user,
      })) as App & { organizationId: string };

      // Metadata propagation copies the slug onto every version row of the app.
      for (let i = 0; i < VERSION_COUNT; i++) {
        const version = await createApplicationVersion(nestApp, manyVersionsApp, { name: `v${i}` });
        await updateEntity(AppVersion, version.id, { slug: sharedSlug });
      }
    });

    beforeEach(() => {
      // Spy on the exact util instance the registered subscriber holds (edition-agnostic).
      const subscriber = getDefaultDataSource().subscribers.find((s) => s instanceof AppsSubscriber) as unknown as {
        gitSyncConfigsUtilService: GitSyncConfigsUtilService;
      };
      expect(subscriber).toBeDefined();
      getDetailsSpy = jest.spyOn(subscriber.gitSyncConfigsUtilService, 'getDetails');
    });

    afterEach(() => {
      getDetailsSpy.mockRestore();
    });

    afterAll(async () => {
      await closeTestApp(nestApp);
    }, 60000);

    it('retrieveAppDataUsingSlug resolves the app without per-version afterLoad hydration', async () => {
      const result = await appsRepository.retrieveAppDataUsingSlug(sharedSlug);

      expect(result.organizationId).toBe(manyVersionsApp.organizationId);
      expect(getDetailsSpy).not.toHaveBeenCalled();
    });

    it('GET /api/apps/app-authentication-config/:slug resolves without per-version afterLoad hydration', async () => {
      const response = await request(nestApp.getHttpServer()).get(`/api/apps/app-authentication-config/${sharedSlug}`);

      expect(response.statusCode).toBe(200);
      expect(response.body.organizationId).toBe(manyVersionsApp.organizationId);
      expect(getDetailsSpy).not.toHaveBeenCalled();
    });

    // Regression: every logged-out app link calls this endpoint. Joining all versions onto every
    // version row that carries the slug read N×M rows (each with a full definition), so apps
    // with many versions never answered and the viewer spun forever instead of showing login.
    describe('GET /api/apps/app-authentication-config/:slug | Logged-out app link', () => {
      let versionRowsRead: number[];
      let getRawAndEntitiesSpy: jest.SpyInstance;

      beforeEach(() => {
        versionRowsRead = [];
        const original = SelectQueryBuilder.prototype.getRawAndEntities;
        getRawAndEntitiesSpy = jest
          .spyOn(SelectQueryBuilder.prototype, 'getRawAndEntities')
          .mockImplementation(async function (this: SelectQueryBuilder<AppVersion>, ...args: []) {
            const result = await original.apply(this, args);
            if (this.expressionMap.mainAlias?.name === 'av') versionRowsRead.push(result.raw.length);
            return result;
          });
      });

      afterEach(() => {
        getRawAndEntitiesSpy.mockRestore();
      });

      it('should return the login config of an app with many versions', async () => {
        const response = await request(nestApp.getHttpServer()).get(
          `/api/apps/app-authentication-config/${sharedSlug}`
        );

        expect(response.statusCode).toBe(200);
        expect(response.body).toMatchObject({
          name: expect.any(String),
          slug: sharedSlug,
          isPublic: expect.any(Boolean),
          organizationId: manyVersionsApp.organizationId,
        });
      });

      it('should read a single version row however many versions the app has', async () => {
        await request(nestApp.getHttpServer()).get(`/api/apps/app-authentication-config/${sharedSlug}`).expect(200);

        expect(versionRowsRead.length).toBeGreaterThan(0);
        expect(Math.max(...versionRowsRead)).toBe(1);
      });

      it('should return the login config when the link uses the app id', async () => {
        const response = await request(nestApp.getHttpServer()).get(
          `/api/apps/app-authentication-config/${manyVersionsApp.id}`
        );

        expect(response.statusCode).toBe(200);
        expect(response.body).toMatchObject({ organizationId: manyVersionsApp.organizationId });
      });

      it('should 404 when the slug matches no app', async () => {
        const response = await request(nestApp.getHttpServer()).get(
          '/api/apps/app-authentication-config/no-such-app-slug'
        );

        expect(response.statusCode).toBe(404);
      });
    });

    // These callers (app-auth / private-app-auth / valid-app guards) keep afterLoad hydration, so
    // the query must load exactly one App — not one per version row sharing the slug.
    it('findAppBySlug hydrates a single App, not one per version row', async () => {
      const found = await appsRepository.findAppBySlug(sharedSlug);

      expect(found.id).toBe(manyVersionsApp.id);
      expect(getDetailsSpy).toHaveBeenCalledTimes(1);
    });

    it('findBySlug hydrates a single App, not one per version row', async () => {
      const found = await appsRepository.findBySlug(sharedSlug, manyVersionsApp.organizationId, null);

      expect(found.id).toBe(manyVersionsApp.id);
      expect(getDetailsSpy).toHaveBeenCalledTimes(1);
    });

    it('findByAppName hydrates a single App, not one per version row', async () => {
      const defaultBranch = await getDefaultDataSource()
        .getRepository(WorkspaceBranch)
        .findOneOrFail({ where: { organizationId: manyVersionsApp.organizationId, isDefault: true } });

      const found = await appsRepository.findByAppName(
        manyVersionsApp.name,
        manyVersionsApp.organizationId,
        defaultBranch.id
      );

      expect(found.id).toBe(manyVersionsApp.id);
      expect(getDetailsSpy).toHaveBeenCalledTimes(1);
    });
  });

  // Gap check: isModuleEmbeddedInApp filters only on `app.id = parentAppId` — it never
  // checks the parent app's organizationId. It's a pure structural check with no
  // independent org boundary; org safety for the module-permission bypass relies entirely
  // on the caller (editableAppsId) already being org-scoped upstream.
  describe('isModuleEmbeddedInApp() [gap]', () => {
    it('returns true for a parentAppId belonging to a different organization than the module', async () => {
      const { app: nestApp } = await initTestApp();
      const appsRepository = nestApp.get<AppsRepository>(AppsRepository);

      const moduleOrgAdmin = await createAdmin(nestApp, 'apps-repo-crossorg-module@tooljet.io');
      const otherOrgAdmin = await createAdmin(nestApp, 'apps-repo-crossorg-parent@tooljet.io');

      const coRelationId = uuidv4();
      const moduleApp = await createApplication(nestApp, {
        name: 'crossorg-module',
        user: moduleOrgAdmin.user,
        type: 'module',
      });
      await updateEntity(App, moduleApp.id, { co_relation_id: coRelationId } as any);

      // Foreign-org app embeds a ModuleViewer pointing at the same co_relation_id.
      const foreignApp = await createApplication(nestApp, {
        name: 'crossorg-parent',
        user: otherOrgAdmin.user,
        type: 'front-end',
      });
      const foreignVersion = await createApplicationVersion(nestApp, foreignApp as any);
      const homePage = await findEntityOrFail(Page, { appVersionId: foreignVersion.id } as any);
      await saveEntity(Component, {
        name: 'module1',
        type: 'ModuleViewer',
        pageId: homePage.id,
        properties: { moduleAppId: { value: coRelationId }, moduleVersionId: { value: '' } },
        general: {},
        styles: {},
        generalStyles: {},
        validation: {},
      } as any);

      const result = await appsRepository.isModuleEmbeddedInApp(coRelationId, foreignApp.id);
      // Current behavior: true, with no org check at all in this method. Safety today
      // depends entirely on editableAppsId already being org-scoped before this is called.
      expect(result).toBe(true);

      await closeTestApp(nestApp);
    }, 60_000);
  });
});
