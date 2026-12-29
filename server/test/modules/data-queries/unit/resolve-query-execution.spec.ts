/** @group platform */
import { Test } from '@nestjs/testing';
import { ConfigService } from '@nestjs/config';
import { DataQueriesUtilService } from '../../../../src/modules/data-queries/util.service';
import { VersionRepository } from '../../../../src/modules/versions/repository';
import { AppEnvironmentUtilService } from '../../../../src/modules/app-environments/util.service';
import { DataSourcesUtilService } from '../../../../src/modules/data-sources/util.service';
import { PluginsServiceSelector } from '../../../../src/modules/data-sources/services/plugin-selector.service';

describe('DataQueriesUtilService.resolveQueryExecution', () => {
  let getOptions: jest.Mock;
  let parseSourceOptions: jest.Mock;
  let getService: jest.Mock;
  let plugin: { run: jest.Mock; subscribe: jest.Mock };
  let util: DataQueriesUtilService;

  beforeEach(async () => {
    getOptions = jest
      .fn()
      .mockResolvedValue({ id: 'dso-1', environmentId: 'env-1', options: { raw: true }, updatedAt: 'u' });
    parseSourceOptions = jest.fn().mockResolvedValue({ brokers: 'b:9092' });
    plugin = { run: jest.fn(), subscribe: jest.fn() };
    getService = jest.fn().mockResolvedValue(plugin);
    const moduleRef = await Test.createTestingModule({
      providers: [
        DataQueriesUtilService,
        { provide: ConfigService, useValue: { get: jest.fn() } },
        { provide: VersionRepository, useValue: {} },
        { provide: AppEnvironmentUtilService, useValue: { getOptions } },
        { provide: DataSourcesUtilService, useValue: { parseSourceOptions } },
        { provide: PluginsServiceSelector, useValue: { getService } },
      ],
    }).compile();
    util = moduleRef.get(DataQueriesUtilService);
    jest.spyOn(util, 'parseQueryOptions').mockResolvedValue({ topic: 'orders' });
  });

  it('resolves branch-aware options, parsed source and query options, and the plugin service', async () => {
    const dataQuery = {
      options: { topic: '{{x}}' },
      dataSource: { id: 'ds-1', kind: 'kafka', pluginId: null },
      appVersion: { branchId: 'br-1', isPublic: false, appName: 'A' },
    };
    const app = { organizationId: 'org-1' } as any;
    const result = await util.resolveQueryExecution(
      { organizationId: 'org-1' } as any,
      dataQuery,
      { x: 'orders' },
      'env-1',
      app
    );

    expect(getOptions).toHaveBeenCalledWith('ds-1', 'org-1', 'env-1', 'br-1');
    expect(getService).toHaveBeenCalledWith(null, 'kafka');
    expect(dataQuery.dataSource).toHaveProperty('options', { raw: true });
    expect(result).toMatchObject({
      organizationId: 'org-1',
      branchId: 'br-1',
      effectiveIsPublic: false,
      effectiveAppName: 'A',
      sourceOptions: { brokers: 'b:9092' },
      parsedQueryOptions: { topic: 'orders' },
      service: plugin,
      dataSourceOptions: { environmentId: 'env-1' },
    });
    expect(result.app).toBe(app);
  });

  it('resolves a standalone library run on the default branch with the library name and never public', async () => {
    const standalone = { organizationId: 'org-1', name: 'Lib Q' };
    const dataQuery = {
      options: {},
      appVersionId: 'v-1',
      dataSource: { id: 'ds-1', kind: 'postgresql', pluginId: null },
      appVersion: { branchId: 'br-1', isPublic: true, appName: 'A' },
    };
    const result = await util.resolveQueryExecution(undefined, dataQuery, {}, 'env-1', undefined, {
      library: { standalone },
    });

    expect(getOptions).toHaveBeenCalledWith('ds-1', 'org-1', 'env-1', undefined);
    expect(result).toMatchObject({ organizationId: 'org-1', effectiveIsPublic: false, effectiveAppName: 'Lib Q' });
    expect(result.branchId).toBeUndefined();
    expect(result.app).toBe(standalone);
  });

  it('records the app metadata and environment resolved before a later step throws', async () => {
    parseSourceOptions.mockRejectedValue(new Error('constant missing'));
    const dataQuery = {
      options: {},
      dataSource: { id: 'ds-1', kind: 'kafka', pluginId: null },
      appVersion: { branchId: 'br-1', isPublic: true, appName: 'A' },
    };
    const progress = {};

    await expect(
      util.resolveQueryExecution(
        { organizationId: 'org-1' } as any,
        dataQuery,
        {},
        'env-1',
        {} as any,
        undefined,
        [],
        progress
      )
    ).rejects.toThrow('constant missing');
    expect(progress).toEqual({ effectiveIsPublic: true, effectiveAppName: 'A', environmentId: 'env-1' });
  });

  it('refuses a query with no data source or app', async () => {
    const bare = new DataQueriesUtilService({} as any, {} as any, {} as any, {} as any, {} as any);
    await expect(bare.resolveQueryExecution(undefined, {}, {})).rejects.toThrow();
  });
});

describe('DataQueriesUtilService.assertQueryAccess (CE)', () => {
  it('allows every query', async () => {
    const util = new DataQueriesUtilService({} as any, {} as any, {} as any, {} as any, {} as any);
    await expect(util.assertQueryAccess({} as any, {}, {} as any, 'view')).resolves.toBeUndefined();
  });
});
