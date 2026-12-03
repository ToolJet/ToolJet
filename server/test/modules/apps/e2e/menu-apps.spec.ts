import * as request from 'supertest';
import { INestApplication } from '@nestjs/common';
import {
  initTestApp,
  closeTestApp,
  createUser,
  login,
  createApplication,
  createApplicationVersion,
  markVersionAsReleased,
  grantAppPermission,
  createFolder,
  addAppToFolder,
  findEntityOrFail,
  updateEntity,
} from 'test-helper';
import { App } from 'src/entities/app.entity';
import { AppVersion } from 'src/entities/app_version.entity';
import { GroupPermissions } from 'src/entities/group_permissions.entity';
import { GranularPermissions } from '@entities/granular_permissions.entity';
import { AppsGroupPermissions } from '@entities/apps_group_permissions.entity';
import { ResourceType } from '@modules/group-permissions/constants';

/** @group platform */
describe('AppsController', () => {
  let app: INestApplication;
  let admin: { workspaceId: string; cookie: string[] };
  let endUser: { workspaceId: string; cookie: string[] };
  let builder: { workspaceId: string; cookie: string[] };
  let outsider: { workspaceId: string; cookie: string[] };

  const released = async (
    name: string,
    user: any,
    options: { isPublic?: boolean; slug?: string } = {}
  ): Promise<App> => {
    const application = await createApplication(app, { name, user, ...options }, false);
    const version = await createApplicationVersion(app, application);
    await markVersionAsReleased(application.id, version.id);
    return application;
  };

  beforeAll(async () => {
    ({ app } = await initTestApp());

    const adminData = await createUser(app, { email: 'menu-admin@tooljet.io', groups: ['all_users', 'admin'] });
    const organization = adminData.organization;
    await createUser(app, { email: 'menu-end-user@tooljet.io', groups: ['end-user'], organization });
    await createUser(app, { email: 'menu-builder@tooljet.io', groups: ['all_users', 'builder'], organization });
    const otherWorkspace = await createUser(app, { email: 'menu-other@tooljet.io', groups: ['all_users', 'admin'] });

    // Granted to end users: two released apps (one in a folder) and one draft.
    const beta = await released('Beta', adminData.user);
    const alpha = await released('alpha', adminData.user);
    const draft = await createApplication(app, { name: 'Draft', user: adminData.user }, false);
    await createApplicationVersion(app, draft);
    // Released, but never granted to end users.
    await released('Restricted', adminData.user);
    // Released in another workspace.
    await released('Elsewhere', otherWorkspace.user);
    // Public: anyone can open these, so they are listed even without a group grant.
    const open = await released('Open', adminData.user, { isPublic: true });
    const portal = await released('Portal', adminData.user, { isPublic: true, slug: 'menu-portal' });
    // A public draft, and a public app in another workspace: never listed here.
    const publicDraft = await createApplication(
      app,
      { name: 'Public draft', user: adminData.user, isPublic: true },
      false
    );
    await createApplicationVersion(app, publicDraft);
    await released('Elsewhere public', otherWorkspace.user, { isPublic: true });

    const endUserGroup = await findEntityOrFail(GroupPermissions, {
      name: 'end-user',
      organizationId: organization.id,
    } as any);
    for (const granted of [beta, alpha, draft]) {
      await grantAppPermission(app, granted, endUserGroup.id, { read: true, update: false, delete: false });
    }

    const internal = await createFolder(app, { name: 'Internal', organizationId: organization.id });
    await addAppToFolder(app, beta, internal);
    await addAppToFolder(app, open, internal);
    // A folder holding only a public app: an end user can open the app, but the dashboard hides
    // the folder from them, so the menu must not reveal its name either.
    const secret = await createFolder(app, { name: 'Secret', organizationId: organization.id });
    await addAppToFolder(app, portal, secret);

    admin = { workspaceId: organization.id, cookie: (await login(app, 'menu-admin@tooljet.io')).tokenCookie };
    endUser = { workspaceId: organization.id, cookie: (await login(app, 'menu-end-user@tooljet.io')).tokenCookie };
    builder = { workspaceId: organization.id, cookie: (await login(app, 'menu-builder@tooljet.io')).tokenCookie };
    outsider = {
      workspaceId: otherWorkspace.organization.id,
      cookie: (await login(app, 'menu-other@tooljet.io')).tokenCookie,
    };

    // Builders can edit every app, but released-app access is a separate environment grant.
    // Turn it off so this builder can open the apps in the editor but not as released apps.
    const builderGroup = await findEntityOrFail(GroupPermissions, {
      name: 'builder',
      organizationId: organization.id,
    } as any);
    const builderApps = await findEntityOrFail(GranularPermissions, {
      groupId: builderGroup.id,
      type: ResourceType.APP,
    } as any);
    const builderAppsPermission = await findEntityOrFail(AppsGroupPermissions, {
      granularPermissionId: builderApps.id,
    } as any);
    await updateEntity(AppsGroupPermissions, builderAppsPermission.id, { canAccessReleased: false });
  });

  afterEach(() => {
    jest.resetAllMocks();
  });

  afterAll(async () => {
    await closeTestApp(app);
  }, 60_000);

  const names = (response: { body: { apps: { name: string }[] } }) => response.body.apps.map((menuApp) => menuApp.name);

  const getMenuApps = (as: { workspaceId: string; cookie: string[] }) =>
    request(app.getHttpServer())
      .get('/api/apps/menu-apps')
      .set('tj-workspace-id', as.workspaceId)
      .set('Cookie', as.cookie);

  describe('GET /api/apps/menu-apps | List released apps for the page menu', () => {
    it('should reject a request without a session', async () => {
      await request(app.getHttpServer()).get('/api/apps/menu-apps').expect(401);
    });

    it('should return the released apps an end user can open plus the public ones, sorted by name, with their folder', async () => {
      const response = await getMenuApps(endUser).expect(200);

      expect(response.body).toEqual({
        apps: [
          { id: expect.any(String), name: 'alpha', slug: expect.any(String), folder: null },
          {
            id: expect.any(String),
            name: 'Beta',
            slug: expect.any(String),
            folder: { id: expect.any(String), name: 'Internal' },
          },
          {
            id: expect.any(String),
            name: 'Open',
            slug: expect.any(String),
            folder: { id: expect.any(String), name: 'Internal' },
          },
          { id: expect.any(String), name: 'Portal', slug: 'menu-portal', folder: null },
        ],
      });
    });

    it('should include every released app in the workspace for an admin, but no drafts or other workspaces', async () => {
      const response = await getMenuApps(admin).expect(200);

      expect(names(response)).toEqual(['alpha', 'Beta', 'Open', 'Portal', 'Restricted']);
    });

    it('should list a public app flat for a user who cannot see its folder, and in its folder for one who can', async () => {
      const folderOf = (response, name: string) => response.body.apps.find((menuApp) => menuApp.name === name).folder;

      expect(folderOf(await getMenuApps(endUser).expect(200), 'Portal')).toBeNull();
      expect(folderOf(await getMenuApps(admin).expect(200), 'Portal')).toEqual({
        id: expect.any(String),
        name: 'Secret',
      });
    });

    it('should leave out apps a builder can edit but cannot open as released apps, but keep public ones', async () => {
      const response = await getMenuApps(builder).expect(200);

      expect(names(response)).toEqual(['Open', 'Portal']);
    });
  });

  // The released app's own link: the host app's slug decides the workspace, so anonymous
  // visitors and members of other workspaces get its public apps.
  describe('GET /api/apps/menu-apps/:slug | List released apps for the page menu of a released app', () => {
    const forHost = (slug: string, as?: { workspaceId: string; cookie: string[] }) => {
      const call = request(app.getHttpServer()).get(`/api/apps/menu-apps/${slug}`);
      return as ? call.set('tj-workspace-id', as.workspaceId).set('Cookie', as.cookie) : call;
    };

    it('should give an anonymous visitor of a public app the public released apps of its workspace, without folders', async () => {
      const response = await forHost('menu-portal').expect(200);

      expect(response.body).toEqual({
        apps: [
          { id: expect.any(String), name: 'Open', slug: expect.any(String), folder: null },
          { id: expect.any(String), name: 'Portal', slug: 'menu-portal', folder: null },
        ],
      });
    });

    it('should give a signed-in member the same list as the editor', async () => {
      const response = await forHost('menu-portal', endUser).expect(200);

      expect(names(response)).toEqual(['alpha', 'Beta', 'Open', 'Portal']);
      expect(response.body.apps[1].folder).toEqual({ id: expect.any(String), name: 'Internal' });
    });

    it('should give a member of another workspace only the host workspace public apps', async () => {
      const response = await forHost('menu-portal', outsider).expect(200);

      expect(
        response.body.apps.map((menuApp: { name: string; folder: unknown }) => [menuApp.name, menuApp.folder])
      ).toEqual([
        ['Open', null],
        ['Portal', null],
      ]);
    });

    it('should refuse an anonymous visitor of an app that is not public', async () => {
      const restricted = await findEntityOrFail(AppVersion, { appName: 'Restricted' } as any);

      await forHost(restricted.slug).expect(401);
    });

    it('should return 404 for an unknown app', async () => {
      await forHost('no-such-app').expect(404);
    });
  });
});
