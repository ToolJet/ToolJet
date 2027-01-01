import { DataSourcesUtilService } from '@modules/data-sources/util.service';

// A failed lookup must stop the run: returning the template would send `{{constants.x}}` to the data source.
function makeService({ lookup = jest.fn(), decrypt = jest.fn() } = {}) {
  const service: any = Object.create(DataSourcesUtilService.prototype);
  service.organizationConstantsUtilService = { getOrgEnvironmentConstants: lookup };
  service.encryptionService = { decryptColumnValue: decrypt };
  return service as DataSourcesUtilService;
}

describe('DataSourcesUtilService.resolveConstants failures', () => {
  beforeAll(() => jest.spyOn(console, 'error').mockImplementation(() => undefined));
  afterAll(() => jest.restoreAllMocks());

  it('rejects when the lookup fails', async () => {
    const lookup = jest.fn().mockRejectedValue(new Error('timeout exceeded when trying to connect'));

    await expect(makeService({ lookup }).resolveConstants('h={{constants.host}}', 'org', 'env')).rejects.toThrow(
      'timeout exceeded when trying to connect'
    );
  });

  it('leaves the template of a constant that does not exist', async () => {
    const lookup = jest.fn().mockResolvedValue([null]);

    await expect(makeService({ lookup }).resolveConstants('h={{constants.host}}', 'org', 'env')).resolves.toBe(
      'h={{constants.host}}'
    );
  });

  it('leaves the template of a value that cannot be decrypted, and logs', async () => {
    const lookup = jest.fn().mockResolvedValue([{ value: '' }]);
    const decrypt = jest.fn().mockRejectedValue(new Error('Invalid ciphertext'));

    await expect(makeService({ lookup, decrypt }).resolveConstants('h={{secrets.host}}', 'org', 'env')).resolves.toBe(
      'h={{secrets.host}}'
    );
    expect(console.error).toHaveBeenCalledWith('Error resolving constant host:', expect.any(Error));
  });
});
