import { INestApplication } from '@nestjs/common';
import {
  initTestApp,
  closeTestApp,
  resetDB,
  createUser,
  createApplication,
  createApplicationVersion,
  createDataSource,
  createDataQuery,
  updateEntity,
  saveEntity,
} from 'test-helper';
import { DataQueryRepository } from '@modules/data-queries/repository';
import { App } from '@entities/app.entity';
import { AppVersion } from '@entities/app_version.entity';
import { Component } from '@entities/component.entity';
import { resolveModuleRef } from '@modules/versions/module-ref.util';
import { AppsUtilService } from '@modules/apps/util.service';

/**
 * DataQueryRepository.findPublicParentAppForModuleQuery — regression test for the guard's
 * module -> public-parent-app fallback (QueryAuthGuard), which 401s a module's query even
 * when the parent app embedding it is genuinely public.
 *
 * Root cause: the parent app's is_public flag lives on an app_versions row, not on apps
 * (apps.is_public is never written — see AppsUtilService.update). Resolving which row is
 * canonical must match AppsRepository.resolveMetadataVersion elsewhere in the codebase:
 * the non-stub row on the default branch, is_synced DESC then updated_at DESC. Without the
 * is_stub filter, a stub row touched more recently can outrank the real one and read
 * is_public as false/null, causing the guard to reject a public app's module query.
 */
describe('DataQueryRepository.findPublicParentAppForModuleQuery', () => {
  let nestApp: INestApplication;
  let repository: DataQueryRepository;

  beforeAll(async () => {
    ({ app: nestApp } = await initTestApp());
    repository = nestApp.get<DataQueryRepository>(DataQueryRepository);
  });

  beforeEach(async () => {
    await resetDB();
  });

  afterAll(async () => {
    await closeTestApp(nestApp);
  }, 60_000);

  /** Wires a parent app (embedding a ModuleViewer) + module app + module query, mirroring
   * the real component/data-query graph the join traverses. Both apps must share `user` —
   * createApplication() creates its own anonymous org/user when none is passed, which
   * collides with the previous call's default org name. */
  async function setUpParentAndModule(
    user: Parameters<typeof createApplication>[1]['user'],
    {
      canonicalVersionIsPublic,
      addLaterTouchedStub,
    }: { canonicalVersionIsPublic: boolean; addLaterTouchedStub: boolean }
  ) {
    const parentApp = await createApplication(nestApp, {
      name: 'parent',
      isPublic: canonicalVersionIsPublic,
      user,
    } as any);
    const canonicalVersion = await createApplicationVersion(nestApp, parentApp as App & { organizationId: string });
    await updateEntity(AppVersion, canonicalVersion.id, {
      isPublic: canonicalVersionIsPublic,
      isSynced: true,
      isStub: false,
      updatedAt: new Date(Date.now() - 60_000),
    });

    if (addLaterTouchedStub) {
      // A stub row on the same branch, touched after the canonical row, with the opposite
      // is_public — reproduces the exact ordering conflict the fix guards against.
      await saveEntity(AppVersion, {
        appId: parentApp.id,
        name: `stub-${Date.now()}`,
        branchId: canonicalVersion.branchId,
        appName: parentApp.name,
        slug: `stub-${Date.now()}`,
        isStub: true,
        isSynced: false,
        isPublic: !canonicalVersionIsPublic,
        updatedAt: new Date(),
        definition: null,
        globalSettings: {},
        pageSettings: {},
        showViewerNavigation: true,
        currentEnvironmentId: canonicalVersion.currentEnvironmentId,
      } as any);
    }

    await updateEntity(App, parentApp.id, { currentVersionId: canonicalVersion.id });

    const moduleApp = await createApplication(nestApp, { name: 'module', type: 'module', user } as any);
    await updateEntity(App, moduleApp.id, { co_relation_id: moduleApp.id });
    const moduleVersion = await createApplicationVersion(nestApp, moduleApp as App & { organizationId: string });
    // The module has a released version: the one the parent app's "latest" setting resolves to.
    await updateEntity(App, moduleApp.id, { currentVersionId: moduleVersion.id });

    const viewer = await saveEntity(Component, {
      pageId: canonicalVersion.homePageId,
      name: 'module1',
      type: 'ModuleViewer',
      properties: { moduleAppId: { value: moduleApp.id }, moduleVersionId: { value: '' } },
      styles: {},
      validation: {},
    } as any);

    const dataSource = await createDataSource(nestApp, {
      appVersion: moduleVersion,
      name: 'ds',
      kind: 'restapi',
    } as any);
    const dataQuery = await createDataQuery(nestApp, { dataSource, appVersion: moduleVersion, options: {} } as any);

    return { moduleApp, moduleVersion, dataQuery, dataSource, parentApp, viewer };
  }

  it('finds the public parent app when the canonical version row is public, ignoring a later-touched stub row', async () => {
    const { user } = await createUser(nestApp, { email: 'module-guard-canonical-public@tooljet.io' });
    const { moduleApp, dataQuery } = await setUpParentAndModule(user, {
      canonicalVersionIsPublic: true,
      addLaterTouchedStub: true,
    });

    const result = await repository.findPublicParentAppForModuleQuery(moduleApp.id, dataQuery.id);

    expect(result).not.toBeNull();
  });

  it('returns null when the canonical version row is not public, even with a later-touched public stub row', async () => {
    const { user } = await createUser(nestApp, { email: 'module-guard-canonical-private@tooljet.io' });
    const { moduleApp, dataQuery } = await setUpParentAndModule(user, {
      canonicalVersionIsPublic: false,
      addLaterTouchedStub: true,
    });

    const result = await repository.findPublicParentAppForModuleQuery(moduleApp.id, dataQuery.id);

    expect(result).toBeNull();
  });

  describe('findParentAppsForModuleQuery', () => {
    it('returns the released parent app embedding the module, with its canonical is_public', async () => {
      const { user } = await createUser(nestApp, { email: 'module-parents-private@tooljet.io' });
      const { moduleApp, dataQuery, parentApp } = await setUpParentAndModule(user, {
        canonicalVersionIsPublic: false,
        addLaterTouchedStub: true,
      });

      await expect(repository.findParentAppsForModuleQuery(moduleApp.id, dataQuery.id)).resolves.toEqual([
        { id: parentApp.id, isPublic: false },
      ]);
    });

    it('flags a public parent app as public', async () => {
      const { user } = await createUser(nestApp, { email: 'module-parents-public@tooljet.io' });
      const { moduleApp, dataQuery, parentApp } = await setUpParentAndModule(user, {
        canonicalVersionIsPublic: true,
        addLaterTouchedStub: false,
      });

      await expect(repository.findParentAppsForModuleQuery(moduleApp.id, dataQuery.id)).resolves.toEqual([
        { id: parentApp.id, isPublic: true },
      ]);
    });

    it('returns no parent apps when the query does not belong to the given module', async () => {
      const { user } = await createUser(nestApp, { email: 'module-parents-mismatch@tooljet.io' });
      const { dataQuery, parentApp } = await setUpParentAndModule(user, {
        canonicalVersionIsPublic: false,
        addLaterTouchedStub: false,
      });

      await expect(repository.findParentAppsForModuleQuery(parentApp.id, dataQuery.id)).resolves.toEqual([]);
    });
  });

  describe('module query of a version that is not the released one', () => {
    async function addUnreleasedModuleVersionWithQuery(
      moduleApp: App,
      dataSource: Awaited<ReturnType<typeof createDataSource>>
    ) {
      const draftVersion = await createApplicationVersion(nestApp, moduleApp as App & { organizationId: string });
      const draftQuery = await createDataQuery(nestApp, {
        dataSource,
        appVersion: draftVersion,
        options: {},
      } as any);
      return draftQuery;
    }

    it('returns null for a query that only exists in a newer, unreleased module version', async () => {
      const { user } = await createUser(nestApp, { email: 'module-guard-unreleased@tooljet.io' });
      const { moduleApp, dataSource } = await setUpParentAndModule(user, {
        canonicalVersionIsPublic: true,
        addLaterTouchedStub: false,
      });
      const draftQuery = await addUnreleasedModuleVersionWithQuery(moduleApp, dataSource);

      const result = await repository.findPublicParentAppForModuleQuery(moduleApp.id, draftQuery.id);

      expect(result).toBeNull();
    });

    it('still finds the parent for a query of the released module version', async () => {
      const { user } = await createUser(nestApp, { email: 'module-guard-released@tooljet.io' });
      const { moduleApp, dataQuery, dataSource } = await setUpParentAndModule(user, {
        canonicalVersionIsPublic: true,
        addLaterTouchedStub: false,
      });
      await addUnreleasedModuleVersionWithQuery(moduleApp, dataSource);

      const result = await repository.findPublicParentAppForModuleQuery(moduleApp.id, dataQuery.id);

      expect(result).not.toBeNull();
    });
  });

  /**
   * Which module version a released parent app authorizes (handoff items M1-M9, users without direct
   * module permissions): the parent's pin decides, "latest"/default means the module's released version,
   * and a parent that no longer embeds the module (or lives in another workspace) authorizes nothing.
   */
  describe('findParentAppsForModuleQuery | module version a parent authorizes', () => {
    const NEWER = 'newer-module-version';

    async function setUp(email: string, pin: Record<string, string> = { value: '' }) {
      const { user } = await createUser(nestApp, { email });
      const ctx = await setUpParentAndModule(user, { canonicalVersionIsPublic: false, addLaterTouchedStub: false });
      await updateEntity(Component, ctx.viewer.id, {
        properties: { moduleAppId: { value: ctx.moduleApp.id }, moduleVersionId: pin },
      } as any);
      // A second module version, not released, with its own query (a draft of the module).
      const newerVersion = await createApplicationVersion(nestApp, ctx.moduleApp as App & { organizationId: string });
      await updateEntity(AppVersion, newerVersion.id, { name: NEWER } as any);
      const newerQuery = await createDataQuery(nestApp, {
        dataSource: ctx.dataSource,
        appVersion: newerVersion,
        options: {},
      } as any);
      return { ...ctx, user, newerVersion, newerQuery };
    }

    const parentsOf = (ctx: { moduleApp: App }, queryId: string) =>
      repository.findParentAppsForModuleQuery(ctx.moduleApp.id, queryId);

    it('M6: a blank (latest) selector authorizes the released module version only', async () => {
      const ctx = await setUp('module-m6@tooljet.io');

      await expect(parentsOf(ctx, ctx.dataQuery.id)).resolves.toEqual([{ id: ctx.parentApp.id, isPublic: false }]);
      await expect(parentsOf(ctx, ctx.newerQuery.id)).resolves.toEqual([]);
    });

    it('M6: the default-branch draft sentinel authorizes the released version only, never an unrelated one', async () => {
      const ctx = await setUp('module-m6-sentinel@tooljet.io', { value: '__default_branch_draft__' });

      await expect(parentsOf(ctx, ctx.dataQuery.id)).resolves.toHaveLength(1);
      await expect(parentsOf(ctx, ctx.newerQuery.id)).resolves.toEqual([]);
    });

    it('M5: a parent that pins the older version does not authorize a query of a different version', async () => {
      const ctx = await setUp('module-m5@tooljet.io', { value: '', versionName: 'does-not-matter' });
      await updateEntity(Component, ctx.viewer.id, {
        properties: {
          moduleAppId: { value: ctx.moduleApp.id },
          moduleVersionId: { value: '', versionName: ctx.moduleVersion.name },
        },
      } as any);

      await expect(parentsOf(ctx, ctx.dataQuery.id)).resolves.toHaveLength(1);
      await expect(parentsOf(ctx, ctx.newerQuery.id)).resolves.toEqual([]);
    });

    it('M5: a parent that pins the newer version authorizes that version, not the one it replaced', async () => {
      const ctx = await setUp('module-m5-newer@tooljet.io');
      await updateEntity(Component, ctx.viewer.id, {
        properties: {
          moduleAppId: { value: ctx.moduleApp.id },
          moduleVersionId: { value: '', versionName: NEWER },
        },
      } as any);

      await expect(parentsOf(ctx, ctx.newerQuery.id)).resolves.toHaveLength(1);
      await expect(parentsOf(ctx, ctx.dataQuery.id)).resolves.toEqual([]);
    });

    it('M7: a parent whose released version no longer embeds the module authorizes nothing', async () => {
      const ctx = await setUp('module-m7@tooljet.io');
      await updateEntity(Component, ctx.viewer.id, { type: 'Button' } as any);

      await expect(parentsOf(ctx, ctx.dataQuery.id)).resolves.toEqual([]);
    });

    it('M7: a parent with no released version authorizes nothing', async () => {
      const ctx = await setUp('module-m7-unreleased@tooljet.io');
      await updateEntity(App, ctx.parentApp.id, { currentVersionId: null } as any);

      await expect(parentsOf(ctx, ctx.dataQuery.id)).resolves.toEqual([]);
    });

    it('M9: a parent app in another workspace is never a source of access', async () => {
      const ctx = await setUp('module-m9@tooljet.io');
      const { organization: otherOrganization } = await createUser(nestApp, { email: 'module-m9-other@tooljet.io' });
      await updateEntity(App, ctx.parentApp.id, { organizationId: otherOrganization.id } as any);

      await expect(parentsOf(ctx, ctx.dataQuery.id)).resolves.toEqual([]);
    });
  });

  /**
   * The server authorizes a module query from the parent's pin; the runtime loads the module through
   * resolveModuleRef (GET /modules/by-correlation/:id/version). These specs pin how the two agree.
   */
  describe('runtime parity | the module version a released parent loads vs the one it authorizes', () => {
    async function setUpWithNewerDraft(email: string) {
      const { user, organization } = await createUser(nestApp, { email });
      const ctx = await setUpParentAndModule(user, { canonicalVersionIsPublic: false, addLaterTouchedStub: false });
      const newerVersion = await createApplicationVersion(nestApp, ctx.moduleApp as App & { organizationId: string });
      const newerQuery = await createDataQuery(nestApp, {
        dataSource: ctx.dataSource,
        appVersion: newerVersion,
        options: {},
      } as any);
      const manager = repository.manager;
      const moduleApp = await manager.findOneByOrFail(App, { id: ctx.moduleApp.id });
      const parent = await manager.findOneByOrFail(App, { id: ctx.parentApp.id });
      const pin = (versionName: string) =>
        updateEntity(Component, ctx.viewer.id, {
          properties: { moduleAppId: { value: ctx.moduleApp.id }, moduleVersionId: { value: '', versionName } },
        } as any);
      const runtimeVersion = async (ref: string) =>
        (await resolveModuleRef(manager, moduleApp, ref, undefined, organization.id, false))?.id;
      const releaseGate = () =>
        nestApp.get(AppsUtilService).checkModulesReleasedInApp(parent.currentVersionId, organization.id, manager);
      const authorized = async (queryId: string) =>
        (await repository.findParentAppsForModuleQuery(moduleApp.id, queryId)).length === 1;
      return { ...ctx, newerVersion, newerQuery, pin, runtimeVersion, releaseGate, authorized };
    }

    it('a parent pinned to the released version loads it and is authorized for exactly its queries', async () => {
      const t = await setUpWithNewerDraft('parity-pinned@tooljet.io');
      await t.pin(t.moduleVersion.name);

      await expect(t.runtimeVersion(t.moduleVersion.name)).resolves.toBe(t.moduleVersion.id);
      await expect(t.authorized(t.dataQuery.id)).resolves.toBe(true);
      await expect(t.authorized(t.newerQuery.id)).resolves.toBe(false);
      await expect(t.releaseGate()).resolves.toBeUndefined();
    });

    it('release is blocked for a parent pinned to an unreleased module version', async () => {
      const t = await setUpWithNewerDraft('parity-unreleased-pin@tooljet.io');
      await t.pin(t.newerVersion.name);

      await expect(t.runtimeVersion(t.newerVersion.name)).resolves.toBe(t.newerVersion.id);
      await expect(t.releaseGate()).rejects.toThrow();
    });

    it('release is blocked for a parent left on "latest", so a new release never has the mismatch below', async () => {
      const t = await setUpWithNewerDraft('parity-latest-gate@tooljet.io');
      await t.pin('');

      await expect(t.releaseGate()).rejects.toThrow();
    });

    it('a parent left on "latest" resolves to the newest module version for the editor, but only the released one is authorized (the released-app viewer therefore asks for the released one: see viewer-run-release-boundary)', async () => {
      const t = await setUpWithNewerDraft('parity-latest-gap@tooljet.io');
      await t.pin('');

      // Runtime follows the newest non-stub version: the unreleased one.
      await expect(t.runtimeVersion('')).resolves.toBe(t.newerVersion.id);
      // The server authorizes the released one only, so the newer version's queries are refused.
      await expect(t.authorized(t.dataQuery.id)).resolves.toBe(true);
      await expect(t.authorized(t.newerQuery.id)).resolves.toBe(false);
    });
  });
});
