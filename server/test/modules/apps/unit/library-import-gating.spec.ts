/// <reference types="jest" />
/**
 * Import of a bundle without library content runs the import the library never touched: no library lock plan
 * around import(), and no extra data query read on a git pull. Bundles with library pins (anywhere in the recursive
 * bundle) keep the lock plan. The lock SQL itself runs in ee query-library/e2e/library-import-export.spec.ts.
 */
import * as locking from '@modules/query-library/locking';
import { AppImportExportService } from '@modules/apps/services/app-import-export.service';
import { DataQuery } from '@entities/data_query.entity';
import { EntityManager } from 'typeorm';
import { User } from '@entities/user.entity';

const LIB_QUERY = '00000000-0000-4000-8000-000000000001';
const LIB_VERSION = '00000000-0000-4000-8000-000000000002';
const STOP = new Error('stop here');
const user = { id: 'u1', organizationId: 'org1' } as unknown as User;

const plainApp = () => ({
  name: 'App',
  schemaDetails: { multiPages: true },
  appVersions: [{ id: 'v1' }],
  dataSources: [{ id: 'ds1', kind: 'restapi' }],
  dataQueries: [{ id: 'q1', dataSourceId: 'ds1', kind: 'restapi', options: { method: 'get' } }],
});
const pinnedApp = () => ({
  ...plainApp(),
  dataSources: [{ id: 'ds-lib', kind: 'library' }],
  dataQueries: [
    {
      id: 'q1',
      dataSourceId: 'ds-lib',
      options: { libraryQueryId: LIB_QUERY, libraryQueryVersionId: LIB_VERSION },
    },
  ],
});
const libraryQueries = [
  {
    id: LIB_QUERY,
    coRelationId: null,
    name: 'shared',
    folder: null,
    releasedVersionId: null,
    versions: [],
    drafts: [
      {
        id: LIB_VERSION,
        name: 'working',
        description: null,
        createdFromVersionId: null,
        dataSourceId: null,
        kind: 'runjs',
        options: { code: 'return 1;' },
      },
    ],
  },
];

const fakeManager = () =>
  ({
    query: jest.fn(async () => []),
    findOne: jest.fn(async () => null),
    find: jest.fn(async () => []),
  }) as unknown as EntityManager & { find: jest.Mock };

/** @group platform */
describe('AppImportExportService library import gating', () => {
  let lockSpy: jest.SpyInstance;

  beforeEach(() => {
    lockSpy = jest.spyOn(locking, 'withLibraryImportLocks');
  });
  afterEach(() => jest.restoreAllMocks());

  describe('import()', () => {
    const importer = () => {
      const svc = Object.create(AppImportExportService.prototype) as AppImportExportService;
      Object.assign(svc, {
        mapModulesForAppImport: jest.fn(async () => ({})),
        createImportedAppForUser: jest.fn(async () => ({ id: 'new-app' })),
        setupImportedAppAssociations: jest.fn(async () => ({ appVersionMapping: {} })),
        updateEntityReferencesForImportedApp: jest.fn(async () => undefined),
        restoreCodeModeApp: jest.fn(async () => ({ codeMissing: false })),
        remapCustomComponentLibraries: jest.fn(async () => undefined),
        settleImportedBuildMode: jest.fn(async () => undefined),
        // The step after the library hooks; stopping here keeps the rest of the import out of the test.
        extractImportDataFromAppParams: jest.fn(() => {
          throw STOP;
        }),
      });
      return svc;
    };

    it('import of a bundle without library content never enters withLibraryImportLocks', async () => {
      await expect(
        importer().import(user, { appV2: plainApp() }, 'App', {}, false, '', false, fakeManager())
      ).rejects.toBe(STOP);
      expect(lockSpy).not.toHaveBeenCalled();
    });

    it('a git import never enters withLibraryImportLocks for bundled library queries it ignores', async () => {
      const bundle = { appV2: { ...plainApp(), libraryQueries } };
      await expect(importer().import(user, bundle, 'App', {}, true, '', false, fakeManager())).rejects.toBe(STOP);
      expect(lockSpy).not.toHaveBeenCalled();
    });

    it('a bundle with a library pin runs inside one lock plan', async () => {
      await expect(
        importer().import(user, { appV2: pinnedApp() }, 'App', {}, false, '', false, fakeManager())
      ).rejects.toBe(STOP);
      expect(lockSpy).toHaveBeenCalledTimes(1);
    });

    it('a library pin inside a nested module locks the whole bundle up front', async () => {
      const bundle = { appV2: { ...plainApp(), modules: [{ appV2: pinnedApp() }] } };
      await expect(importer().import(user, bundle, 'App', {}, false, '', false, fakeManager())).rejects.toBe(STOP);
      expect(lockSpy).toHaveBeenCalledTimes(1);
    });

    it('a bundle carrying library queries runs inside one lock plan', async () => {
      const bundle = { appV2: { ...plainApp(), libraryQueries } };
      await expect(importer().import(user, bundle, 'App', {}, false, '', false, fakeManager())).rejects.toBe(STOP);
      expect(lockSpy).toHaveBeenCalledTimes(1);
    });
  });

  describe('setupImportedAppAssociations() on a git pull', () => {
    const associate = (appParams: Record<string, unknown>, manager: EntityManager) => {
      const svc = Object.create(AppImportExportService.prototype) as AppImportExportService;
      Object.assign(svc, {
        checkImportedAppData: jest.fn(async () => ({ errors: [], warnings: [] })),
        gitSyncConfigsUtilService: { getDetails: jest.fn(async () => ({ isEnabled: true })) },
        createAppVersionsForImportedApp: jest.fn(async () => ({
          appDefaultEnvironmentMapping: {},
          appVersionMapping: {},
        })),
        setupAppVersionAssociations: jest.fn(async (...args: unknown[]) => args[3]),
      });
      return svc.setupImportedAppAssociations(
        manager,
        { id: 'new-app', type: 'front-end' } as never,
        appParams,
        user,
        {},
        true,
        null,
        {},
        undefined,
        'branch-1',
        false,
        true
      );
    };
    const dataQueryReads = (manager: { find: jest.Mock }) =>
      manager.find.mock.calls.filter(([entity]) => entity === DataQuery);

    it('git pull association does not read data queries without library content', async () => {
      const manager = fakeManager();
      await associate(plainApp(), manager);
      expect(dataQueryReads(manager)).toHaveLength(0);
    });

    it('git pull association locks carried pins when the bundle has them', async () => {
      const manager = fakeManager();
      await associate(pinnedApp(), manager);
      expect(dataQueryReads(manager)).toHaveLength(1);
    });
  });
});
