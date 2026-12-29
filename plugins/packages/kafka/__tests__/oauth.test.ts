import { buildClientConfig, prepareClientConfig } from '../lib/config';
import { createTokenSource, tokenTimeoutMs } from '../lib/oauth';
import { SourceOptions } from '../lib/types';

const jwt = (claims: Record<string, unknown>) =>
  ['{"alg":"none"}', JSON.stringify(claims), ''].map((part) => Buffer.from(part).toString('base64url')).join('.');

const oauth: SourceOptions = {
  brokers: 'a:9092',
  sasl_mechanism: 'oauthbearer',
  tls_enabled: false,
  kafka_client_id: 'tooljet',
  access_token_url: 'https://idp.example.com/token',
  client_id: 'svc-orders',
  client_secret: 'shh',
};

describe('OAUTHBEARER client config', () => {
  it('asks librdkafka for OAUTHBEARER and hands it a token callback, never a username or password', () => {
    const config = buildClientConfig(oauth, jest.fn());
    expect(config).toMatchObject({
      'security.protocol': 'sasl_plaintext',
      'sasl.mechanisms': 'OAUTHBEARER',
      'client.id': 'tooljet',
    });
    expect(typeof config.oauthbearer_token_refresh_cb).toBe('function');
    expect(config).not.toHaveProperty('sasl.username');
    expect(config).not.toHaveProperty('sasl.password');
  });

  it('uses SASL_SSL when TLS is on', () => {
    expect(buildClientConfig({ ...oauth, tls_enabled: true }, jest.fn())['security.protocol']).toBe('sasl_ssl');
  });

  it("keeps the OAuth client ID out of Kafka's client.id", () => {
    expect(buildClientConfig({ ...oauth, kafka_client_id: undefined }, jest.fn())['client.id']).toBe('tooljet');
  });

  it('adds no token callback for the other mechanisms', () => {
    expect(buildClientConfig({ ...oauth, sasl_mechanism: 'plain' })).not.toHaveProperty('oauthbearer_token_refresh_cb');
  });

  it('serves the callback from the token source it was given', async () => {
    const token = { tokenValue: 't', lifetime: 1, principal: 'p' };
    const getToken = jest.fn().mockResolvedValue(token);
    const callback = buildClientConfig(oauth, getToken).oauthbearer_token_refresh_cb as () => Promise<unknown>;
    await expect(callback()).resolves.toBe(token);
  });
});

describe('prepareClientConfig', () => {
  it('fetches the first token before connecting, and the callback reuses it', async () => {
    const fetchToken = jest.fn().mockResolvedValue({ access_token: 'abc', expires_in: 3600 });
    const config = await prepareClientConfig(oauth, fetchToken);
    expect(fetchToken).toHaveBeenCalledTimes(1);
    await (config.oauthbearer_token_refresh_cb as () => Promise<unknown>)();
    expect(fetchToken).toHaveBeenCalledTimes(1);
  });

  it('fails fast with a non-retryable authorization error when the token request fails', async () => {
    const fetchToken = jest
      .fn()
      .mockRejectedValue(new Error('Failed to fetch token: Response code 401 (Unauthorized)'));
    await expect(prepareClientConfig(oauth, fetchToken)).rejects.toMatchObject({
      message: 'Could not get an OAuth token',
      description: 'Failed to fetch token: Response code 401 (Unauthorized)',
      data: { code: 'AUTHORIZATION_FAILED', retryable: false },
    });
  });

  it('fetches nothing for the other mechanisms', async () => {
    const fetchToken = jest.fn();
    await prepareClientConfig({ ...oauth, sasl_mechanism: 'none' }, fetchToken);
    expect(fetchToken).not.toHaveBeenCalled();
  });
});

describe('createTokenSource', () => {
  const NOW = 1_000_000_000_000;

  it('turns the token response into what librdkafka expects', async () => {
    const fetchToken = jest.fn().mockResolvedValue({ access_token: jwt({ sub: 'orders-app' }), expires_in: 300 });
    const token = await createTokenSource(oauth, fetchToken, () => NOW)();
    expect(token).toEqual({
      tokenValue: jwt({ sub: 'orders-app' }),
      lifetime: NOW + 300_000,
      principal: 'orders-app',
      extensions: {},
    });
    expect(fetchToken).toHaveBeenCalledWith(oauth);
  });

  it('uses the OAuth client ID as principal when the token is not a JWT with a subject', async () => {
    const fetchToken = jest.fn().mockResolvedValue({ access_token: 'opaque', expires_in: 300 });
    await expect(createTokenSource(oauth, fetchToken, () => NOW)()).resolves.toMatchObject({ principal: 'svc-orders' });
  });

  it('assumes an hour when the response has no expires_in', async () => {
    const fetchToken = jest.fn().mockResolvedValue({ access_token: 'opaque' });
    await expect(createTokenSource(oauth, fetchToken, () => NOW)()).resolves.toMatchObject({
      lifetime: NOW + 3_600_000,
    });
  });

  it('sends the SASL extensions, skipping empty rows', async () => {
    const fetchToken = jest.fn().mockResolvedValue({ access_token: 'opaque' });
    const source = {
      ...oauth,
      oauth_extensions: [
        ['logicalCluster', 'lkc-123'],
        ['identityPoolId', 'pool-9'],
        ['', ''],
      ] as Array<[string, string]>,
    };
    await expect(createTokenSource(source, fetchToken, () => NOW)()).resolves.toMatchObject({
      extensions: { logicalCluster: 'lkc-123', identityPoolId: 'pool-9' },
    });
  });

  it.each(['auth', 'with space', 'dash-ed', 'ünï'])('rejects the extension name %j', async (name) => {
    const fetchToken = jest.fn().mockResolvedValue({ access_token: 'opaque' });
    const source = { ...oauth, oauth_extensions: [[name, 'v']] as Array<[string, string]> };
    await expect(createTokenSource(source, fetchToken, () => NOW)()).rejects.toMatchObject({
      message: 'Invalid SASL extension',
      data: { code: 'AUTHORIZATION_FAILED', retryable: false },
    });
  });

  it.each([
    ['an hour', 3600],
    ['a minute', 60],
  ])(
    'reuses a token that lasts %s for the first half of its lifetime, so the refresh librdkafka asks for at 80% gets a new one',
    async (_name, lifetimeS) => {
      let now = NOW;
      const fetchToken = jest
        .fn()
        .mockResolvedValueOnce({ access_token: 'first', expires_in: lifetimeS })
        .mockResolvedValueOnce({ access_token: 'second', expires_in: lifetimeS });
      const getToken = createTokenSource(oauth, fetchToken, () => now);
      await expect(getToken()).resolves.toMatchObject({ tokenValue: 'first' });
      now = NOW + lifetimeS * 500 - 1000;
      await expect(getToken()).resolves.toMatchObject({ tokenValue: 'first' });
      now = NOW + lifetimeS * 800;
      await expect(getToken()).resolves.toMatchObject({ tokenValue: 'second' });
      expect(fetchToken).toHaveBeenCalledTimes(2);
    }
  );

  it('shares one request between concurrent callers', async () => {
    const fetchToken = jest.fn().mockResolvedValue({ access_token: 'one' });
    const getToken = createTokenSource(oauth, fetchToken, () => NOW);
    await Promise.all([getToken(), getToken(), getToken()]);
    expect(fetchToken).toHaveBeenCalledTimes(1);
  });

  it('tries again on the next call after a failure', async () => {
    const fetchToken = jest.fn().mockRejectedValueOnce(new Error('down')).mockResolvedValueOnce({ access_token: 'ok' });
    const getToken = createTokenSource(oauth, fetchToken, () => NOW);
    await expect(getToken()).rejects.toMatchObject({ description: 'down' });
    await expect(getToken()).resolves.toMatchObject({ tokenValue: 'ok' });
  });

  it('gives up on a token endpoint that does not answer in time, and asks again on the next call', async () => {
    const fetchToken = jest
      .fn()
      .mockReturnValueOnce(new Promise(() => undefined))
      .mockResolvedValueOnce({ access_token: 'late' });
    const getToken = createTokenSource(oauth, fetchToken, () => NOW, 20);
    await expect(getToken()).rejects.toMatchObject({
      message: 'Could not get an OAuth token',
      description: 'The token endpoint did not answer within 20 ms',
      data: { code: 'AUTHORIZATION_FAILED', retryable: false },
    });
    await expect(getToken()).resolves.toMatchObject({ tokenValue: 'late' });
  });

  it('rejects a response without an access token', async () => {
    const fetchToken = jest.fn().mockResolvedValue({ error: 'invalid_client' });
    await expect(createTokenSource(oauth, fetchToken, () => NOW)()).rejects.toMatchObject({
      message: 'Could not get an OAuth token',
      description: 'The token response has no access_token',
      data: { code: 'AUTHORIZATION_FAILED', retryable: false },
    });
  });
});

describe('tokenTimeoutMs', () => {
  it.each([
    [undefined, 10_000],
    ['2500', 2500],
    ['0', 10_000],
    ['soon', 10_000],
  ])('reads KAFKA_OAUTH_TOKEN_TIMEOUT_MS %j as %d ms', (value, expected) => {
    expect(tokenTimeoutMs({ KAFKA_OAUTH_TOKEN_TIMEOUT_MS: value })).toBe(expected);
  });
});
