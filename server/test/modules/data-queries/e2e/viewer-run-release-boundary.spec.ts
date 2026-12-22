import * as request from 'supertest';
import { INestApplication } from '@nestjs/common';
import {
  initTestApp,
  closeTestApp,
  createUser,
  login,
  createAppWithDependencies,
  createApplicationVersion,
  createDataQuery,
  markVersionAsReleased,
  grantAppPermission,
  findEntityOrFail,
  getDefaultDataSource,
  createApplication,
  createDataSource,
  saveEntity,
  updateEntity,
} from 'test-helper';
import { App } from 'src/entities/app.entity';
import { Component } from 'src/entities/component.entity';
import { GroupApps } from 'src/entities/group_apps.entity';
import { GroupPermissions } from 'src/entities/group_permissions.entity';
import { DataQueriesUtilService } from '@modules/data-queries/util.service';

/**
 * Ticket #13209. The viewer run route (POST /api/data-queries/:id/run) serves the RELEASED version of a
 * front-end app and nothing else, for every caller; a draft is run only through the builder route, which
 * needs edit access. Real guard, real app permissions and real service: only the final execution
 * (DataQueriesUtilService.runQuery, which calls the data source adapter) is replaced, so each denied case
 * can assert it was never reached and that no query data came back.
 *
 * @group platform
 */
describe('Viewer run: released-version boundary', () => {
  let app: INestApplication;
  let runQuery: jest.SpyInstance;
  let organizationId: string;
  let adminUser: any;
  let outsiderOrganizationId: string;
  let cookies: { admin: string[]; endUser: string[]; builder: string[]; outsider: string[] };

  // One app with a released version (V1) and a draft (V2), each with its own query.
  const seedApp = async (name: string, adminUser: any, { isPublic }: { isPublic: boolean }) => {
    const { application, appVersion, dataSource, dataQuery, appEnvironments } = await createAppWithDependencies(
      app,
      adminUser,
      { name, dsName: `${name}-ds`, isAppPublic: isPublic }
    );
    await markVersionAsReleased(application.id, appVersion.id);
    const draftVersion = await createApplicationVersion(app, application);
    const draftQuery = await createDataQuery(app, { dataSource, appVersion: draftVersion, options: {} } as any);
    return {
      application,
      releasedVersion: appVersion,
      releasedQuery: dataQuery,
      draftVersion,
      draftQuery,
      environmentId: appEnvironments[0].id,
    };
  };

  const viewerRun = (queryId: string, cookie?: string[], workspaceId = organizationId) => {
    const req = request(app.getHttpServer()).post(`/api/data-queries/${queryId}/run`).send({ resolvedOptions: {} });
    return cookie ? req.set('tj-workspace-id', workspaceId).set('Cookie', cookie) : req;
  };

  const builderRun = (seeded: Awaited<ReturnType<typeof seedApp>>, queryId: string, cookie: string[]) =>
    request(app.getHttpServer())
      .post(`/api/data-queries/${queryId}/versions/${seeded.draftVersion.id}/run/${seeded.environmentId}`)
      .set('tj-workspace-id', organizationId)
      .set('Cookie', cookie)
      .send({ resolvedOptions: {} });

  const expectNothingExecuted = (response: request.Response) => {
    expect(runQuery).not.toHaveBeenCalled();
    expect(JSON.stringify(response.body)).not.toContain('SENSITIVE');
  };

  beforeAll(async () => {
    ({ app } = await initTestApp());
    const admin = await createUser(app, { email: 'viewer-run-admin@tooljet.io', groups: ['all_users', 'admin'] });
    organizationId = admin.organization.id;
    adminUser = admin.user;
    await createUser(app, {
      email: 'viewer-run-end-user@tooljet.io',
      groups: ['end-user'],
      organization: admin.organization,
    });
    await createUser(app, {
      email: 'viewer-run-builder@tooljet.io',
      groups: ['all_users', 'builder'],
      organization: admin.organization,
    });
    const outsider = await createUser(app, { email: 'viewer-run-outsider@tooljet.io', groups: ['all_users', 'admin'] });
    outsiderOrganizationId = outsider.organization.id;

    cookies = {
      admin: (await login(app, 'viewer-run-admin@tooljet.io')).tokenCookie,
      endUser: (await login(app, 'viewer-run-end-user@tooljet.io')).tokenCookie,
      builder: (await login(app, 'viewer-run-builder@tooljet.io')).tokenCookie,
      outsider: (await login(app, 'viewer-run-outsider@tooljet.io')).tokenCookie,
    };
  });

  beforeEach(() => {
    runQuery = jest
      .spyOn(DataQueriesUtilService.prototype, 'runQuery')
      .mockResolvedValue({ status: 'ok', data: [{ secret: 'SENSITIVE query result' }] } as never);
  });

  afterEach(() => jest.restoreAllMocks());

  afterAll(async () => {
    await closeTestApp(app);
  }, 60_000);

  describe('public front-end app', () => {
    let seeded: Awaited<ReturnType<typeof seedApp>>;

    beforeAll(async () => {
      seeded = await seedApp('public-app', adminUser, { isPublic: true });
    });

    it('A1: runs a released query for a signed-out visitor', async () => {
      const response = await viewerRun(seeded.releasedQuery.id);

      expect(response.statusCode).toBe(201);
      expect(response.body).toMatchObject({ status: 'ok' });
      expect(runQuery).toHaveBeenCalledTimes(1);
    });

    it('A2: answers 401 for a draft query from a signed-out visitor, without running it', async () => {
      const response = await viewerRun(seeded.draftQuery.id);

      expect(response.statusCode).toBe(401);
      expectNothingExecuted(response);
    });

    it('A3: runs a released query for a signed-in end user with no app grant', async () => {
      const response = await viewerRun(seeded.releasedQuery.id, cookies.endUser);

      expect(response.statusCode).toBe(201);
      expect(runQuery).toHaveBeenCalledTimes(1);
    });

    it('A4 (ticket #13209): answers 403 for a draft query from a signed-in end user with no app grant', async () => {
      const response = await viewerRun(seeded.draftQuery.id, cookies.endUser);

      expect(response.statusCode).toBe(403);
      expectNothingExecuted(response);
    });

    it('A4: the end user cannot reach the draft through the builder run route either', async () => {
      const response = await builderRun(seeded, seeded.draftQuery.id, cookies.endUser);

      expect(response.statusCode).toBe(403);
      expectNothingExecuted(response);
    });

    it('A5: a view-only grant does not unlock the draft on either route', async () => {
      const endUserGroup = await findEntityOrFail(GroupPermissions, { name: 'end-user', organizationId } as any);
      await grantAppPermission(app, seeded.application, endUserGroup.id, { read: true, update: false, delete: false });

      const viewer = await viewerRun(seeded.draftQuery.id, cookies.endUser);
      const builder = await builderRun(seeded, seeded.draftQuery.id, cookies.endUser);

      expect(viewer.statusCode).toBe(403);
      expect(builder.statusCode).toBe(403);
      expect(runQuery).not.toHaveBeenCalled();
    });

    it('A7: a builder with edit access gets 403 for a draft on the viewer route', async () => {
      const response = await viewerRun(seeded.draftQuery.id, cookies.admin);

      expect(response.statusCode).toBe(403);
      expectNothingExecuted(response);
    });

    it('A8: the same admin previews the draft through the builder route', async () => {
      const response = await builderRun(seeded, seeded.draftQuery.id, cookies.admin);

      expect(response.statusCode).toBe(201);
      expect(runQuery).toHaveBeenCalledTimes(1);
    });

    it('A10: a user of another workspace is refused a draft', async () => {
      const response = await viewerRun(seeded.draftQuery.id, cookies.outsider, outsiderOrganizationId);

      expect([401, 403]).toContain(response.statusCode);
      expectNothingExecuted(response);
    });

    it('A6: after a newer release, the previous release stops running and the new one starts', async () => {
      // Release the draft (V2): V1's query is now an older release, V2's query is current.
      await markVersionAsReleased(seeded.application.id, seeded.draftVersion.id);

      const older = await viewerRun(seeded.releasedQuery.id, cookies.endUser);
      const olderAnonymous = await viewerRun(seeded.releasedQuery.id);
      const current = await viewerRun(seeded.draftQuery.id, cookies.endUser);

      expect(older.statusCode).toBe(403);
      expect(olderAnonymous.statusCode).toBe(401);
      expect(current.statusCode).toBe(201);
      expect(runQuery).toHaveBeenCalledTimes(1);
    });

    it('A6: when the release is withdrawn, no query runs on the viewer route', async () => {
      await markVersionAsReleased(seeded.application.id, null as unknown as string);

      const signedIn = await viewerRun(seeded.draftQuery.id, cookies.endUser);
      const anonymous = await viewerRun(seeded.draftQuery.id);

      expect(signedIn.statusCode).toBe(403);
      expect(anonymous.statusCode).toBe(401);
      expect(runQuery).not.toHaveBeenCalled();
    });
  });

  describe('private front-end app', () => {
    let seeded: Awaited<ReturnType<typeof seedApp>>;

    beforeAll(async () => {
      seeded = await seedApp('private-app', adminUser, { isPublic: false });
    });

    it('denies an end user with no grant a released query', async () => {
      const response = await viewerRun(seeded.releasedQuery.id, cookies.endUser);

      expect(response.statusCode).toBe(403);
      expectNothingExecuted(response);
    });

    it('allows the released query once the end user is granted view access, and denies the draft', async () => {
      const endUserGroup = await findEntityOrFail(GroupPermissions, { name: 'end-user', organizationId } as any);
      await grantAppPermission(app, seeded.application, endUserGroup.id, { read: true, update: false, delete: false });

      const released = await viewerRun(seeded.releasedQuery.id, cookies.endUser);
      const draft = await viewerRun(seeded.draftQuery.id, cookies.endUser);

      expect(released.statusCode).toBe(201);
      expect(draft.statusCode).toBe(403);
      expect(runQuery).toHaveBeenCalledTimes(1);
    });

    it('A11: the next run is refused after the grant is removed', async () => {
      await getDefaultDataSource().getRepository(GroupApps).delete({ appId: seeded.application.id });

      const response = await viewerRun(seeded.releasedQuery.id, cookies.endUser);

      expect(response.statusCode).toBe(403);
      expect(runQuery).not.toHaveBeenCalled();
    });
  });

  describe('module query through a released parent app', () => {
    // A module has no end-user permissions of its own: its queries run through a released app embedding it.
    const seedModule = async (name: string, { parentPublic }: { parentPublic: boolean }) => {
      const parent = await seedApp(`${name}-parent`, adminUser, { isPublic: parentPublic });
      const moduleApp = await createApplication(app, {
        name: `${name}-module`,
        type: 'module',
        user: adminUser,
      } as any);
      await updateEntity(App, moduleApp.id, { co_relation_id: moduleApp.id } as any);
      const releasedModuleVersion = await createApplicationVersion(app, moduleApp as App & { organizationId: string });
      await markVersionAsReleased(moduleApp.id, releasedModuleVersion.id);
      const dataSource = await createDataSource(app, {
        appVersion: releasedModuleVersion,
        name: `${name}-module-ds`,
        kind: 'restapi',
      } as any);
      const releasedModuleQuery = await createDataQuery(app, {
        dataSource,
        appVersion: releasedModuleVersion,
        options: {},
      } as any);
      const draftModuleVersion = await createApplicationVersion(app, moduleApp as App & { organizationId: string });
      const draftModuleQuery = await createDataQuery(app, {
        dataSource,
        appVersion: draftModuleVersion,
        options: {},
      } as any);
      // Make "newest" and "released" unambiguous: the initial version is oldest, the released one is saved, the
      // draft is the newest.
      await getDefaultDataSource().query(
        `UPDATE app_versions SET status = NULL, created_at = now() - interval '3 hours' WHERE app_id = $1`,
        [moduleApp.id]
      );
      await getDefaultDataSource().query(
        `UPDATE app_versions SET status = 'PUBLISHED', created_at = now() - interval '2 hours' WHERE id = $1`,
        [releasedModuleVersion.id]
      );
      await getDefaultDataSource().query(
        `UPDATE app_versions SET status = 'DRAFT', created_at = now() - interval '1 hour' WHERE id = $1`,
        [draftModuleVersion.id]
      );
      // The parent's released version embeds the module, set to "latest".
      await saveEntity(Component, {
        pageId: parent.releasedVersion.homePageId,
        name: 'moduleViewer1',
        type: 'ModuleViewer',
        properties: { moduleAppId: { value: moduleApp.id }, moduleVersionId: { value: '' } },
        styles: {},
        validation: {},
      } as any);
      return { parent, moduleApp, draftModuleVersion, releasedModuleQuery, draftModuleQuery };
    };

    it('public parent: anonymous and signed-in users run the released module query, never the draft one', async () => {
      const m = await seedModule('mod-public', { parentPublic: true });

      expect((await viewerRun(m.releasedModuleQuery.id)).statusCode).toBe(201);
      expect((await viewerRun(m.releasedModuleQuery.id, cookies.endUser)).statusCode).toBe(201);
      expect((await viewerRun(m.draftModuleQuery.id)).statusCode).toBe(401);
      expect((await viewerRun(m.draftModuleQuery.id, cookies.endUser)).statusCode).toBe(403);
      expect(runQuery).toHaveBeenCalledTimes(2);
    });

    describe('which module version the viewer loads for a parent left on "latest"', () => {
      // Parents released before the release gate can embed a module with no pin. The runtime used to load the newest
      // module version for them (an unreleased draft, for end users too), while the server authorizes the released one.
      // The released-app viewer asks for the released version (`releasedOnly`), so what it loads is what it may run.
      const loadModule = (
        m: Awaited<ReturnType<typeof seedModule>>,
        query: string,
        cookie: string[] = cookies.endUser
      ) =>
        request(app.getHttpServer())
          .get(
            `/api/v2/apps/module/by-correlation/${m.moduleApp.id}/version?mode=view&parentAppId=${m.parent.application.id}${query}`
          )
          .set('tj-workspace-id', organizationId)
          .set('Cookie', cookie);
      const loadedQueryIds = (response: request.Response) => JSON.stringify(response.body);

      it('released-app viewer, blank pin: loads the released module version, not the newer draft', async () => {
        const m = await seedModule('mod-latest-released', { parentPublic: true });

        const response = await loadModule(m, '&releasedOnly=true');

        expect(response.statusCode).toBe(200);
        expect(loadedQueryIds(response)).toContain(m.releasedModuleQuery.id);
        expect(loadedQueryIds(response)).not.toContain(m.draftModuleQuery.id);
      });

      it('released-app viewer, default-branch-draft pin: also loads the released version', async () => {
        const m = await seedModule('mod-latest-sentinel', { parentPublic: true });

        const response = await loadModule(m, '&releasedOnly=true&ref=__default_branch_draft__');

        expect(response.statusCode).toBe(200);
        expect(loadedQueryIds(response)).toContain(m.releasedModuleQuery.id);
        expect(loadedQueryIds(response)).not.toContain(m.draftModuleQuery.id);
      });

      it('without releasedOnly (editor, preview, branches) the newest module version still loads', async () => {
        const m = await seedModule('mod-latest-unchanged', { parentPublic: true });

        const response = await loadModule(m, '', cookies.admin);

        expect(response.statusCode).toBe(200);
        expect(loadedQueryIds(response)).toContain(m.draftModuleQuery.id);
      });

      it('releasedOnly does not override an explicit pin', async () => {
        const m = await seedModule('mod-pinned', { parentPublic: true });
        const [{ name }] = await getDefaultDataSource().query(`SELECT name FROM app_versions WHERE id = $1`, [
          m.draftModuleVersion.id,
        ]);

        const response = await loadModule(m, `&releasedOnly=true&ref=${encodeURIComponent(name)}`, cookies.admin);

        expect(response.statusCode).toBe(200);
        expect(loadedQueryIds(response)).toContain(m.draftModuleQuery.id);
      });

      it('a module that was never released keeps its previous resolution', async () => {
        const m = await seedModule('mod-never-released', { parentPublic: true });
        await getDefaultDataSource().query(`UPDATE apps SET current_version_id = NULL WHERE id = $1`, [m.moduleApp.id]);

        const response = await loadModule(m, '&releasedOnly=true', cookies.admin);

        expect(response.statusCode).toBe(200);
        expect(loadedQueryIds(response)).toContain(m.draftModuleQuery.id);
      });
    });

    it('private parent: an end user needs view access to the parent, and still never gets the draft module query', async () => {
      const m = await seedModule('mod-private', { parentPublic: false });

      const denied = await viewerRun(m.releasedModuleQuery.id, cookies.endUser);
      expect(denied.statusCode).toBe(403);
      expect(runQuery).not.toHaveBeenCalled();

      const endUserGroup = await findEntityOrFail(GroupPermissions, { name: 'end-user', organizationId } as any);
      await grantAppPermission(app, m.parent.application, endUserGroup.id, {
        read: true,
        update: false,
        delete: false,
      });

      expect((await viewerRun(m.releasedModuleQuery.id, cookies.endUser)).statusCode).toBe(201);
      expect((await viewerRun(m.draftModuleQuery.id, cookies.endUser)).statusCode).toBe(403);
      expect((await viewerRun(m.releasedModuleQuery.id)).statusCode).toBe(401);
      expect(runQuery).toHaveBeenCalledTimes(1);
    });
  });

  describe('view-only user previewing a saved version through the builder route', () => {
    // The app viewer opens `?version=&env=` previews for users with view access and environment access, and runs
    // their queries through `:id/versions/:versionId/run/:environmentId`. Saved versions keep working for them;
    // a draft (a version still being edited) never does.
    let seeded: Awaited<ReturnType<typeof seedApp>>;
    let savedVersion: { id: string };
    let savedQuery: { id: string };
    let other: Awaited<ReturnType<typeof seedApp>>;

    const runOnVersion = (versionId: string, queryId: string, cookie: string[]) =>
      request(app.getHttpServer())
        .post(`/api/data-queries/${queryId}/versions/${versionId}/run/${seeded.environmentId}`)
        .set('tj-workspace-id', organizationId)
        .set('Cookie', cookie)
        .send({ resolvedOptions: {} });

    beforeAll(async () => {
      seeded = await seedApp('preview-app', adminUser, { isPublic: false });
      other = await seedApp('preview-other-app', adminUser, { isPublic: false });
      const dataSource = await getDefaultDataSource().query(
        `SELECT data_source_id AS id FROM data_queries WHERE id = $1`,
        [seeded.releasedQuery.id]
      );
      savedVersion = await createApplicationVersion(app, seeded.application);
      savedQuery = await createDataQuery(app, {
        dataSource: { id: dataSource[0].id },
        appVersion: savedVersion,
        options: {},
      } as any);
      await getDefaultDataSource().query(`UPDATE app_versions SET status = 'PUBLISHED' WHERE id = ANY($1::uuid[])`, [
        [seeded.releasedVersion.id, savedVersion.id],
      ]);
      await getDefaultDataSource().query(`UPDATE app_versions SET status = 'DRAFT' WHERE id = $1`, [
        seeded.draftVersion.id,
      ]);
      const endUserGroup = await findEntityOrFail(GroupPermissions, { name: 'end-user', organizationId } as any);
      await grantAppPermission(app, seeded.application, endUserGroup.id, { read: true, update: false, delete: false });
    });

    it('runs a query of a saved version that is not released yet', async () => {
      const response = await runOnVersion(savedVersion.id, savedQuery.id, cookies.endUser);

      expect(response.statusCode).toBe(201);
      expect(runQuery).toHaveBeenCalledTimes(1);
    });

    it('runs a query of the released version', async () => {
      const response = await runOnVersion(seeded.releasedVersion.id, seeded.releasedQuery.id, cookies.endUser);

      expect(response.statusCode).toBe(201);
    });

    it('is refused the draft', async () => {
      const response = await runOnVersion(seeded.draftVersion.id, seeded.draftQuery.id, cookies.endUser);

      expect(response.statusCode).toBe(403);
      expectNothingExecuted(response);
    });

    it('is refused a version whose status is not recorded', async () => {
      await getDefaultDataSource().query(`UPDATE app_versions SET status = NULL WHERE id = $1`, [savedVersion.id]);
      try {
        const response = await runOnVersion(savedVersion.id, savedQuery.id, cookies.endUser);

        expect(response.statusCode).toBe(403);
        expectNothingExecuted(response);
      } finally {
        await getDefaultDataSource().query(`UPDATE app_versions SET status = 'PUBLISHED' WHERE id = $1`, [
          savedVersion.id,
        ]);
      }
    });

    it.each([
      ['an unsaved query of the same app', () => seeded.draftQuery.id],
      ['a released query of another app', () => other.releasedQuery.id],
      ['an unsaved query of another app', () => other.draftQuery.id],
    ])('answers 404 when the version in the URL does not hold the query: %s', async (_, queryId) => {
      const response = await runOnVersion(seeded.releasedVersion.id, queryId(), cookies.endUser);

      expect(response.statusCode).toBe(404);
      expectNothingExecuted(response);
    });
  });
});
