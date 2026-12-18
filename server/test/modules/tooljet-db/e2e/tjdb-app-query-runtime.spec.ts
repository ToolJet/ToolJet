/**
 * A released app's ToolJet Database queries run in-process (PostgrestProxyService.perform), never through
 * the HTTP proxy route. Keeping that route to builders must not change what an app's end users and public
 * visitors get when the app runs its queries.
 *
 * The guards, the query run and the table lookup are real; only the HTTP call to PostgREST is mocked (CI runs
 * no PostgREST), and each test checks the request got that far, for this workspace's schema.
 *
 * @group database
 */
import { INestApplication } from '@nestjs/common';
import * as request from 'supertest';
import * as gotModule from 'got';
import {
  createAppWithDependencies,
  createUser,
  ensureAppEnvironments,
  initTestApp,
  login,
  closeTestApp,
  findEntityOrFail,
  getDefaultDataSource,
  grantAppPermission,
  resetDB,
  updateEntity,
  withRealTransactions,
} from 'test-helper';
import { App } from 'src/entities/app.entity';
import { AppVersion } from 'src/entities/app_version.entity';
import { GroupPermissions } from 'src/entities/group_permissions.entity';
import { TooljetDbTableOperationsService } from '@modules/tooljet-db/services/tooljet-db-table-operations.service';

// jest.mock('got') cannot reach this service: the test setup loads AppModule, and with it the service and its
// real got, before a spec's mocks register. The service calls got through the shared module's `default`, so a
// spy there intercepts the PostgREST request.
let mockedGot: jest.SpyInstance;

const ROW = 'visible-to-app-users';

const columns = [
  {
    column_name: 'id',
    data_type: 'serial',
    constraints_type: { is_primary_key: true, is_not_null: true, is_unique: true },
  },
  { column_name: 'label', data_type: 'character varying', constraints_type: {} },
];

describe('TooljetDb | queries of a released app', () => {
  let app: INestApplication;
  let workspaceId: string;
  let privateQueryId: string;
  let publicQueryId: string;
  let endUserCookie: string[];

  beforeAll(async () => {
    ({ app } = await initTestApp());

    // The workspace's TJDB schema and role are created on their own connection, so the seed commits for real.
    await withRealTransactions(async () => {
      const admin = await createUser(app, { email: 'tjdb-runtime-admin@tooljet.io', groups: ['admin'] });
      workspaceId = admin.organization.id;
      await createUser(app, {
        email: 'tjdb-runtime-end-user@tooljet.io',
        groups: ['end-user'],
        organization: admin.organization,
      });
      await ensureAppEnvironments(app, workspaceId);
      await app
        .get(TooljetDbTableOperationsService)
        .createTooljetDbTenantSchemaAndRole(workspaceId, getDefaultDataSource().manager);

      const { tokenCookie: adminCookie } = await login(app, 'tjdb-runtime-admin@tooljet.io');
      const created = await request
        .agent(app.getHttpServer())
        .post(`/api/tooljet-db/organizations/${workspaceId}/table`)
        .set({ Cookie: adminCookie, 'tj-workspace-id': workspaceId })
        .send({ table_name: 'runtime_rows', columns, foreign_keys: [] })
        .expect(201);
      const tableId: string = created.body.result.id;

      const releasedAppWithQuery = async (name: string, isPublic: boolean) => {
        const { application, appVersion, dataQuery } = await createAppWithDependencies(
          app,
          { ...admin.user, organizationId: workspaceId },
          {
            name,
            dsName: `${name} db`,
            dsKind: 'tooljetdb',
            queryOptions: { operation: 'list_rows', table_id: tableId },
          }
        );
        await updateEntity(AppVersion, appVersion.id, { isPublic });
        await updateEntity(App, application.id, { currentVersionId: appVersion.id });
        return { application, queryId: dataQuery.id };
      };
      const privateApp = await releasedAppWithQuery('runtime private app', false);
      privateQueryId = privateApp.queryId;
      publicQueryId = (await releasedAppWithQuery('runtime public app', true)).queryId;

      // The workspace's end users may use the private app (test seeding grants no app access by default).
      const endUsers = await findEntityOrFail(GroupPermissions, { organizationId: workspaceId, name: 'end-user' });
      await grantAppPermission(app, privateApp.application, endUsers.id, { read: true });
    });

    ({ tokenCookie: endUserCookie } = await login(app, 'tjdb-runtime-end-user@tooljet.io'));
  });

  afterAll(async () => {
    // The seed committed for real; drop it so later suites don't see this workspace.
    await withRealTransactions(async () => {
      await app.get(TooljetDbTableOperationsService).deleteTooljetDbTenantSchemaAndRole(workspaceId);
      await resetDB();
    });
    await closeTestApp(app);
  }, 60_000);

  beforeEach(() => {
    mockedGot = jest.spyOn(gotModule, 'default').mockResolvedValue({ body: [{ id: 1, label: ROW }] } as never);
  });
  afterEach(() => mockedGot.mockRestore());

  // The query reached PostgREST as a read of this workspace's schema.
  const expectPostgrestRead = () =>
    expect(mockedGot).toHaveBeenCalledWith(
      expect.any(String),
      expect.objectContaining({
        method: 'GET',
        headers: expect.objectContaining({ 'Accept-Profile': `workspace_${workspaceId}` }),
      })
    );

  const run = (queryId: string, cookie?: string[]) => {
    const req = request.agent(app.getHttpServer()).post(`/api/data-queries/${queryId}/run`);
    if (cookie) req.set({ Cookie: cookie, 'tj-workspace-id': workspaceId });
    return req.send({});
  };

  describe('POST /api/data-queries/:id/run | ToolJet Database query', () => {
    it("should return the table's rows to an end user of the app", async () => {
      const res = await run(privateQueryId, endUserCookie);

      expect(res.statusCode).toBe(201);
      expect(res.body).toMatchObject({ status: 'ok', data: [expect.objectContaining({ label: ROW })] });
      expectPostgrestRead();
    });

    it("should return the table's rows to an anonymous visitor of a public app", async () => {
      const res = await run(publicQueryId);

      expect(res.statusCode).toBe(201);
      expect(res.body).toMatchObject({ status: 'ok', data: [expect.objectContaining({ label: ROW })] });
      expectPostgrestRead();
    });
  });
});
