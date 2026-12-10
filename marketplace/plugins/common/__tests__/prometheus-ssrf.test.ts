// Runs from plugins/jest.config.js, which includes this folder: marketplace has no Jest runner of its own.
import * as path from 'path';

const got = jest.fn().mockResolvedValue({ body: '{"status":"success"}' });
const pluginDir = path.resolve(__dirname, '../../prometheus');
jest.doMock(require.resolve('got', { paths: [pluginDir] }), () => ({ __esModule: true, default: got }));
// eslint-disable-next-line @typescript-eslint/no-var-requires
const Prometheus = require(path.join(pluginDir, 'lib')).default;

describe('prometheus plugin | outbound host check', () => {
  const originalEdition = process.env.TOOLJET_EDITION;
  const query = { operation: 'instant_query', iq_query: 'up' };

  beforeEach(() => {
    got.mockClear();
    process.env.TOOLJET_EDITION = 'ce';
  });

  afterAll(() => {
    if (originalEdition === undefined) delete process.env.TOOLJET_EDITION;
    else process.env.TOOLJET_EDITION = originalEdition;
  });

  it('sends a query to a public server with redirect and connect-time checks attached', async () => {
    await new Prometheus().run({ server_url: 'http://93.184.215.14:9090' }, query, 'data-source');

    expect(got).toHaveBeenCalledWith(
      'http://93.184.215.14:9090/api/v1/query',
      expect.objectContaining({
        lookup: expect.any(Function),
        hooks: expect.objectContaining({ beforeRedirect: expect.any(Array) }),
      })
    );
  });

  it('refuses a query to a blocked server address, and sends nothing', async () => {
    await expect(new Prometheus().run({ server_url: 'http://169.254.169.254' }, query, 'data-source')).rejects.toThrow(
      'Query could not be completed'
    );
    expect(got).not.toHaveBeenCalled();
  });

  it('fails the connection test for a blocked server address, and sends nothing', async () => {
    await expect(new Prometheus().testConnection({ server_url: 'http://169.254.169.254' })).resolves.toMatchObject({
      status: 'failed',
    });
    expect(got).not.toHaveBeenCalled();
  });
});
