import { INestApplication } from '@nestjs/common';
import * as request from 'supertest';
import { randomUUID } from 'crypto';
import { App } from '@entities/app.entity';
import { FolderApp } from '@entities/folder_app.entity';
import { AppVersion } from '@entities/app_version.entity';
import { DataSource } from '@entities/data_source.entity';
import { Organization } from '@entities/organization.entity';
import { User } from '@entities/user.entity';
import { ResourceType } from '@modules/group-permissions/constants';
import { WorkspaceBranch } from '@entities/workspace_branch.entity';
import {
  closeTestApp,
  createAdmin,
  createFolder,
  createBuilder,
  createDataSourceOption,
  createEndUser,
  createGroupPermission,
  createUser,
  ensureAppEnvironments,
  getDefaultDataSource,
  grantAppPermission,
  grantFolderPermission,
  initTestApp,
  login,
  resolveOrSeedDefaultBranch,
  saveEntity,
  seedDashboardApp,
  seedDashboardDataSource,
  uniqueEmail,
  updateEntity,
} from 'test-helper';

const HEADERS = (cookie: string[], workspaceId: string) => ({ Cookie: cookie, 'tj-workspace-id': workspaceId });

/** @group platform */
describe('OrgConstantsDependentsController', () => {
  let nestApp: INestApplication;

  beforeAll(async () => {
    ({ app: nestApp } = await initTestApp());
  });

  afterAll(async () => {
    await closeTestApp(nestApp);
  }, 60_000);

  const dependents = (cookie: string[], workspaceId: string, constantId: string, query: Record<string, unknown> = {}) =>
    request(nestApp.getHttpServer())
      .get(`/api/v2/organization-constants/${constantId}/dependents`)
      .query(query)
      .set(HEADERS(cookie, workspaceId));

  async function createConstant(
    cookie: string[],
    workspaceId: string,
    environmentIds: string[],
    name: string,
    type: 'Global' | 'Secret' = 'Global'
  ): Promise<string> {
    const res = await request(nestApp.getHttpServer())
      .post('/api/organization-constants/')
      .set(HEADERS(cookie, workspaceId))
      .send({ constant_name: name, value: `${name}-value`, type, environments: environmentIds })
      .expect(201);
    return res.body.constant.id;
  }

  async function setup(prefix: string) {
    const admin = await createAdmin(nestApp, uniqueEmail(prefix));
    const organizationId = admin.workspace.id;
    const defaultBranch = await resolveOrSeedDefaultBranch(organizationId);
    const environments = (await ensureAppEnvironments(nestApp, organizationId)).sort((a, b) => a.priority - b.priority);
    const environmentIds = environments.map((e) => e.id);
    const envId = (name: string) => environments.find((e) => e.name === name).id;
    const constant = (name: string, type: 'Global' | 'Secret' = 'Global') =>
      createConstant(admin.cookie, organizationId, environmentIds, name, type);
    return { admin, organizationId, defaultBranch, environments, envId, constant };
  }

  const sql = (text: string, params: unknown[]) => getDefaultDataSource().query(text, params);

  /** Where a reference can sit inside one app version. */
  const LOCATIONS = {
    'a component property': (versionId: string, ref: string) =>
      sql(
        `INSERT INTO components (name, type, page_id, properties)
         VALUES ('Text1', 'Text', (SELECT id FROM pages WHERE app_version_id = $1 LIMIT 1), $2::json)`,
        [versionId, JSON.stringify({ text: { value: ref } })]
      ),
    'a component style': (versionId: string, ref: string) =>
      sql(
        `INSERT INTO components (name, type, page_id, styles)
         VALUES ('Text2', 'Text', (SELECT id FROM pages WHERE app_version_id = $1 LIMIT 1), $2::json)`,
        [versionId, JSON.stringify({ textColor: { value: ref } })]
      ),
    'a component general property': (versionId: string, ref: string) =>
      sql(
        `INSERT INTO components (name, type, page_id, general_properties)
         VALUES ('Text3', 'Text', (SELECT id FROM pages WHERE app_version_id = $1 LIMIT 1), $2::json)`,
        [versionId, JSON.stringify({ tooltip: { value: ref } })]
      ),
    'a page header': (versionId: string, ref: string) =>
      sql(`UPDATE pages SET page_header = $2::jsonb WHERE app_version_id = $1`, [
        versionId,
        JSON.stringify({ text: ref }),
      ]),
    'a page variable': (versionId: string, ref: string) =>
      sql(`UPDATE pages SET variables = $2::jsonb WHERE app_version_id = $1`, [versionId, JSON.stringify({ a: ref })]),
    'an event handler': (versionId: string, ref: string) =>
      sql(
        `INSERT INTO event_handlers (name, index, event, app_version_id, source_id, target)
         VALUES ('onClick', 0, $2::jsonb, $1, 'src', 'component')`,
        [versionId, JSON.stringify({ actionId: 'show-alert', message: ref })]
      ),
    'a data query': async (versionId: string, ref: string) => {
      const [{ organization_id: org }] = await sql(
        `SELECT a.organization_id FROM apps a JOIN app_versions v ON v.app_id = a.id WHERE v.id = $1`,
        [versionId]
      );
      const [source] = await sql(
        `SELECT id FROM data_sources WHERE organization_id = $1 AND kind = 'restapi' LIMIT 1`,
        [org]
      );
      const dataSourceId =
        source?.id ??
        (
          await saveEntity(DataSource, {
            name: 'rest',
            kind: 'restapi',
            type: 'default',
            scope: 'global',
            organizationId: org,
          } as unknown as DataSource)
        ).id;
      await sql(
        `INSERT INTO data_queries (name, options, data_source_id, app_version_id) VALUES ('q', $2::json, $3, $1)`,
        [versionId, JSON.stringify({ url: ref }), dataSourceId]
      );
    },
    'the app definition': (versionId: string, ref: string) =>
      sql(`UPDATE app_versions SET definition = $2::json WHERE id = $1`, [
        versionId,
        JSON.stringify({ nodes: [{ id: 'n1', data: { code: ref } }] }),
      ]),
    'the app global settings': (versionId: string, ref: string) =>
      sql(`UPDATE app_versions SET global_settings = $2::json WHERE id = $1`, [
        versionId,
        JSON.stringify({ canvasBackgroundColor: ref }),
      ]),
  } as const;
  type Location = keyof typeof LOCATIONS;

  async function seedApp(
    owner: User,
    opts: { name: string; type?: string; branchId?: string; stub?: boolean; released?: boolean },
    refs: { at?: Location; ref: string }[] = []
  ) {
    const { app, version } = await seedDashboardApp(nestApp, { user: owner, ...opts });
    if (opts.stub) await updateEntity(AppVersion, version.id, { isStub: true });
    for (const { at = 'a component property', ref } of refs) await LOCATIONS[at](version.id, ref);
    return { app, version };
  }

  /** A global data source with an option row per environment holding the given text. */
  async function seedDataSource(
    organizationId: string,
    ownerId: string,
    name: string,
    byEnvironment: { environmentId: string; text: string }[]
  ) {
    const { dataSource } = await seedDashboardDataSource(nestApp, { organizationId, name, createdBy: ownerId });
    for (const { environmentId, text } of byEnvironment) {
      await createDataSourceOption(nestApp, {
        dataSource,
        environmentId,
        options: { host: { value: text, encrypted: false } },
      });
    }
    return dataSource;
  }

  /** A workspace member who holds only constant read access, so every app grant is explicit. */
  async function restrictedMember(workspace: Organization, extra: Record<string, boolean> = {}) {
    const group = await createGroupPermission(nestApp, {
      name: `readers-${randomUUID().slice(0, 8)}`,
      organizationId: workspace.id,
      orgConstantCRUD: true,
      ...extra,
    });
    const email = uniqueEmail('restricted');
    const { user } = await createUser(nestApp, { email, groups: ['end-user', group.name], organization: workspace });
    const { tokenCookie } = await login(nestApp, email, 'password');
    return { user, group, cookie: tokenCookie };
  }

  describe('GET /api/v2/organization-constants/:id/dependents | Where a reference is found', () => {
    it.each(Object.keys(LOCATIONS) as Location[])(
      'should list an app that references the constant in %s',
      async (at) => {
        const { admin, organizationId, defaultBranch, constant } = await setup('cdep-location');
        const id = await constant('API_HOST');
        await seedApp(admin.user, { name: 'Referencing app' }, [{ at, ref: '{{constants.API_HOST}}' }]);
        await seedApp(admin.user, { name: 'Bystander app' }, [{ at, ref: '{{constants.OTHER}}' }]);

        const res = await dependents(admin.cookie, organizationId, id);

        expect(res.statusCode).toBe(200);
        expect(res.body).toMatchObject({
          resource: { id, name: 'API_HOST' },
          summary: { total: 1, unhydrated: 0 },
          page: 1,
          page_size: 50,
          items: [
            {
              id: expect.any(String),
              slug: expect.any(String),
              name: 'Referencing app',
              type: 'app',
              branch_id: defaultBranch.id,
              owner: { id: admin.user.id, name: expect.any(String) },
              has_access: true,
              in_released_version: false,
              environments: ['All'],
            },
          ],
        });
      }
    );

    it('should list an app once when the constant is used in a component, a query, a page and an event', async () => {
      const { admin, organizationId, environments, constant } = await setup('cdep-once');
      const id = await constant('API_HOST');
      const ref = '{{constants.API_HOST}}';
      await seedApp(admin.user, { name: 'Busy app' }, [
        { at: 'a component property', ref },
        { at: 'a data query', ref },
        { at: 'a page header', ref },
        { at: 'an event handler', ref },
        { at: 'a component style', ref: `${ref} ${ref}` },
      ]);

      const res = await dependents(admin.cookie, organizationId, id);

      expect(res.body).toMatchObject({
        summary: { total: 1, environments: environments.length },
        items: [{ name: 'Busy app', environments: ['All'] }],
      });
    });

    it('should find a reference with whitespace inside the braces or beside the name', async () => {
      const { admin, organizationId, constant } = await setup('cdep-whitespace');
      const id = await constant('API_HOST');
      await seedApp(admin.user, { name: 'Spaced' }, [{ ref: '{{ constants.API_HOST }}' }]);
      await seedApp(admin.user, { name: 'Tabbed' }, [{ ref: '{{\tconstants.API_HOST\n}}' }]);
      await seedApp(admin.user, { name: 'Inside text' }, [{ ref: 'https://{{constants.API_HOST}}/v1' }]);
      await seedApp(admin.user, { name: 'In an expression' }, [{ ref: "{{ 'x' + constants.API_HOST }}" }]);

      const res = await dependents(admin.cookie, organizationId, id);

      expect(res.body.items.map((i: { name: string }) => i.name)).toEqual([
        'In an expression',
        'Inside text',
        'Spaced',
        'Tabbed',
      ]);
    });

    it('should not report the accepted false negatives: a bare read and computed access', async () => {
      const { admin, organizationId, constant } = await setup('cdep-negatives');
      const id = await constant('API_HOST');
      await seedApp(admin.user, { name: 'Bare read' }, [{ ref: 'constants.API_HOST' }]);
      await seedApp(admin.user, { name: 'Computed' }, [{ ref: "{{constants['API_HOST']}}" }]);

      const res = await dependents(admin.cookie, organizationId, id);

      expect(res.body).toMatchObject({ summary: { total: 0 }, items: [] });
    });

    it('should still answer when an unrelated app holds a component with an escaped NUL', async () => {
      const { admin, organizationId, constant } = await setup('cdep-poison');
      const id = await constant('API_HOST');
      await seedApp(admin.user, { name: 'Healthy app' }, [{ ref: '{{constants.API_HOST}}' }]);
      const { version } = await seedApp(admin.user, { name: 'Unrelated app' });
      await sql(
        `INSERT INTO components (name, type, page_id, properties)
         VALUES ('poison', 'Text', (SELECT id FROM pages WHERE app_version_id = $1), $2::json)`,
        [version.id, '{"text":{"value":"a\\u0000b"}}']
      );

      const res = await dependents(admin.cookie, organizationId, id);

      expect(res.statusCode).toBe(200);
      expect(res.body).toMatchObject({ summary: { total: 1 }, items: [{ name: 'Healthy app' }] });
    });
  });

  describe('GET /api/v2/organization-constants/:id/dependents | Data sources and environments', () => {
    it('should list a data source with only the environment whose option references the constant', async () => {
      const { admin, organizationId, envId, constant } = await setup('cdep-data-source-env');
      const id = await constant('API_HOST');
      await seedDataSource(organizationId, admin.user.id, 'Orders DB', [
        { environmentId: envId('development'), text: 'localhost' },
        { environmentId: envId('staging'), text: '{{constants.API_HOST}}' },
        { environmentId: envId('production'), text: 'prod.example.com' },
      ]);

      const res = await dependents(admin.cookie, organizationId, id);

      expect(res.statusCode).toBe(200);
      expect(res.body).toMatchObject({
        summary: { total: 1, environments: 1 },
        items: [
          {
            name: 'Orders DB',
            type: 'data_source',
            owner: { id: admin.user.id },
            has_access: true,
            in_released_version: false,
            environments: ['staging'],
          },
        ],
      });
    });

    it('should list every environment of a data source that references the constant in several', async () => {
      const { admin, organizationId, envId, constant } = await setup('cdep-data-source-envs');
      const id = await constant('API_HOST');
      await seedDataSource(organizationId, admin.user.id, 'Orders DB', [
        { environmentId: envId('production'), text: '{{constants.API_HOST}}' },
        { environmentId: envId('development'), text: '{{constants.API_HOST}}' },
      ]);

      const res = await dependents(admin.cookie, organizationId, id);

      expect(res.body.items).toMatchObject([{ environments: ['development', 'production'] }]);
      expect(res.body.summary.environments).toBe(2);
    });

    it('should not list an environment of another workspace that an option row points at', async () => {
      const { admin, organizationId, envId, constant } = await setup('cdep-data-source-foreign-env');
      const other = await createAdmin(nestApp, uniqueEmail('cdep-data-source-foreign-env-other'));
      const foreignEnvironments = await ensureAppEnvironments(nestApp, other.workspace.id);
      const foreignProduction = foreignEnvironments.find((e) => e.name === 'production').id;
      const id = await constant('API_HOST');
      await seedDataSource(organizationId, admin.user.id, 'Orders DB', [
        { environmentId: envId('development'), text: '{{constants.API_HOST}}' },
        { environmentId: foreignProduction, text: '{{constants.API_HOST}}' },
      ]);

      const res = await dependents(admin.cookie, organizationId, id);

      expect(res.body.items).toMatchObject([{ name: 'Orders DB', environments: ['development'] }]);
      expect(res.body.summary.environments).toBe(1);
    });

    it('should read a reference kept beside an encrypted option', async () => {
      const { admin, organizationId, envId, constant } = await setup('cdep-data-source-encrypted');
      const id = await constant('DB_PASSWORD', 'Secret');
      const { dataSource } = await seedDashboardDataSource(nestApp, {
        organizationId,
        name: 'Orders DB',
        createdBy: admin.user.id,
      });
      await createDataSourceOption(nestApp, {
        dataSource,
        environmentId: envId('development'),
        options: {
          password: { credential_id: randomUUID(), encrypted: true, workspace_constant: '{{secrets.DB_PASSWORD}}' },
        },
      });

      const res = await dependents(admin.cookie, organizationId, id);

      expect(res.body).toMatchObject({
        summary: { total: 1 },
        items: [{ name: 'Orders DB', environments: ['development'] }],
      });
    });

    it('should list apps and data sources together, sorted by name, and filter by type', async () => {
      const { admin, organizationId, envId, constant } = await setup('cdep-mixed');
      const id = await constant('API_HOST');
      await seedApp(admin.user, { name: 'B app' }, [{ ref: '{{constants.API_HOST}}' }]);
      await seedDataSource(organizationId, admin.user.id, 'A data source', [
        { environmentId: envId('development'), text: '{{constants.API_HOST}}' },
      ]);

      const all = await dependents(admin.cookie, organizationId, id);
      const onlySources = await dependents(admin.cookie, organizationId, id, { type: 'data_source' });
      const onlyApps = await dependents(admin.cookie, organizationId, id, { type: 'app' });

      expect(all.body).toMatchObject({
        summary: { total: 2 },
        items: [
          { name: 'A data source', type: 'data_source' },
          { name: 'B app', type: 'app' },
        ],
      });
      expect(onlySources.body).toMatchObject({ summary: { total: 1 }, items: [{ name: 'A data source' }] });
      expect(onlyApps.body).toMatchObject({ summary: { total: 1 }, items: [{ name: 'B app' }] });
    });
  });

  describe('GET /api/v2/organization-constants/:id/dependents | Matching by name and type', () => {
    it('should not return apps that use only a constant whose name extends this one', async () => {
      const { admin, organizationId, constant } = await setup('cdep-prefix');
      const api = await constant('API');
      await constant('API_URL');
      await seedApp(admin.user, { name: 'Uses API_URL' }, [{ ref: '{{constants.API_URL}}' }]);
      await seedApp(admin.user, { name: 'Uses API' }, [{ ref: '{{ constants.API }}' }]);
      await seedApp(admin.user, { name: 'Uses API2' }, [{ ref: '{{constants.API2}}' }]);

      const res = await dependents(admin.cookie, organizationId, api);

      expect(res.body).toMatchObject({ summary: { total: 1 }, items: [{ name: 'Uses API' }] });
    });

    it('should find a reference that is part of a larger expression, and agree with the list count', async () => {
      const { admin, organizationId, envId, constant } = await setup('cdep-expression');
      const base = await constant('BASE');
      await seedApp(admin.user, { name: 'Concatenates' }, [{ ref: "{{ constants.BASE + '/v1' }}" }]);
      await seedApp(admin.user, { name: 'Calls a method' }, [{ ref: '{{ constants.BASE.trim() }}' }]);

      const res = await dependents(admin.cookie, organizationId, base);
      const list = await request(nestApp.getHttpServer())
        .get('/api/v2/organization-constants')
        .query({ environment_id: envId('development'), type: 'Global' })
        .set(HEADERS(admin.cookie, organizationId))
        .expect(200);

      expect(res.body.items.map((i: { name: string }) => i.name)).toEqual(['Calls a method', 'Concatenates']);
      expect(list.body.items.find((r: { id: string }) => r.id === base).used_in_count).toBe(2);
    });

    it('should resolve a Global and a Secret with the same name by their prefix', async () => {
      const { admin, organizationId, constant } = await setup('cdep-same-name');
      const global = await constant('TOKEN', 'Global');
      const secret = await constant('TOKEN', 'Secret');
      await seedApp(admin.user, { name: 'Reads the global' }, [{ ref: '{{constants.TOKEN}}' }]);
      await seedApp(admin.user, { name: 'Reads the secret' }, [{ ref: '{{secrets.TOKEN}}' }]);

      const forGlobal = await dependents(admin.cookie, organizationId, global);
      const forSecret = await dependents(admin.cookie, organizationId, secret);

      expect(forGlobal.body).toMatchObject({ summary: { total: 1 }, items: [{ name: 'Reads the global' }] });
      expect(forSecret.body).toMatchObject({ summary: { total: 1 }, items: [{ name: 'Reads the secret' }] });
    });

    it('should match the name case-sensitively', async () => {
      const { admin, organizationId, constant } = await setup('cdep-case');
      const id = await constant('API_HOST');
      await seedApp(admin.user, { name: 'Lower case' }, [{ ref: '{{constants.api_host}}' }]);

      const res = await dependents(admin.cookie, organizationId, id);

      expect(res.body.summary.total).toBe(0);
    });
  });

  describe('GET /api/v2/organization-constants/:id/dependents | Modules, workflows and git-sync stubs', () => {
    it('should list a module and a workflow with their types', async () => {
      const { admin, organizationId, constant } = await setup('cdep-types');
      const id = await constant('API_HOST');
      const ref = '{{constants.API_HOST}}';
      await seedApp(admin.user, { name: 'An app' }, [{ ref }]);
      await seedApp(admin.user, { name: 'A module', type: 'module' }, [{ ref }]);
      await seedApp(admin.user, { name: 'A workflow', type: 'workflow' }, [{ at: 'the app definition', ref }]);

      const all = await dependents(admin.cookie, organizationId, id);
      const workflows = await dependents(admin.cookie, organizationId, id, { type: 'workflow' });

      expect(all.body).toMatchObject({
        summary: { total: 3 },
        items: [
          { name: 'A module', type: 'module', environments: ['All'] },
          { name: 'A workflow', type: 'workflow', environments: ['All'] },
          { name: 'An app', type: 'app', environments: ['All'] },
        ],
      });
      expect(workflows.body).toMatchObject({ summary: { total: 1 }, items: [{ name: 'A workflow' }] });
    });

    it('should count a git-sync stub as unhydrated without listing it', async () => {
      const { admin, organizationId, constant } = await setup('cdep-stub');
      const id = await constant('API_HOST');
      await seedApp(admin.user, { name: 'Hydrated' }, [{ ref: '{{constants.API_HOST}}' }]);
      await seedApp(admin.user, { name: 'Not pulled yet', stub: true }, [{ ref: '{{constants.API_HOST}}' }]);

      const res = await dependents(admin.cookie, organizationId, id);

      expect(res.body).toMatchObject({ summary: { total: 1, unhydrated: 1 }, items: [{ name: 'Hydrated' }] });
    });

    it('should count unhydrated apps once per app within the branch scope and workspace', async () => {
      const { admin, organizationId, constant } = await setup('cdep-stub-scope');
      const id = await constant('API_HOST');
      const feature = await saveEntity(WorkspaceBranch, {
        organizationId,
        name: 'feature-stubs',
        isDefault: false,
      } as WorkspaceBranch);
      await seedApp(admin.user, { name: 'Default stub', stub: true });
      await seedApp(admin.user, { name: 'Feature stub', stub: true, branchId: feature.id });
      const other = await createAdmin(nestApp, uniqueEmail('cdep-stub-other'));
      await seedApp(other.user, { name: 'Foreign stub', stub: true });

      const onDefault = await dependents(admin.cookie, organizationId, id);
      const onFeature = await dependents(admin.cookie, organizationId, id, { branch_id: feature.id });
      const everywhere = await dependents(admin.cookie, organizationId, id, { scope: 'all' });

      expect(onDefault.body.summary.unhydrated).toBe(1);
      expect(onFeature.body.summary.unhydrated).toBe(1);
      expect(everywhere.body.summary.unhydrated).toBe(2);
    });
  });

  describe('GET /api/v2/organization-constants/:id/dependents | Branch and release scope', () => {
    it('should list a feature-branch-only use only for that branch, and under scope=all', async () => {
      const { admin, organizationId, defaultBranch, constant } = await setup('cdep-branch');
      const id = await constant('API_HOST');
      const feature = await saveEntity(WorkspaceBranch, {
        organizationId,
        name: 'feature-x',
        isDefault: false,
      } as WorkspaceBranch);
      await seedApp(admin.user, { name: 'Default only' }, [{ ref: '{{constants.API_HOST}}' }]);
      await seedApp(admin.user, { name: 'Feature only', branchId: feature.id }, [{ ref: '{{constants.API_HOST}}' }]);

      const onDefault = await dependents(admin.cookie, organizationId, id);
      const onFeature = await dependents(admin.cookie, organizationId, id, { branch_id: feature.id });
      const all = await dependents(admin.cookie, organizationId, id, { scope: 'all' });

      expect(onDefault.body.items).toMatchObject([{ name: 'Default only', branch_id: defaultBranch.id }]);
      expect(onFeature.body.items).toMatchObject([{ name: 'Feature only', branch_id: feature.id }]);
      expect(all.body.items).toMatchObject([
        { name: 'Default only', branch_id: defaultBranch.id },
        { name: 'Feature only', branch_id: feature.id },
      ]);
    });

    it('should flag in_released_version only for the app whose current version references the constant', async () => {
      const { admin, organizationId, constant } = await setup('cdep-released');
      const id = await constant('API_HOST');
      await seedApp(admin.user, { name: 'Released', released: true }, [{ ref: '{{constants.API_HOST}}' }]);
      await seedApp(admin.user, { name: 'Draft only' }, [{ ref: '{{constants.API_HOST}}' }]);
      // its current version is a different, empty version: the draft that references the constant is not released
      const { app: moved } = await seedApp(admin.user, { name: 'Released elsewhere' }, [
        { ref: '{{constants.API_HOST}}' },
      ]);
      const released = await seedDashboardApp(nestApp, { user: admin.user, name: 'Empty released version' });
      await updateEntity(App, moved.id, { currentVersionId: released.version.id });

      const res = await dependents(admin.cookie, organizationId, id);

      const byName = Object.fromEntries(
        res.body.items.map((i: { name: string; in_released_version: boolean }) => [i.name, i.in_released_version])
      );
      expect(byName).toEqual({ Released: true, 'Draft only': false, 'Released elsewhere': false });
    });
  });

  describe('GET /api/v2/organization-constants/:id/dependents | Tenant and access', () => {
    it('should never list an app or data source of another workspace', async () => {
      const { admin, organizationId, constant } = await setup('cdep-tenant');
      const id = await constant('API_HOST');
      const other = await setup('cdep-tenant-other');
      await other.constant('API_HOST');
      await seedApp(other.admin.user, { name: 'Foreign app' }, [{ ref: '{{constants.API_HOST}}' }]);
      await seedDataSource(other.organizationId, other.admin.user.id, 'Foreign DB', [
        { environmentId: other.envId('development'), text: '{{constants.API_HOST}}' },
      ]);
      await seedApp(admin.user, { name: 'Own app' }, [{ ref: '{{constants.API_HOST}}' }]);

      const res = await dependents(admin.cookie, organizationId, id);
      const everywhere = await dependents(admin.cookie, organizationId, id, { scope: 'all' });

      expect(res.body).toMatchObject({ summary: { total: 1 }, items: [{ name: 'Own app' }] });
      expect(everywhere.body).toMatchObject({ summary: { total: 1 }, items: [{ name: 'Own app' }] });
    });

    it('should answer 404 for a constant of another workspace', async () => {
      const { admin, organizationId } = await setup('cdep-foreign-constant');
      const other = await setup('cdep-foreign-constant-other');
      const foreign = await other.constant('API_HOST');

      const res = await dependents(admin.cookie, organizationId, foreign);

      expect(res.statusCode).toBe(404);
    });

    it('should use the folder grant on the branch of each dependent', async () => {
      const { admin, organizationId, defaultBranch, constant } = await setup('cdep-branch-folder');
      const id = await constant('API_HOST');
      const member = await restrictedMember(admin.workspace);
      const feature = await saveEntity(WorkspaceBranch, { organizationId, name: 'feature-access', isDefault: false });
      const { app: openable } = await seedApp(admin.user, { name: 'Openable', branchId: feature.id }, [
        { ref: '{{constants.API_HOST}}' },
      ]);
      const { app: locked } = await seedApp(admin.user, { name: 'Locked', branchId: feature.id }, [
        { ref: '{{constants.API_HOST}}' },
      ]);
      const folder = await createFolder(nestApp, { name: 'Shared', organizationId });
      await saveEntity(FolderApp, { appId: openable.id, folderId: folder.id, branchId: feature.id });
      await saveEntity(FolderApp, { appId: locked.id, folderId: folder.id, branchId: defaultBranch.id });
      await grantFolderPermission(nestApp, member.group.id, ResourceType.FOLDER, {
        folderId: folder.id,
        canEditApps: true,
      });

      const res = await dependents(member.cookie, organizationId, id, { scope: 'all' });
      expect(res.statusCode).toBe(200);
      expect(res.body).toMatchObject({
        summary: { total: 2 },
        items: [
          { name: 'Locked', branch_id: feature.id, has_access: false },
          { name: 'Openable', branch_id: feature.id, has_access: true },
        ],
      });
    });

    it('should return a row the caller cannot open with its name, owner, type and has_access=false', async () => {
      const { admin, organizationId, constant } = await setup('cdep-noaccess');
      const id = await constant('API_HOST');
      const member = await restrictedMember(admin.workspace);
      const { app: granted } = await seedApp(admin.user, { name: 'A granted app' }, [
        { ref: '{{constants.API_HOST}}' },
      ]);
      await seedApp(admin.user, { name: 'B hidden app' }, [{ ref: '{{constants.API_HOST}}' }]);
      await grantAppPermission(nestApp, granted, member.group.id, { update: true, read: true });

      const res = await dependents(member.cookie, organizationId, id);

      expect(res.statusCode).toBe(200);
      expect(res.body).toMatchObject({
        summary: { total: 2 },
        items: [
          { name: 'A granted app', has_access: true },
          {
            name: 'B hidden app',
            type: 'app',
            has_access: false,
            owner: { id: admin.user.id, name: expect.any(String) },
          },
        ],
      });
    });

    it('should set has_access for a data source from the data source edit ability', async () => {
      const { admin, organizationId, envId, constant } = await setup('cdep-data-source-access');
      const id = await constant('API_HOST');
      await seedDataSource(organizationId, admin.user.id, 'Orders DB', [
        { environmentId: envId('development'), text: '{{constants.API_HOST}}' },
      ]);
      const plain = await restrictedMember(admin.workspace);
      const creator = await restrictedMember(admin.workspace, { dataSourceCreate: true });

      const without = await dependents(plain.cookie, organizationId, id);
      const withCreate = await dependents(creator.cookie, organizationId, id);

      expect(without.body.items).toMatchObject([{ name: 'Orders DB', has_access: false }]);
      expect(withCreate.body.items).toMatchObject([{ name: 'Orders DB', has_access: true }]);
    });

    it('should answer 200 for a default builder, who can also list constants', async () => {
      const { admin, organizationId, environments, constant } = await setup('cdep-builder');
      const id = await constant('API_HOST');
      const builder = await createBuilder(nestApp, uniqueEmail('cdep-builder'), { workspace: admin.workspace });

      const onList = await request(nestApp.getHttpServer())
        .get('/api/v2/organization-constants')
        .query({ environment_id: environments[0].id, type: 'Global' })
        .set(HEADERS(builder.cookie, organizationId));
      const res = await dependents(builder.cookie, organizationId, id);

      expect(onList.statusCode).toBe(200);
      expect(res.statusCode).toBe(200);
    });

    it('should answer 403 for an end user without constant access', async () => {
      const { admin, organizationId, constant } = await setup('cdep-enduser');
      const id = await constant('API_HOST');
      const endUser = await createEndUser(nestApp, uniqueEmail('cdep-end'), { workspace: admin.workspace });

      const res = await dependents(endUser.cookie, organizationId, id);

      expect(res.statusCode).toBe(403);
    });

    it('should answer 401 without a session', async () => {
      const { organizationId, constant } = await setup('cdep-anon');
      const id = await constant('API_HOST');

      const res = await request(nestApp.getHttpServer())
        .get(`/api/v2/organization-constants/${id}/dependents`)
        .set('tj-workspace-id', organizationId);

      expect(res.statusCode).toBe(401);
    });
  });

  describe('GET /api/v2/organization-constants/:id/dependents | Request validation and paging', () => {
    it('should answer 404 for an unknown constant id', async () => {
      const { admin, organizationId } = await setup('cdep-unknown');

      const res = await dependents(admin.cookie, organizationId, randomUUID());

      expect(res.statusCode).toBe(404);
    });

    it('should answer 400 without SQL text for a malformed constant id', async () => {
      const { admin, organizationId } = await setup('cdep-malformed');

      const res = await dependents(admin.cookie, organizationId, "x'; DROP TABLE apps; --");

      expect(res.statusCode).toBe(400);
      expect(res.body.message).not.toMatch(/select|syntax|22P02|relation/i);
    });

    it.each([
      ['an unknown type', { type: 'folder' }],
      ['a page_size above 50', { page_size: 51 }],
      ['a page above 100000', { page: 100001 }],
      ['a page below 1', { page: 0 }],
      ['a branch id that is not a uuid', { branch_id: 'main' }],
      ['an unknown scope', { scope: 'some' }],
    ])('should answer 400 for %s', async (_label, query) => {
      const { admin, organizationId, constant } = await setup('cdep-validation');
      const id = await constant('API_HOST');

      const res = await dependents(admin.cookie, organizationId, id, query);

      expect(res.statusCode).toBe(400);
    });

    it('should answer 400 for a branch of another workspace and 404 for a branch that does not exist', async () => {
      const { admin, organizationId, constant } = await setup('cdep-foreign-branch');
      const id = await constant('API_HOST');
      const other = await setup('cdep-foreign-branch-other');

      const foreign = await dependents(admin.cookie, organizationId, id, { branch_id: other.defaultBranch.id });
      const unknown = await dependents(admin.cookie, organizationId, id, { branch_id: randomUUID() });

      expect(foreign.statusCode).toBe(400);
      expect(unknown.statusCode).toBe(404);
    });

    it('should return an empty list for an unused constant', async () => {
      const { admin, organizationId, constant } = await setup('cdep-empty');
      const id = await constant('API_HOST');

      const res = await dependents(admin.cookie, organizationId, id);

      expect(res.statusCode).toBe(200);
      expect(res.body).toMatchObject({
        summary: { total: 0, environments: 0, unhydrated: 0 },
        items: [],
        page: 1,
        page_size: 50,
      });
    });

    it('should page by name then id with the full total', async () => {
      const { admin, organizationId, constant } = await setup('cdep-paging');
      const id = await constant('API_HOST');
      for (let i = 0; i < 5; i++) {
        await seedApp(admin.user, { name: `App ${i}` }, [{ ref: '{{constants.API_HOST}}' }]);
      }

      const res = await dependents(admin.cookie, organizationId, id, { page: 2, page_size: 2 });

      expect(res.body).toMatchObject({
        summary: { total: 5 },
        page: 2,
        page_size: 2,
        items: [{ name: 'App 2' }, { name: 'App 3' }],
      });
    });

    it('should filter by search text, matching wildcard characters literally', async () => {
      const { admin, organizationId, constant } = await setup('cdep-search');
      const id = await constant('API_HOST');
      for (const name of ['Billing', 'a%b', 'axb']) {
        await seedApp(admin.user, { name }, [{ ref: '{{constants.API_HOST}}' }]);
      }

      const byText = await dependents(admin.cookie, organizationId, id, { search: 'bill' });
      const byPercent = await dependents(admin.cookie, organizationId, id, { search: '%' });

      expect(byText.body.items).toMatchObject([{ name: 'Billing' }]);
      expect(byPercent.body.items).toMatchObject([{ name: 'a%b' }]);
    });

    it('should not expose fields outside the contract', async () => {
      const { admin, organizationId, constant } = await setup('cdep-strict');
      const id = await constant('API_HOST');
      await seedApp(admin.user, { name: 'An app' }, [{ ref: '{{constants.API_HOST}}' }]);

      const res = await dependents(admin.cookie, organizationId, id);

      expect(Object.keys(res.body).sort()).toEqual(['items', 'page', 'page_size', 'resource', 'summary']);
      expect(Object.keys(res.body.summary).sort()).toEqual(['environments', 'total', 'unhydrated']);
      expect(Object.keys(res.body.items[0]).sort()).toEqual([
        'branch_id',
        'environments',
        'has_access',
        'id',
        'in_released_version',
        'name',
        'owner',
        'slug',
        'type',
      ]);
    });
  });
});
