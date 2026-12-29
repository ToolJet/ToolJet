import { parseBrokers, buildClientConfig } from '../lib/config';

describe('parseBrokers', () => {
  it('splits, trims and defaults the port to 9092', () => {
    expect(parseBrokers(' a:9093, b ,c:1 ')).toEqual([
      { host: 'a', port: 9093 },
      { host: 'b', port: 9092 },
      { host: 'c', port: 1 },
    ]);
  });
  it.each(['PLAINTEXT://169.254.169.254:80', 'a#:1', 'user@host:9092', 'a:abc', 'a:99999', 'a:0', 'a:', '::1'])(
    'rejects %s, naming the entry',
    (entry) => {
      expect(() => parseBrokers(`ok:9092,${entry}`)).toThrow(`Invalid broker "${entry}"`);
    }
  );
  it('accepts a bracketed IPv6 literal, keeping the brackets', () => {
    expect(parseBrokers('[::1]:9092')).toEqual([{ host: '[::1]', port: 9092 }]);
    expect(buildClientConfig({ brokers: '[::1]', sasl_mechanism: 'none', tls_enabled: false })).toMatchObject({
      'bootstrap.servers': '[::1]:9092',
    });
  });
  it('rejects an empty list', () => {
    expect(() => parseBrokers(' , ')).toThrow('At least one broker');
  });
});

describe('buildClientConfig', () => {
  const base = { brokers: 'a:9092', sasl_mechanism: 'none' as const, tls_enabled: false };

  it('uses PLAINTEXT with no auth', () => {
    expect(buildClientConfig(base)).toEqual({
      'bootstrap.servers': 'a:9092',
      'client.id': 'tooljet',
      'security.protocol': 'plaintext',
    });
  });

  it('maps SCRAM over TLS with certificates', () => {
    expect(
      buildClientConfig({
        ...base,
        sasl_mechanism: 'scram-sha-512',
        username: 'u',
        password: 'p',
        tls_enabled: true,
        tls_reject_unauthorized: false,
        ca_cert: 'CA',
        client_cert: 'CERT',
        client_key: 'KEY',
      })
    ).toEqual({
      'bootstrap.servers': 'a:9092',
      'client.id': 'tooljet',
      'security.protocol': 'sasl_ssl',
      'sasl.mechanisms': 'SCRAM-SHA-512',
      'sasl.username': 'u',
      'sasl.password': 'p',
      'enable.ssl.certificate.verification': false,
      'ssl.ca.pem': 'CA',
      'ssl.certificate.pem': 'CERT',
      'ssl.key.pem': 'KEY',
    });
  });

  describe('SSL certificate choice', () => {
    const tls = { ...base, tls_enabled: true, ca_cert: 'CA', client_cert: 'CERT', client_key: 'KEY' };
    const pems = (config: Record<string, unknown>) => ({
      ca: config['ssl.ca.pem'],
      cert: config['ssl.certificate.pem'],
      key: config['ssl.key.pem'],
    });

    it('uses no stored certificates for "none", so the system CAs apply', () => {
      expect(pems(buildClientConfig({ ...tls, tls_certificate: 'none' }))).toEqual({
        ca: undefined,
        cert: undefined,
        key: undefined,
      });
    });

    it('uses only the CA for "ca_certificate"', () => {
      expect(pems(buildClientConfig({ ...tls, tls_certificate: 'ca_certificate' }))).toEqual({
        ca: 'CA',
        cert: undefined,
        key: undefined,
      });
    });

    it('uses the client certificate, key and optional CA for "client_certificate"', () => {
      expect(pems(buildClientConfig({ ...tls, tls_certificate: 'client_certificate' }))).toEqual({
        ca: 'CA',
        cert: 'CERT',
        key: 'KEY',
      });
      expect(pems(buildClientConfig({ ...tls, ca_cert: '', tls_certificate: 'client_certificate' }))).toEqual({
        ca: undefined,
        cert: 'CERT',
        key: 'KEY',
      });
    });

    it('uses every stored certificate when no choice was saved', () => {
      expect(pems(buildClientConfig(tls))).toEqual({ ca: 'CA', cert: 'CERT', key: 'KEY' });
    });

    it('ignores certificates while TLS is off', () => {
      expect(pems(buildClientConfig({ ...tls, tls_enabled: false, tls_certificate: 'client_certificate' }))).toEqual({
        ca: undefined,
        cert: undefined,
        key: undefined,
      });
    });
  });

  it.each(['tooljet', 'my-app.v1_2', 'a'.repeat(255)])('accepts the client ID %s', (clientId) => {
    expect(buildClientConfig({ ...base, kafka_client_id: clientId })['client.id']).toBe(clientId);
  });

  it('defaults an empty client ID to tooljet', () => {
    expect(buildClientConfig({ ...base, kafka_client_id: '' })['client.id']).toBe('tooljet');
  });

  it.each(['a b', 'x;y', 'a,b', 'é', 'a'.repeat(256), 'id\n'])('rejects the client ID %j', (clientId) => {
    expect(() => buildClientConfig({ ...base, kafka_client_id: clientId })).toThrow('Invalid Client ID');
  });
});
