import http from 'http';
import { AddressInfo } from 'net';
import { getTokenForClientCredentialsGrant } from '../lib/oauth';

describe('getTokenForClientCredentialsGrant', () => {
  let server: http.Server;
  let url: string;
  let last: { authorization?: string; custom?: string; body: string };

  beforeAll(async () => {
    process.env.SSRF_PROTECTION_ENABLED = 'false';
    server = http.createServer((req, res) => {
      let body = '';
      req.on('data', (chunk) => (body += chunk));
      req.on('end', () => {
        last = { authorization: req.headers.authorization, custom: req.headers['x-tenant'] as string, body };
        res.writeHead(200, { 'content-type': 'application/json' }).end('{"access_token":"t","expires_in":60}');
      });
    });
    await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
    url = `http://127.0.0.1:${(server.address() as AddressInfo).port}/token`;
  });

  afterAll(() => {
    delete process.env.SSRF_PROTECTION_ENABLED;
    return new Promise((resolve) => server.close(resolve));
  });

  const options = (overrides = {}) => ({
    access_token_url: url,
    client_id: 'id',
    client_secret: 'secret',
    access_token_custom_headers: [['x-tenant', 'acme']],
    ...overrides,
  });

  it('sends the credentials as a basic auth header, not in the body, when client_auth is header', async () => {
    await expect(getTokenForClientCredentialsGrant(options({ client_auth: 'header' }))).resolves.toEqual({
      access_token: 't',
      expires_in: 60,
    });
    expect(last.authorization).toBe(`Basic ${Buffer.from('id:secret').toString('base64')}`);
    expect(last.custom).toBe('acme');
    expect(last.body).toBe('grant_type=client_credentials');
  });

  it('sends the credentials in the body otherwise', async () => {
    await getTokenForClientCredentialsGrant(options({ scopes: 'a b', audience: 'api' }));
    expect(last.authorization).toBeUndefined();
    expect(Object.fromEntries(new URLSearchParams(last.body))).toEqual({
      grant_type: 'client_credentials',
      audience: 'api',
      scope: 'a b',
      client_id: 'id',
      client_secret: 'secret',
    });
  });

  it('refuses a token URL on a blocked address', async () => {
    process.env.SSRF_PROTECTION_ENABLED = 'true';
    try {
      await expect(
        getTokenForClientCredentialsGrant(options({ access_token_url: 'http://169.254.169.254/token' }))
      ).rejects.toThrow();
    } finally {
      process.env.SSRF_PROTECTION_ENABLED = 'false';
    }
  });
});
