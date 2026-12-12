import { BadRequestException } from '@nestjs/common';
import { DataQueriesUtilService } from '../../../../src/modules/data-queries/util.service';
import { DataSourcesUtilService } from '../../../../src/modules/data-sources/util.service';
import { DataSourceTypes } from '../../../../src/modules/data-sources/constants';

describe('DataQueriesUtilService.fetchServiceAndParsedParams | SSRF check', () => {
  function makeService(validateSourceOptionsForSSRF: jest.Mock) {
    const getService = jest.fn().mockResolvedValue({ run: jest.fn() });
    const service = Object.create(DataQueriesUtilService.prototype);
    Object.assign(service, {
      dataSourceUtilService: Object.assign(Object.create(DataSourcesUtilService.prototype), {
        parseSourceOptions: jest.fn().mockResolvedValue({ host: 'db.example.com' }),
        validateSourceOptionsForSSRF,
      }),
      pluginsSelectorService: { getService },
      parseQueryOptions: jest.fn().mockResolvedValue({ host: 'query-host.example.com' }),
    });
    return { service: service as DataQueriesUtilService, getService };
  }

  const dataSource = { kind: 'postgresql', pluginId: null, type: DataSourceTypes.DEFAULT, options: {} };

  it('checks the resolved source options and the per-query host before the plugin is loaded', async () => {
    const validate = jest.fn().mockResolvedValue(undefined);
    const { service } = makeService(validate);

    await service.fetchServiceAndParsedParams(dataSource, { options: {} }, {}, 'organization');

    expect(validate).toHaveBeenCalledWith('postgresql', null, { host: 'db.example.com' }, 'query-host.example.com');
  });

  it('fails the query, without loading the plugin, when the check blocks a host', async () => {
    const validate = jest.fn().mockRejectedValue(new BadRequestException('Requests to private network are blocked'));
    const { service, getService } = makeService(validate);

    await expect(
      service.fetchServiceAndParsedParams(dataSource, { options: {} }, {}, 'organization')
    ).rejects.toMatchObject({
      name: 'QueryError',
      description: 'Requests to private network are blocked',
    });
    expect(getService).not.toHaveBeenCalled();
  });

  it('skips the check for the sample data source, whose host the server sets', async () => {
    const validate = jest.fn();
    const { service } = makeService(validate);

    await service.fetchServiceAndParsedParams(
      { ...dataSource, type: DataSourceTypes.SAMPLE },
      { options: {} },
      {},
      'organization'
    );

    expect(validate).not.toHaveBeenCalled();
  });
});
