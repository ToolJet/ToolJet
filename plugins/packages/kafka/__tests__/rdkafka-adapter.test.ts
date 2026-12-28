// plugins/packages/kafka/__tests__/rdkafka-adapter.test.ts
import { toLibrdkafkaConfig } from '../lib/rdkafka-adapter';
import { buildClientConfig } from '../lib/config';

describe('toLibrdkafkaConfig', () => {
  it('drops undefined and null values, which librdkafka would otherwise turn into the string "undefined"', () => {
    const config = toLibrdkafkaConfig(
      buildClientConfig({ brokers: 'k:9092', sasl_mechanism: 'plain', tls_enabled: false })
    );
    expect(config).not.toHaveProperty('sasl.username');
    expect(config).not.toHaveProperty('sasl.password');
    expect(config['sasl.mechanisms']).toBe('PLAIN');
    expect(toLibrdkafkaConfig({ a: null, b: undefined })).not.toHaveProperty('a');
  });

  it('keeps falsy values that are set', () => {
    const config = toLibrdkafkaConfig({ 'enable.auto.commit': false, 'sasl.password': '' });
    expect(config['enable.auto.commit']).toBe(false);
    expect(config['sasl.password']).toBe('');
  });

  it('bounds the connection setup time, and lets the caller override it', () => {
    expect(toLibrdkafkaConfig({})['socket.connection.setup.timeout.ms']).toBe(10_000);
    expect(toLibrdkafkaConfig({ 'socket.connection.setup.timeout.ms': 5 })['socket.connection.setup.timeout.ms']).toBe(
      5
    );
  });
});
