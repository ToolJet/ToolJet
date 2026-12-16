import * as request from 'supertest';
import { INestApplication } from '@nestjs/common';
import {
  buildTestSession,
  closeTestApp,
  createApplication,
  createApplicationVersion,
  createBuilder,
  createDataSource,
  createDataSourceOption,
  createUser,
  getAllEnvironments,
  initTestApp,
} from 'test-helper';
import { AppEnvironmentUtilService } from '@modules/app-environments/util.service';
import { DataQueriesUtilService } from '@modules/data-queries/util.service';

/** @group platform */
describe('Workspaces without the multi-environment licence run on Production', () => {
  let app: INestApplication;
  let organizationId: string;
  let cookie: string[];
  let development: { id: string };
  let production: { id: string };
  let productionApp: { id: string; slug: string };
  let productionVersion: { id: string; name: string };
  let developmentApp: { id: string };

  const asAdmin = (req: request.Test) => req.set('tj-workspace-id', organizationId).set('Cookie', cookie);

  beforeAll(async () => {
    ({ app } = await initTestApp());
    const admin = await createUser(app, { email: 'free-plan-admin@tooljet.io', groups: ['admin', 'end-user'] });
    organizationId = admin.organization.id;
    ({ tokenCookie: cookie } = await buildTestSession(admin.user, organizationId));

    const application = await createApplication(app, { name: 'Prod app', user: admin.user, slug: 'free-plan-prod' });
    [development, , production] = await getAllEnvironments(app, organizationId);
    const version = await createApplicationVersion(app, application, { currentEnvironmentId: production.id });
    productionApp = { id: application.id, slug: 'free-plan-prod' };
    productionVersion = { id: version.id, name: version.name };

    const hidden = await createApplication(app, { name: 'Dev app', user: admin.user });
    await createApplicationVersion(app, hidden, { currentEnvironmentId: development.id });
    developmentApp = { id: hidden.id };
  });

  afterAll(async () => {
    await closeTestApp(app);
  }, 60_000);

  it('should run queries with Production credentials when no environment is named', async () => {
    const application = await createApplication(app, { name: 'Query app', user: undefined });
    const environments = await getAllEnvironments(app, application.organizationId);
    const dataSource = await createDataSource(app, { application, name: 'api', kind: 'restapi' });
    await createDataSourceOption(app, {
      dataSource,
      environmentId: environments[0].id,
      options: [{ key: 'url', value: 'https://development', encrypted: false }],
    });
    await createDataSourceOption(app, {
      dataSource,
      environmentId: environments[2].id,
      options: [{ key: 'url', value: 'https://production', encrypted: false }],
    });

    const options = await app.get(AppEnvironmentUtilService).getOptions(dataSource.id, application.organizationId);

    expect(options).toMatchObject({
      environmentId: environments[2].id,
      options: { url: { value: 'https://production' } },
    });
  });

  it('should keep the real environment of the version and leave a Production draft editable', async () => {
    const response = await asAdmin(request(app.getHttpServer()).get(`/api/apps/${productionApp.id}`));

    expect(response.statusCode).toBe(200);
    expect(response.body).toMatchObject({
      editing_version: { current_environment_id: production.id },
      should_freeze_editor: false,
    });
  });

  it('should freeze a version still in Development', async () => {
    const response = await asAdmin(request(app.getHttpServer()).get(`/api/apps/${developmentApp.id}`));

    expect(response.statusCode).toBe(200);
    expect(response.body).toMatchObject({
      editing_version: { current_environment_id: development.id },
      should_freeze_editor: true,
    });
  });

  it('should allow query changes on a Production draft', async () => {
    await expect(
      app
        .get(DataQueriesUtilService)
        .validateQueryActionsAgainstEnvironment(organizationId, productionVersion.id, 'frozen')
    ).resolves.toBeUndefined();
  });

  it('should let a builder open the app in Production without restricted-preview', async () => {
    const builder = await createBuilder(app, 'free-plan-builder@tooljet.io', {
      workspace: { id: organizationId } as never,
    });

    const response = await request(app.getHttpServer())
      .get(`/api/apps/validate-private-app-access/${productionApp.slug}`)
      .query({ environment_name: 'production', version_name: productionVersion.name })
      .set('tj-workspace-id', organizationId)
      .set('Cookie', builder.cookie);

    expect(response.statusCode).toBe(200);
    expect(response.body).toMatchObject({ id: productionApp.id, versionName: productionVersion.name });
  });
});
