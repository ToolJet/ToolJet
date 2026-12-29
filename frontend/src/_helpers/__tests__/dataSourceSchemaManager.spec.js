import DataSourceSchemaManager from '@/_helpers/dataSourceSchemaManager';

const schema = (source) => ({
  'tj:version': '1.0.0',
  'tj:source': source,
  properties: { password: { type: 'string' } },
  'tj:encrypted': ['password'],
});

describe('Kafka manifest', () => {
  // Jest maps @tooljet/plugins/client to a mock, so read the real manifest file.
  const kafka = require('../../../../plugins/packages/kafka/lib/manifest.json');

  it('fills a new data source with plaintext, no auth, and TLS using the system CAs when turned on', () => {
    const defaults = new DataSourceSchemaManager(kafka).getDefaults();

    expect(defaults).toMatchObject({
      brokers: { value: 'localhost:9092', encrypted: false },
      kafka_client_id: { value: 'tooljet', encrypted: false },
      sasl_mechanism: { value: 'none', encrypted: false },
      tls_enabled: { value: false, encrypted: false },
      tls_certificate: { value: 'none', encrypted: false },
      tls_reject_unauthorized: { value: true, encrypted: false },
      password: { value: null, encrypted: true },
      ca_cert: { value: null, encrypted: true },
      client_cert: { value: null, encrypted: true },
      client_key: { value: null, encrypted: true },
      client_secret: { value: null, encrypted: true },
    });
  });

  it('fills the shared OAuth form with the client credentials grant, so it shows only those fields', () => {
    expect(new DataSourceSchemaManager(kafka).getDefaults()).toMatchObject({
      auth_type: { value: 'oauth2' },
      grant_type: { value: 'client_credentials' },
      client_auth: { value: 'body' },
    });
  });

  it.each([
    ['no auth, no TLS', {}, true],
    ['SASL without credentials', { sasl_mechanism: 'scram-sha-256' }, false],
    ['SASL with credentials', { sasl_mechanism: 'plain', username: 'u', password: 'p' }, true],
    ['TLS with the system CAs', { tls_enabled: true, tls_certificate: 'none' }, true],
    ['TLS CA option without a CA', { tls_enabled: true, tls_certificate: 'ca_certificate' }, false],
    ['mutual TLS without a key', { tls_enabled: true, tls_certificate: 'client_certificate', client_cert: 'C' }, false],
    [
      'mutual TLS with cert and key',
      { tls_enabled: true, tls_certificate: 'client_certificate', client_cert: 'C', client_key: 'K' },
      true,
    ],
    ['CA option while TLS is off', { tls_enabled: false, tls_certificate: 'ca_certificate' }, true],
    ['OAuth without client credentials', { sasl_mechanism: 'oauthbearer' }, false],
    [
      'OAuth with token URL and client credentials',
      { sasl_mechanism: 'oauthbearer', access_token_url: 'https://idp/token', client_id: 'c', client_secret: 's' },
      true,
    ],
  ])('validates %s', async (_name, overrides, valid) => {
    const manager = new DataSourceSchemaManager(kafka);
    const options = { ...manager.getDefaults() };
    Object.entries(overrides).forEach(([key, value]) => (options[key] = { value }));

    expect((await manager.validateData(options)).valid).toBe(valid);
  });

  it('keeps the live-query variables in its source metadata', () => {
    expect(new DataSourceSchemaManager(kafka).getSourceMetadata().exposedVariables).toMatchObject({
      isStreaming: false,
      streamStatus: 'closed',
      droppedCount: 0,
    });
  });
});

describe('DataSourceSchemaManager.getSourceMetadata', () => {
  it('keeps the default exposed variables when the manifest declares none', () => {
    const meta = new DataSourceSchemaManager(
      schema({ name: 'PostgreSQL', kind: 'postgresql', type: 'database' })
    ).getSourceMetadata();

    expect(meta.exposedVariables).toEqual({ isLoading: false, data: {}, rawData: {} });
    expect(meta.options.password).toEqual({ type: 'string', encrypted: true });
  });

  it("adds the manifest's own exposed variables over the defaults", () => {
    const meta = new DataSourceSchemaManager(
      schema({
        name: 'Kafka',
        kind: 'kafka',
        type: 'database',
        exposedVariables: { data: [], rawData: [], isStreaming: false, streamStatus: 'closed', droppedCount: 0 },
      })
    ).getSourceMetadata();

    expect(meta.exposedVariables).toEqual({
      isLoading: false,
      data: [],
      rawData: [],
      isStreaming: false,
      streamStatus: 'closed',
      droppedCount: 0,
    });
  });
});
