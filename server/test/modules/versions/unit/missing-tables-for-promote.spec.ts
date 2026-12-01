import { VersionService } from '@modules/versions/service';
import { APP_TYPES } from '@modules/apps/constants';

jest.mock('@helpers/database.helper', () => ({
  ...jest.requireActual('@helpers/database.helper'),
  dbTransactionWrap: (fn: (manager: unknown) => unknown) => fn({ findOne: mockFindOne }),
}));

const mockFindOne = jest.fn();

const DEV = { id: 'env-dev', priority: 1 };
const STAGING = { id: 'env-staging', name: 'staging', priority: 2 };

const table = (id: string, name: string) => ({
  table: { id, tableName: name },
  neededByApp: true,
  dependsOn: [],
  cycleWith: [],
});

// The promote dialog asks, before anything moves, what promoting an app takes along: the tables the app reads, and
// the modules it embeds with the tables those modules read. A module that cannot move stops the promote there.
describe('VersionService.missingTablesForPromote', () => {
  const app = { id: 'app-1', type: APP_TYPES.FRONT_END, appVersions: [{ id: 'v-app', currentEnvironmentId: DEV.id }] };
  const user = { id: 'u-1', organizationId: 'org-1' };
  const module1 = {
    appId: 'm-1',
    name: 'invoice-module',
    versionId: 'mv-1',
    versionName: 'v1',
    currentEnvironmentId: DEV.id,
  };

  const build = (modules: { promotable: unknown[]; blocked: unknown[] } | Error) => {
    mockFindOne
      .mockReset()
      .mockImplementation(async (_entity: unknown, options: { where: { id?: string } }) =>
        options.where.id ? DEV : STAGING
      );
    const service = Object.create(VersionService.prototype) as any;
    service.versionsUtilService = {
      findTablesMissingInEnvironment: jest.fn(async (appId: string) => ({
        promotable: appId === 'app-1' ? [table('t-app', 'expenses')] : [table('t-mod', 'invoices')],
      })),
    };
    service.modulesToPromoteWithApp =
      modules instanceof Error ? jest.fn().mockRejectedValue(modules) : jest.fn().mockResolvedValue(modules);
    return service;
  };

  it('lists the modules that move with the app, each with its own missing tables', async () => {
    const result = await build({ promotable: [module1], blocked: [] }).missingTablesForPromote(app, user);
    expect(result.tables).toMatchObject([{ id: 't-app', name: 'expenses' }]);
    expect(result.modules).toEqual([
      {
        id: 'm-1',
        name: 'invoice-module',
        version_id: 'mv-1',
        version_name: 'v1',
        tables: [expect.objectContaining({ id: 't-mod', name: 'invoices' })],
      },
    ]);
    expect(result.blocked_modules).toEqual([]);
  });

  it('passes on the modules that cannot move, with what to do about them', async () => {
    const blocked = [
      { name: 'invoice-module', reason: 'Module "invoice-module" version "v1" is not saved. Save it first.' },
    ];
    const result = await build({ promotable: [], blocked }).missingTablesForPromote(app, user);
    expect(result.modules).toEqual([]);
    expect(result.blocked_modules).toEqual(blocked);
  });

  it('still lists the tables when the modules cannot be looked up', async () => {
    const result = await build(new Error('resolver down')).missingTablesForPromote(app, user);
    expect(result.tables).toMatchObject([{ id: 't-app', name: 'expenses' }]);
    expect(result.modules).toEqual([]);
    expect(result.blocked_modules).toEqual([]);
  });

  it('has no modules to promote in the community edition', async () => {
    const service = build({ promotable: [module1], blocked: [] });
    delete service.modulesToPromoteWithApp;
    const result = await service.missingTablesForPromote(app, user);
    expect(result.modules).toEqual([]);
    expect(result.blocked_modules).toEqual([]);
  });
});
