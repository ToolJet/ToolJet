/**
 * The GraphQL connector returns request diagnostics with a query result. Like the REST API connector, they
 * leave out the data source's credentials, which are added to the request just before it is sent.
 */
import * as http from 'http';
import { AddressInfo } from 'net';
import GraphqlQueryService from '../lib';

const SECRET = 'tj-secret-credential-value';

describe('GraphQL request diagnostics never return the data source credentials', () => {
  let server: http.Server;
  let url: string;

  beforeAll(async () => {
    server = http.createServer((req, res) => {
      const status = req.url.startsWith('/fail') ? 400 : 200;
      res.writeHead(status, { 'content-type': 'application/json' });
      res.end(JSON.stringify({ data: { ok: status === 200 } }));
    });
    await new Promise<void>((resolve) => server.listen(0, 'localhost', resolve));
    url = `http://localhost:${(server.address() as AddressInfo).port}`;
  });

  afterAll(() => new Promise((resolve) => server.close(resolve)));

  // Resolves to the query result, or to the error's diagnostic data on failure.
  const diagnostics = async (path: string, sourceOptions: Record<string, unknown>) => {
    try {
      return await new GraphqlQueryService().run(
        { url: `${url}${path}`, headers: [['x-trace', 'kept']], url_params: [], ...sourceOptions },
        { query: '{ ok }' } as any,
        'data-source-id',
        'updated-at'
      );
    } catch (error) {
      return error.data;
    }
  };

  describe.each([
    ['bearer', { auth_type: 'bearer', bearer_token: SECRET }],
    ['basic', { auth_type: 'basic', username: 'svc-user', password: SECRET }],
  ])('with %s auth', (_label, sourceOptions) => {
    it('leaves it out of a successful result', async () => {
      const result = await diagnostics('/ok', sourceOptions);
      expect(result.status).toBe('ok');
      expect(JSON.stringify(result)).not.toContain(SECRET);
    });

    it('leaves it out of an HTTP error', async () => {
      const data = await diagnostics('/fail', sourceOptions);
      expect(data.responseObject.statusCode).toBe(400);
      expect(JSON.stringify(data)).not.toContain(SECRET);
    });
  });

  it('keeps the non-secret request headers in an HTTP error', async () => {
    const data = await diagnostics('/fail', { auth_type: 'bearer', bearer_token: SECRET });
    expect(data.requestObject.requestHeaders['x-trace']).toBe('kept');
    expect(data.requestObject.requestHeaders.authorization).toBe('[REDACTED]');
  });
});
