// plugins/packages/kafka/__tests__/config.test.ts
import { parseBrokers, buildClientConfig } from '../lib/config';

describe('parseBrokers', () => {
  it('splits, trims and defaults the port to 9092', () => {
    expect(parseBrokers(' a:9093, b ,c:1 ')).toEqual([
      { host: 'a', port: 9093 },
      { host: 'b', port: 9092 },
      { host: 'c', port: 1 },
    ]);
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
});
