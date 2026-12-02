import { HostedOAuthFlow } from '@modules/mcp-oauth/hosted-flow';
import { ConfigService } from '@nestjs/config';
import { hostedPost, openHosted, sealHosted, newHostedBinding } from '@modules/mcp-oauth/hosted';

const instance = {
  id: 'orchard',
  url: 'https://orchard.synthetic.example',
  exchangeSecret: 'orchard-private-test-material-at-least-32',
};
const configFor = (entry = instance) =>
  new ConfigService({
    TOOLJET_EDITION: 'cloud',
    SECRET_KEY_BASE: 'example-signing-material',
    MCP_OAUTH_HOSTED_INSTANCES: JSON.stringify([entry]),
  });

afterEach(() => jest.restoreAllMocks());

test('returns a reconnectable error when an upstream client is no longer recognized', async () => {
  jest.spyOn(globalThis, 'fetch').mockResolvedValue(Response.json({ error: 'invalid_client' }, { status: 401 }));
  await expect(hostedPost(instance, 'token', {})).rejects.toMatchObject({ error: 'invalid_grant', status: 400 });
});

test('an expired access credential can still revoke on the original installation', () => {
  const config = configFor();
  const binding = newHostedBinding(instance, {
    client_id: 'sample',
    resource: 'https://mcp.synthetic.example/mcp',
    scope: 'apps',
    redirect_uri: 'https://client.synthetic.example/cb',
    code_challenge: 'example',
  });
  const token = sealHosted(config, 'access', { ...binding, expires: Date.now() - 1000 });
  expect(() => openHosted(config, 'access', token)).toThrow();
  expect(openHosted(config, 'access', token, true).instance.id).toBe(instance.id);
  for (const changed of [
    { ...instance, url: 'https://other.synthetic.example' },
    { ...instance, exchangeSecret: 'changed-private-test-material-at-least-32' },
  ])
    expect(() => openHosted(configFor(changed), 'access', token, true)).toThrow();
});

test('an installation at capacity leaves other installations able to exchange', async () => {
  const busy = { ...instance, id: 'busy' };
  const pending: Array<() => void> = [];
  const fetcher = jest
    .spyOn(globalThis, 'fetch')
    .mockImplementation(() => new Promise((resolve) => pending.push(() => resolve(Response.json({})))));
  const calls = Array.from({ length: 8 }, () => hostedPost(busy, 'exchange', {}));
  try {
    await expect(hostedPost(busy, 'exchange', {})).rejects.toMatchObject({ status: 503 });
    fetcher.mockResolvedValueOnce(Response.json({}));
    await expect(hostedPost(instance, 'exchange', {})).resolves.toEqual({});
  } finally {
    pending.forEach((done) => done());
    await Promise.all(calls);
  }
});

test('revokes a rotated installation token pair when its reported lifetime has the wrong type', async () => {
  const config = configFor();
  const resource = 'https://mcp.synthetic.example/mcp';
  const params = {
    client_id: 'sample',
    resource,
    scope: 'apps',
    redirect_uri: 'https://client.synthetic.example/cb',
    code_challenge: 'example',
  };
  const refresh = 'tj_oauth_rt_' + 'r'.repeat(43);
  const token = sealHosted(config, 'refresh', { ...newHostedBinding(instance, params), credential: refresh });
  const fetcher = jest
    .spyOn(globalThis, 'fetch')
    .mockResolvedValueOnce(
      Response.json({
        expires_in: '300',
        access_token: 'tj_oauth_at_' + 'a'.repeat(43),
        refresh_token: refresh,
        scope: 'apps',
      })
    )
    .mockResolvedValueOnce(new Response(null, { status: 200 }));
  const flow = new HostedOAuthFlow(config, undefined, {
    resource,
    issuer: 'https://broker.synthetic.example/api/mcp-oauth',
    browser: 'https://broker.synthetic.example',
  });
  await expect(
    flow.token(
      'refresh',
      token,
      { grant_type: 'refresh_token', resource },
      { id: 'sample', name: 'Synthetic client', redirectUris: [params.redirect_uri] }
    )
  ).rejects.toMatchObject({ error: 'temporarily_unavailable', status: 503 });
  expect(fetcher).toHaveBeenCalledTimes(2);
  expect(fetcher.mock.calls[1][0]).toBe(instance.url + '/api/mcp-oauth/revoke');
});
