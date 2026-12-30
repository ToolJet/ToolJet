import { EventEmitter } from 'events';
import {
  handleClientErrors,
  connectClient,
  isNonRecoverable,
  mayMeanTopicGone,
  nonRecoverableKind,
  toLibrdkafkaConfig,
} from '../lib/rdkafka-adapter';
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

describe('error classification', () => {
  it.each([
    [
      'group authorization (assign needs no group ACL)',
      { code: 30, message: 'Broker: Group authorization failed' },
      false,
      false,
    ],
    ['group authorization with code -1', { code: -1, message: 'group authorization failed' }, false, false],
    ['SASL authentication failure', { code: -169, message: 'Local: Authentication failure' }, true, false],
    ['SASL authentication failure with code -1', { code: -1, message: 'authentication failure' }, true, false],
    ['topic authorization failure', { code: 29, message: 'Broker: Topic authorization failed' }, true, false],
    ['code -1 with an unknown topic message', { code: -1, message: 'unknown topic or partition' }, false, true],
    ['transient transport error', { code: -1, message: 'broker transport failure' }, false, false],
  ])('%s', (_name, error, nonRecoverable, topicGone) => {
    expect(isNonRecoverable(error)).toBe(nonRecoverable);
    expect(mayMeanTopicGone(error)).toBe(topicGone);
  });
});

describe('nonRecoverableKind', () => {
  it.each([
    [{ code: -169, message: 'Local: Authentication failure' }, 'unauthorized'],
    [{ code: -1, message: 'SASL authentication error' }, 'unauthorized'],
    [{ code: 29, message: 'Broker: Topic authorization failed' }, 'unauthorized'],
    [{ code: -150, message: 'Local: Fatal error' }, 'fatal'],
    [{ code: -1, message: 'something broke', isFatal: true }, 'fatal'],
  ])('%j is %s', (error, kind) => {
    expect(nonRecoverableKind(error)).toBe(kind);
  });
});

describe('handleClientErrors', () => {
  afterEach(() => jest.restoreAllMocks());

  it('takes the error event a failed token refresh emits, which would otherwise crash the process', () => {
    const warn = jest.spyOn(console, 'warn').mockImplementation(() => undefined);
    const client = new EventEmitter();
    handleClientErrors(client);
    expect(() =>
      client.emit('error', new Error('oauthbearer_token_refresh_cb: Could not get an OAuth token'))
    ).not.toThrow();
    expect(warn).toHaveBeenCalledWith(expect.stringContaining('Could not get an OAuth token'));
  });
});

describe('connectClient', () => {
  // librdkafka reports refused SASL credentials only as a log line, then retries until the connect times out (10 s)
  // and calls back with "broker transport failure"; a disconnect waits for that pending connect.
  const fakeClient = () =>
    Object.assign(new EventEmitter(), {
      connect: jest.fn(), // never calls back, like a connect stuck retrying a refused login
      disconnect: jest.fn(),
    });

  it('fails at once with the authentication error when the broker refuses the SASL login', async () => {
    const client = fakeClient();
    const connecting = connectClient(client);
    client.emit('event.log', {
      fac: 'FAIL',
      message:
        'sasl_plaintext://localhost:9096/bootstrap: SASL authentication error: Authentication failed: Invalid username or password (after 302ms in state AUTH_REQ)',
    });
    await expect(connecting).rejects.toMatchObject({
      code: -169,
      message: 'SASL authentication error: Authentication failed: Invalid username or password',
    });
    expect(client.disconnect).toHaveBeenCalled();
    expect(client.listenerCount('event.log')).toBe(0);
  });

  it('turns on the event callback, which delivers those log lines', () => {
    expect(toLibrdkafkaConfig({})['event_cb']).toBe(true);
  });
});
