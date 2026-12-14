/**
 * @group platform
 *
 * The app lookup behind serving a public app's page sandboxed (src/helpers/bootstrap.helper.ts `viewerIsolationDeps`),
 * against a real database. Every page load of an app runs it, so it reads only the app's workspace and public flag,
 * the way the session check does, without loading the whole app.
 */
import { INestApplication } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import {
  closeTestApp,
  createAdmin,
  createApplication,
  createApplicationVersion,
  getDefaultDataSource,
  initTestApp,
  updateEntity,
} from 'test-helper';
import { App } from 'src/entities/app.entity';
import { AppVersion } from 'src/entities/app_version.entity';
import { AppsSubscriber } from '@modules/apps/subscribers/apps.subscriber';
import { GitSyncConfigsUtilService } from '@modules/git-sync-configs/util.service';
import { viewerIsolationDeps } from '@helpers/bootstrap.helper';
import { ViewerIsolationDeps } from '@helpers/viewer-isolation.helper';

describe('viewerIsolationDeps', () => {
  const slug = 'viewer-isolation-lookup';
  let app: INestApplication;
  let findApp: ViewerIsolationDeps['findApp'];
  let publicApp: App;
  let version: AppVersion;
  let loadsWholeApp: jest.SpyInstance;

  beforeAll(async () => {
    ({ app } = await initTestApp());
    ({ findApp } = viewerIsolationDeps(app, app.get(ConfigService).get<string>('SECRET_KEY_BASE')));
    const admin = await createAdmin(app, 'viewer-isolation-lookup@tooljet.io');
    publicApp = await createApplication(app, { name: 'public app', user: admin.user, isPublic: true, slug });
    version = await createApplicationVersion(app, publicApp, { name: 'v1' });
    await updateEntity(AppVersion, version.id, { slug, isPublic: true });
  });

  beforeEach(() => {
    // Loading the whole app runs this for each app loaded (AppsSubscriber.afterLoad)
    const subscriber = getDefaultDataSource().subscribers.find((s) => s instanceof AppsSubscriber) as unknown as {
      gitSyncConfigsUtilService: GitSyncConfigsUtilService;
    };
    loadsWholeApp = jest.spyOn(subscriber.gitSyncConfigsUtilService, 'getDetails');
  });

  afterEach(() => {
    loadsWholeApp.mockRestore();
  });

  afterAll(async () => {
    await closeTestApp(app);
  }, 60000);

  it("should read the app's workspace and public flag without loading the whole app", async () => {
    expect(await findApp(slug)).toMatchObject({ isPublic: true, organizationId: publicApp.organizationId });
    expect(loadsWholeApp).not.toHaveBeenCalled();
  });

  it("should take the version's public flag over the app's, as the viewer does", async () => {
    await updateEntity(AppVersion, version.id, { isPublic: false });
    expect(await findApp(slug)).toMatchObject({ isPublic: false });
    await updateEntity(AppVersion, version.id, { isPublic: true });
  });

  it('should find nothing public for an unknown slug', async () => {
    expect((await findApp('no-such-app'))?.isPublic).toBeFalsy();
  });
});
