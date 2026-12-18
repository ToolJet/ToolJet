// Runs from plugins/jest.config.js, which includes this folder: marketplace has no Jest runner of its own.
import * as path from 'path';

const got = Object.assign(jest.fn().mockResolvedValue({ body: '{}' }), {
  post: jest.fn().mockResolvedValue({ body: { access_token: 'token' } }), // FedEx fetches its token this way
});
const plugins = ['fedex', 'gmail', 'hubspot', 'intercom', 'quickbooks', 'xero'];

describe.each(plugins)('%s plugin', (plugin) => {
  const pluginDir = path.resolve(__dirname, '../..', plugin);
  // Some plugins carry their own copy of got, so the mock goes on whichever copy the plugin loads.
  jest.doMock(require.resolve('got', { paths: [pluginDir] }), () => ({ __esModule: true, default: got }));
  // eslint-disable-next-line @typescript-eslint/no-var-requires
  const QueryService = require(path.join(pluginDir, 'lib')).default;
  const run = (requestPath: string) =>
    new QueryService().run(
      // The options every plugin here needs; each reads only its own.
      {
        access_token: 'token',
        company_id: 'company',
        client_id: 'id',
        client_secret: 'secret',
        base_url: 'https://apis.fedex.com',
      },
      { operation: 'get', specType: 'identity', path: requestPath, params: { path: {}, query: {}, request: {} } },
      'data-source'
    );

  beforeEach(() => {
    got.mockClear();
    got.post.mockClear();
  });

  it('sends a normal path to the API host', async () => {
    await run('/v1/items').catch(() => undefined);
    expect(got).toHaveBeenCalled();
  });

  it.each(['@example.com/v1/items', '.example.com/v1/items', ':not-a-port/v1/items'])(
    'refuses the path %s, which leads off the API host, and sends nothing',
    async (requestPath) => {
      await expect(run(requestPath)).rejects.toMatchObject({ name: 'QueryError' });
      expect(got).not.toHaveBeenCalled();
      expect(got.post).not.toHaveBeenCalled();
    }
  );
});
