import { DataSourcesUtilService } from '@modules/data-sources/util.service';
import { DataQueriesUtilService } from '@modules/data-queries/util.service';
import { OrganizationConstantType } from '@modules/organization-constants/constants';

const STORED: Record<string, string> = { 'Global:host': 'db.local', 'Global:port': '5432', 'Secret:host': 'hidden' };

// The stored value is its own ciphertext here, so a decrypt call names the constant it was for.
function makeServices() {
  const service: any = Object.create(DataSourcesUtilService.prototype);
  service.organizationConstantsUtilService = {
    getOrgEnvironmentConstants: jest.fn(async (references: { name: string; type: OrganizationConstantType }[]) =>
      references.map(({ name, type }) => (STORED[`${type}:${name}`] ? { value: STORED[`${type}:${name}`] } : null))
    ),
  };
  service.encryptionService = { decryptColumnValue: jest.fn(async (_table, _workspace, value) => value) };

  const queries: any = Object.create(DataQueriesUtilService.prototype);
  queries.dataSourceUtilService = service;
  return {
    dataSources: service,
    queries: queries as DataQueriesUtilService,
    lookup: service.organizationConstantsUtilService.getOrgEnvironmentConstants as jest.Mock,
    decrypt: service.encryptionService.decryptColumnValue as jest.Mock,
  };
}

describe('Constants used by one run', () => {
  it('are looked up once for all fields of a query, and decrypted once each', async () => {
    const { queries, lookup, decrypt } = makeServices();
    const collected: string[] = [];
    const options = {
      url: 'http://{{constants.host}}:{{constants.port}}/{{constants.host}}',
      headers: [
        ['x-host', '{{constants.host}}'],
        ['x-key', '{{secrets.host}}'],
      ],
      nested: { missing: 'a-{{constants.nope}}', plain: 'text', value: '{{components.input.value}}' },
    };
    const variables = { '{{components.input.value}}': 'typed', '{{constants.nope}}': 'from-client' };

    await queries.parseQueryOptions(options, variables, 'org', 'env', undefined, undefined, collected);

    expect(options).toEqual({
      url: 'http://db.local:5432/db.local',
      headers: [
        ['x-host', 'db.local'],
        ['x-key', 'hidden'],
      ],
      nested: { missing: 'a-from-client', plain: 'text', value: 'typed' },
    });
    expect(lookup).toHaveBeenCalledTimes(1);
    expect(lookup).toHaveBeenCalledWith(expect.any(Array), 'org', 'env');
    expect(lookup.mock.calls[0][0]).toHaveLength(4);
    expect(decrypt).toHaveBeenCalledTimes(3);
    expect(collected).toEqual(['hidden']);
  });

  it('are looked up once for all plain settings of a data source', async () => {
    const { dataSources, lookup } = makeServices();
    const options = {
      host: { value: '{{constants.host}}' },
      port: { value: '{{constants.port}}' },
      headers: {
        value: [
          ['x-key', '{{secrets.host}}'],
          ['', ''],
        ],
      },
      servers: { value: [{ url: 'http://{{constants.host}}', index: 0 }] },
      database: { value: 'app' },
    };

    await expect(dataSources.parseSourceOptions(options, 'org', 'env')).resolves.toEqual({
      host: 'db.local',
      port: '5432',
      headers: [
        ['x-key', 'hidden'],
        ['', ''],
      ],
      servers: [{ url: 'http://db.local', index: 0 }],
      database: 'app',
    });
    expect(lookup).toHaveBeenCalledTimes(1);
  });

  it('are not looked up when nothing refers to one', async () => {
    const { dataSources, queries, lookup } = makeServices();

    await dataSources.parseSourceOptions({ host: { value: 'localhost' } }, 'org', 'env');
    await queries.parseQueryOptions({ query: 'select 1' }, {}, 'org', 'env');

    expect(lookup).not.toHaveBeenCalled();
  });

  it('are read again by the next run', async () => {
    const { queries, lookup } = makeServices();

    await queries.parseQueryOptions({ a: '{{constants.host}}' }, {}, 'org', 'env');
    await queries.parseQueryOptions({ a: '{{constants.host}}' }, {}, 'org', 'other-env');

    expect(lookup).toHaveBeenCalledTimes(2);
    expect(lookup).toHaveBeenLastCalledWith(expect.any(Array), 'org', 'other-env');
  });
});
