import { BadRequestException } from '@nestjs/common';
import { DataSourcesService } from '../../../../src/modules/data-sources/service';
import { DataSourcesUtilService } from '../../../../src/modules/data-sources/util.service';
import { DataSourceTypes } from '../../../../src/modules/data-sources/constants';

describe('DataSourcesService.invokeMethod | SSRF check', () => {
  function makeService(validateSourceOptionsForSSRF: jest.Mock) {
    const pluginInvokeMethod = jest.fn().mockResolvedValue(['public']);
    const service = Object.create(DataSourcesService.prototype);
    Object.assign(service, {
      pluginsServiceSelector: { getService: jest.fn().mockResolvedValue({ invokeMethod: pluginInvokeMethod }) },
      appEnvironmentsUtilService: {
        getOptions: jest.fn().mockResolvedValue({ id: 'options', environmentId: 'environment', options: {} }),
      },
      dataSourcesUtilService: Object.assign(Object.create(DataSourcesUtilService.prototype), {
        parseSourceOptions: jest.fn().mockResolvedValue({ host: 'db.example.com', oauth_type: 'tooljet_app' }),
        validateSourceOptionsForSSRF,
      }),
    });
    return { service: service as DataSourcesService, pluginInvokeMethod };
  }

  const dataSource = { id: 'data-source', kind: 'postgresql', pluginId: null, type: DataSourceTypes.DEFAULT } as any;
  const user = { id: 'user', organizationId: 'organization' } as any;
  const invoke = (service: DataSourcesService, source = dataSource) =>
    service.invokeMethod(source, 'listSchemas', user, 'environment', { host: 'args-host.example.com' });

  it('checks the resolved source options and the host passed in the arguments', async () => {
    const validate = jest.fn().mockResolvedValue(undefined);
    const { service, pluginInvokeMethod } = makeService(validate);

    await expect(invoke(service)).resolves.toMatchObject({ status: 'ok', data: ['public'] });

    expect(validate).toHaveBeenCalledWith(
      'postgresql',
      null,
      { host: 'db.example.com', oauth_type: 'tooljet_app' },
      'args-host.example.com'
    );
    expect(pluginInvokeMethod).toHaveBeenCalled();
  });

  it('returns a failed result, without calling the plugin, when the check blocks a host', async () => {
    const validate = jest.fn().mockRejectedValue(new BadRequestException('Requests to private network are blocked'));
    const { service, pluginInvokeMethod } = makeService(validate);

    await expect(invoke(service)).resolves.toMatchObject({
      status: 'failed',
      errorMessage: 'Query could not be completed',
    });
    expect(pluginInvokeMethod).not.toHaveBeenCalled();
  });

  it('skips the check for the sample data source, whose host the server sets', async () => {
    const validate = jest.fn();
    const { service, pluginInvokeMethod } = makeService(validate);

    await invoke(service, { ...dataSource, type: DataSourceTypes.SAMPLE });

    expect(validate).not.toHaveBeenCalled();
    expect(pluginInvokeMethod).toHaveBeenCalled();
  });
});
