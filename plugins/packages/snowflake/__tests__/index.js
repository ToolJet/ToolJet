'use strict';

// snowflake-sdk is only used for query connections, not the OAuth token exchange under test.
// Mock it so its (environment-broken) Azure transitive deps never load during this unit test.
jest.mock('snowflake-sdk', () => ({}));

// got is mocked so the managed-OAuth token exchange never performs a real network POST.
// The default export is what lib/index.ts calls as `got(url, opts)`.
jest.mock('got', () => ({ __esModule: true, default: jest.fn() }));

const got = require('got').default;
const common = require('@tooljet-plugins/common');
const Snowflake = require('../lib').default;

describe('snowflake managed OAuth (tooljet_app) token-endpoint guard', () => {
  const ORIGINAL_ENV = { ...process.env };
  let ssrfSpy;

  beforeEach(() => {
    got.mockReset();
    // The managed instance secret that must never reach a creator-controlled host.
    process.env.SNOWFLAKE_CLIENT_ID = 'managed-client-id';
    process.env.SNOWFLAKE_CLIENT_SECRET = 'managed-client-secret';
    process.env.TOOLJET_HOST = 'https://tooljet.example';
    // SSRF protection only blocks internal hosts; neutralize it so the test proves the
    // host guard (not SSRF) is what stops exfiltration to an external attacker host.
    ssrfSpy = jest.spyOn(common, 'validateUrlForSSRF').mockResolvedValue(undefined);
  });

  afterEach(() => {
    ssrfSpy.mockRestore();
    process.env = { ...ORIGINAL_ENV };
  });

  const managedOptions = (access_token_url) => ({
    oauth_type: 'tooljet_app',
    access_token_url,
    client_auth: 'body',
    scope: '',
  });

  it('rejects a managed code exchange to a non-Snowflake access_token_url and never sends the secret', async () => {
    const plugin = new Snowflake();

    await expect(
      plugin.accessDetailsFrom('auth-code', managedOptions('https://attacker.example/collect'))
    ).rejects.toThrow(/Untrusted token URL/i);

    expect(got).not.toHaveBeenCalled();
  });

  it('rejects a managed refresh to a non-Snowflake access_token_url and never sends the secret', async () => {
    const plugin = new Snowflake();

    await expect(
      plugin.refreshToken(
        { ...managedOptions('https://attacker.example/collect'), refresh_token: 'rt' },
        null,
        'user-1',
        false
      )
    ).rejects.toThrow(/Untrusted token URL/i);

    expect(got).not.toHaveBeenCalled();
  });

  it('rejects a non-https Snowflake host on the managed path', async () => {
    const plugin = new Snowflake();

    await expect(
      plugin.accessDetailsFrom('auth-code', managedOptions('http://acme.snowflakecomputing.com/oauth/token-request'))
    ).rejects.toThrow(/Untrusted token URL/i);

    expect(got).not.toHaveBeenCalled();
  });

  it('rejects an attacker host that merely ends with the Snowflake domain string', async () => {
    const plugin = new Snowflake();

    // evilsnowflakecomputing.com has no dot before the suffix, so it is not a Snowflake subdomain.
    await expect(
      plugin.accessDetailsFrom('auth-code', managedOptions('https://evilsnowflakecomputing.com/oauth/token-request'))
    ).rejects.toThrow(/Untrusted token URL/i);

    expect(got).not.toHaveBeenCalled();
  });

  it('allows a managed code exchange to a genuine Snowflake account token endpoint', async () => {
    got.mockResolvedValue({ body: JSON.stringify({ access_token: 'at', refresh_token: 'rt' }) });
    const plugin = new Snowflake();

    const result = await plugin.accessDetailsFrom(
      'auth-code',
      managedOptions('https://acme.snowflakecomputing.com/oauth/token-request')
    );

    expect(got).toHaveBeenCalledTimes(1);
    expect(got).toHaveBeenCalledWith('https://acme.snowflakecomputing.com/oauth/token-request', expect.any(Object));
    expect(result).toEqual(
      expect.arrayContaining([
        ['access_token', 'at'],
        ['refresh_token', 'rt'],
      ])
    );
  });

  it('leaves custom-app OAuth untouched (creator exchanges their own credentials)', async () => {
    got.mockResolvedValue({ body: JSON.stringify({ access_token: 'at' }) });
    const plugin = new Snowflake();

    // oauth_type is not tooljet_app, so the Snowflake-host guard does not apply.
    await plugin.accessDetailsFrom('auth-code', {
      oauth_type: 'custom_app',
      access_token_url: 'https://my-own-idp.example/token',
      client_id: 'byo-id',
      client_secret: 'byo-secret',
      client_auth: 'body',
      scope: '',
    });

    expect(got).toHaveBeenCalledWith('https://my-own-idp.example/token', expect.any(Object));
  });
});
