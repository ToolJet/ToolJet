'use strict';

const { withoutAddressOptions } = require('../lib');

describe('withoutAddressOptions', () => {
  it('keeps the options that tune a connection', () => {
    const options = { charset: 'utf8mb4', connectTimeout: '10000', application_name: 'tooljet', searchPath: 'app' };
    expect(withoutAddressOptions(options)).toEqual(options);
  });

  it.each([
    'host',
    'HOST',
    'hostname',
    'port',
    'server',
    'socketPath',
    'connection',
    'connectionString',
    'client',
    'dialect',
    'pool',
    'stream',
    'proxyHost',
    'proxyPort',
  ])('drops %s, which says where the connection goes or which driver makes it', (key) => {
    expect(withoutAddressOptions({ [key]: 'value', charset: 'utf8mb4' })).toEqual({ charset: 'utf8mb4' });
  });

  it('returns no options for a missing value', () => {
    expect(withoutAddressOptions(undefined)).toEqual({});
  });
});
