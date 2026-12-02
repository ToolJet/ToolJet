jest.mock('@modules/mcp-oauth/service', () => ({ McpOAuthService: class {} }));
import { McpOAuthController } from '@modules/mcp-oauth/controller';

const issuer = 'https://issuer.synthetic.example/api/mcp-oauth';
const location = 'https://company.synthetic.example/api/mcp-oauth/hosted/open?ticket=synthetic';
const oauth = {
  settings: () => ({ issuer }),
  cookieName: () => 'browser',
  hosted: {
    choice: async () => ({ client: { name: 'Example client' }, params: {} }),
    find: () => ({ url: 'https://company.synthetic.example' }),
    handoff: async () => ({ location }),
  },
};
const req = { cookies: { browser: 'example-csrf' }, headers: { origin: new URL(issuer).origin }, is: () => true };
function response() {
  return { set: jest.fn(), type: jest.fn().mockReturnThis(), send: jest.fn(), clearCookie: jest.fn() };
}

test('the chooser preserves the same-origin POST origin and restricts form destinations', async () => {
  const res = response();
  await new McpOAuthController(oauth as any).choose('example-request', req as any, res as any);
  expect(res.set).toHaveBeenCalledWith('Referrer-Policy', 'same-origin');
  expect(res.set).toHaveBeenCalledWith('Content-Security-Policy', expect.stringContaining("form-action 'self'"));
});

test('completes the form on the issuer before navigating to the selected installation', async () => {
  const res = response();
  await new McpOAuthController(oauth as any).chooseInstance(
    {
      request: 'example-request',
      csrf: 'example-csrf',
      destination: 'instance',
      url: 'https://company.synthetic.example',
    },
    req as any,
    res as any
  );
  expect(res.send).toHaveBeenCalledWith(expect.stringContaining('http-equiv="refresh"'));
  expect(res.send).toHaveBeenCalledWith(expect.stringContaining('href="' + location + '"'));
});

test('keeps the chooser available when the configured installation cannot accept the request', async () => {
  const { OAuthFailure } = await import('@modules/mcp-oauth/protocol');
  const choice = jest.fn(oauth.hosted.choice);
  const controller = new McpOAuthController({
    ...oauth,
    hosted: {
      ...oauth.hosted,
      choice,
      handoff: async () => {
        throw new OAuthFailure('temporarily_unavailable', 'Please retry', 503);
      },
    },
  } as any);
  const res = { ...response(), status: jest.fn() };
  await controller.chooseInstance(
    {
      request: 'example-request',
      csrf: 'example-csrf',
      destination: 'instance',
      url: 'https://company.synthetic.example',
    },
    req as any,
    res as any
  );
  expect(res.status).toHaveBeenCalledWith(503);
  expect(res.send).toHaveBeenCalledWith(expect.stringContaining('Please retry'));
  expect(choice).toHaveBeenCalledTimes(1);
  expect(res.clearCookie).not.toHaveBeenCalled();
});
