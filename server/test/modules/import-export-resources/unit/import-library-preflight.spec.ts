/// <reference types="jest" />
import { BadRequestException } from '@nestjs/common';
import { ImportExportResourcesService } from '@modules/import-export-resources/service';
import { AppImportExportService } from '@modules/apps/services/app-import-export.service';
import { RequestContext } from '@modules/request-context/service';
import { bundleHasLibraryContent } from '@modules/query-library/locking';
import { User } from '@entities/user.entity';

// ToolJet DB tables commit in their own transaction before the app import. A bundle the app import's library lock plan
// refuses must be refused by the preflight first, or the tables stay behind.
/** @group platform */
describe('ImportExportResourcesService.import library preflight', () => {
  const user = { id: 'user-1', organizationId: 'org-b' } as User;

  const setup = () => {
    const appImportExportService = {
      import: jest.fn().mockResolvedValue({ newApp: { id: 'app-1', name: 'app' } }),
      assertImportAccess: AppImportExportService.prototype.assertImportAccess,
    };
    const tooljetDbImportExportService = {
      bulkImport: jest.fn().mockResolvedValue({ tableNameMapping: {}, tooljet_database: [] }),
    };
    const service = new ImportExportResourcesService(
      appImportExportService as never,
      tooljetDbImportExportService as never,
      { findExistingIds: jest.fn().mockResolvedValue(new Set<string>()) } as never,
      {} as never,
      {} as never
    );
    const importBundle = (appV2: Record<string, unknown>) =>
      service.import(
        user,
        {
          organization_id: 'org-b',
          tooljet_version: '3.21.0',
          skip_permissions_group_check: true,
          tooljet_database: [{ id: 'corel-clients', table_name: 'clients', schema: { columns: [], foreign_keys: [] } }],
          app: [{ appName: 'app', definition: { appV2 } }],
        } as never,
        false,
        false,
        false,
        {} as never
      );
    return { importBundle, tooljetDbImportExportService, appImportExportService };
  };

  beforeEach(() => jest.spyOn(RequestContext, 'setLocals').mockImplementation(() => undefined));
  afterEach(() => jest.restoreAllMocks());

  it.each([
    ['an object', { libraryQueries: {} }],
    ['null', { libraryQueries: null }],
    ['a list holding a malformed entry', { libraryQueries: [{ id: 'not-a-uuid' }] }],
    ['an object inside a module', { modules: [{ appV2: { libraryQueries: {} } }] }],
  ])('refuses libraryQueries as %s before any ToolJet DB table is written', async (_name, appV2) => {
    // The lock plan treats this bundle as library content and refuses it inside the app import.
    expect(bundleHasLibraryContent({ appV2 })).toBe(true);
    const { importBundle, tooljetDbImportExportService, appImportExportService } = setup();

    const refusal = importBundle(appV2);

    await expect(refusal).rejects.toBeInstanceOf(BadRequestException);
    await expect(refusal).rejects.toThrow('Invalid named library query export');
    expect(tooljetDbImportExportService.bulkImport).not.toHaveBeenCalled();
    expect(appImportExportService.import).not.toHaveBeenCalled();
  });

  it.each([
    ['missing', {}],
    ['an empty list', { libraryQueries: [] }],
  ])('imports the tables and the app when libraryQueries is %s', async (_name, appV2) => {
    const { importBundle, tooljetDbImportExportService, appImportExportService } = setup();

    await importBundle(appV2);

    expect(tooljetDbImportExportService.bulkImport).toHaveBeenCalledTimes(1);
    expect(appImportExportService.import).toHaveBeenCalledTimes(1);
  });
});
