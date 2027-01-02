/// <reference types="jest" />
import { ImportExportResourcesService } from '@modules/import-export-resources/service';
import { AppImportExportService } from '@modules/apps/services/app-import-export.service';
import { DEFAULT_BRANCH, RequestContext, TjdbBranch } from '@modules/request-context/service';
import { User } from '@entities/user.entity';

const BRANCH = '11111111-1111-4111-8111-111111111111';
const LIBRARY_TABLE = '22222222-2222-4222-8222-222222222222';

// Which branch ToolJet Database tables are read from and written to when resources travel.
/** @group platform */
describe('ImportExportResourcesService | ToolJet Database branch', () => {
  const user = { id: 'user-1', organizationId: 'org-1' } as User;

  const setup = ({ multiBranching = true, appType = 'front-end', libraryTable = false } = {}) => {
    const scopes: (TjdbBranch | undefined)[] = [];
    const record = () => scopes.push(RequestContext.tjdbBranch);
    const service = new ImportExportResourcesService(
      {
        import: jest.fn(async () => ({ newApp: { id: 'app-1', name: 'app' } })),
        assertImportAccess: jest.fn(),
        export: jest.fn(async () => ({
          appV2: {
            id: 'app-1',
            ...(libraryTable && {
              libraryQueries: [{ drafts: [{ kind: 'tooljetdb', options: { table_id: LIBRARY_TABLE } }], versions: [] }],
            }),
          },
        })),
        replaceTooljetDbTableIds: AppImportExportService.prototype.replaceTooljetDbTableIds,
        pointTooljetDbQueriesAtCoRelationIds: AppImportExportService.prototype.pointTooljetDbQueriesAtCoRelationIds,
      } as never,
      {
        export: jest.fn(async () => (record(), { id: 'corel' })),
        bulkImport: jest.fn(async () => (record(), { tableNameMapping: {}, tooljet_database: [] })),
      } as never,
      {
        findExistingIds: jest.fn(async () => new Set<string>()),
        manager: { find: jest.fn(async () => [{ id: LIBRARY_TABLE }]) },
      } as never,
      { findOne: jest.fn(async () => ({ id: 'app-1', name: 'App', type: appType })) } as never,
      { getDetails: jest.fn(async () => ({ isMultiBranchingEnabled: multiBranching })) } as never
    );
    return { service, scopes };
  };

  const importOnto = async (service: ImportExportResourcesService, type: string) =>
    RequestContext.runWithTjdbBranch(DEFAULT_BRANCH, () =>
      service.import(
        user,
        {
          organization_id: 'org-1',
          tooljet_version: '3.21.0',
          branchId: BRANCH,
          skip_permissions_group_check: true,
          tooljet_database: [{ id: 'corel', table_name: 'orders', schema: { columns: [], foreign_keys: [] } }],
          app: [{ appName: 'app', definition: { appV2: { type } } }],
        } as never,
        false,
        true,
        false,
        { count: async () => 1 } as never
      )
    );

  const exportFrom = (service: ImportExportResourcesService, tables: { table_id: string }[]) =>
    RequestContext.runWithTjdbBranch(BRANCH, () =>
      service.export(user, {
        organization_id: 'org-1',
        app: [{ id: 'app-1' }],
        tooljet_database: tables,
      } as never)
    );

  it('should create tables on the branch the app is imported into', async () => {
    const { service, scopes } = setup();
    await importOnto(service, 'front-end');
    expect(scopes).toEqual([BRANCH]);
  });

  it('should create tables on the default branch when multi-branching is off', async () => {
    const { service, scopes } = setup({ multiBranching: false });
    await importOnto(service, 'front-end');
    expect(scopes).toEqual([DEFAULT_BRANCH]);
  });

  it("should create a workflow's tables on the default branch", async () => {
    const { service, scopes } = setup();
    await importOnto(service, 'workflow');
    expect(scopes).toEqual([DEFAULT_BRANCH]);
  });

  it("should export an app's tables from the caller's branch", async () => {
    const { service, scopes } = setup();
    await exportFrom(service, [{ table_id: 'table-1' }]);
    expect(scopes).toEqual([BRANCH]);
  });

  it("should export a workflow's tables from the default branch", async () => {
    const { service, scopes } = setup({ appType: 'workflow' });
    await exportFrom(service, [{ table_id: 'table-1' }]);
    expect(scopes).toEqual([DEFAULT_BRANCH]);
  });

  it("should export a Query Library query's tables from the default branch", async () => {
    const { service, scopes } = setup({ libraryTable: true });
    await exportFrom(service, []);
    expect(scopes).toEqual([DEFAULT_BRANCH]);
  });
});
