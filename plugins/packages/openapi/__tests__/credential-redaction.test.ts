/**
 * The OpenAPI connector returns request diagnostics with a query result. Like the REST API connector, they
 * leave out the data source's credentials, which are added to the request just before it is sent.
 */
import * as http from 'http';
import { AddressInfo } from 'net';
import Openapi from '../lib';

const SECRET = 'tj-secret-credential-value';

describe('OpenAPI request diagnostics never return the data source credentials', () => {
  let server: http.Server;
  let host: string;
  let seenRequests: http.IncomingMessage[];

  beforeAll(async () => {
    server = http.createServer((req, res) => {
      seenRequests.push(req);
      const status = req.url.startsWith('/fail') ? 400 : 200;
      res.writeHead(status, { 'content-type': 'application/json' });
      res.end(JSON.stringify({ ok: status === 200 }));
    });
    await new Promise<void>((resolve) => server.listen(0, 'localhost', resolve));
    host = `http://localhost:${(server.address() as AddressInfo).port}`;
  });

  beforeEach(() => {
    seenRequests = [];
  });

  afterAll(() => new Promise((resolve) => server.close(resolve)));

  const run = (path: string, sourceOptions: Record<string, unknown>) =>
    new Openapi().run(
      { host, ...sourceOptions } as any,
      {
        host,
        path,
        operation: 'get',
        params: { request: {}, query: { page: '1' }, header: { 'x-trace': 'kept' }, path: {} },
      } as any,
      'data-source-id',
      'updated-at'
    );

  // Resolves to the query result, or to the error's diagnostic data on failure.
  const diagnostics = async (path: string, sourceOptions: Record<string, unknown>) => {
    try {
      return await run(path, sourceOptions);
    } catch (error) {
      return error.data;
    }
  };

  const authTypes: [string, Record<string, unknown>][] = [
    ['bearer', { auth_type: 'bearer', bearer_token: SECRET }],
    [
      'an API key in a custom header',
      {
        auth_type: 'apiKey',
        auth_key: 'k',
        api_keys: [{ key: 'k', in: 'header', name: 'X-Partner-Token', value: SECRET }],
      },
    ],
    [
      'an API key in the query string',
      { auth_type: 'apiKey', auth_key: 'k', api_keys: [{ key: 'k', in: 'query', name: 'access_key', value: SECRET }] },
    ],
    ['basic', { auth_type: 'basic', username: 'svc-user', password: SECRET }],
  ];

  describe.each(authTypes)('with %s auth', (_label, sourceOptions) => {
    it('still sends the credential to the API', async () => {
      await run('/ok', sourceOptions);
      const [req] = seenRequests;
      expect(JSON.stringify({ url: req.url, headers: req.headers })).toMatch(
        sourceOptions.auth_type === 'basic' ? 'Basic ' : SECRET
      );
    });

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

  it('keeps the non-secret request details', async () => {
    const result = await diagnostics('/ok', { auth_type: 'bearer', bearer_token: SECRET });
    expect(result.request.headers['x-trace']).toBe('kept');
    expect(result.request.headers.authorization).toBe('[REDACTED]');
    expect(result.request.params).toEqual({ page: '1' });
  });
});
