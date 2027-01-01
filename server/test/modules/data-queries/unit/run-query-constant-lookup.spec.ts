import { DataQueriesService } from '@modules/data-queries/service';
import { DataQueriesUtilService } from '@modules/data-queries/util.service';
import { DataSourcesUtilService } from '@modules/data-sources/util.service';

describe('Running a query when a workspace constant cannot be looked up', () => {
  beforeAll(() => jest.spyOn(console, 'error').mockImplementation(() => undefined));
  afterAll(() => jest.restoreAllMocks());

  it('fails the run without calling the connector', async () => {
    const run = jest.fn().mockResolvedValue({ status: 'ok', data: {} });
    const dataSourceUtil: any = Object.create(DataSourcesUtilService.prototype);
    dataSourceUtil.organizationConstantsUtilService = {
      getOrgEnvironmentConstants: jest.fn().mockRejectedValue(new Error('timeout exceeded when trying to connect')),
    };
    dataSourceUtil.resolveOAuthRedirectHost = jest.fn().mockResolvedValue('http://localhost');

    const options = { host: { value: '{{constants.db_host}}', encrypted: false } };
    const queryUtil = new DataQueriesUtilService(
      {} as any,
      { get: jest.fn() } as any,
      { getOptions: jest.fn().mockResolvedValue({ environmentId: 'env-1', options }) } as any,
      dataSourceUtil,
      { getService: jest.fn().mockResolvedValue({ run }) } as any
    );
    const service: any = Object.create(DataQueriesService.prototype);
    service.dataQueryUtilService = queryUtil;

    const dataQuery = {
      dataSource: { id: 'ds-1', kind: 'postgresql' },
      appVersion: { branchId: null },
      options: {},
    } as any;
    const app = { id: 'app-1', organizationId: 'org-1' } as any;
    const result = await service.preview(undefined, dataQuery, 'env-1', {}, {} as any, app);

    expect(run).not.toHaveBeenCalled();
    expect(result).toMatchObject({ status: 'failed', message: 'timeout exceeded when trying to connect' });
  });
});
