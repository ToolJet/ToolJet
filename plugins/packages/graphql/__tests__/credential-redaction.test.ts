/**
 * The GraphQL connector returns request diagnostics with a query result. Like the REST API connector, they
 * leave out the data source's credentials, which are added to the request just before it is sent.
 *
 * The local server records the Authorization header it receives, so each case proves the credential was
 * actually sent before checking that neither its plain nor its encoded form comes back in the diagnostics.
 */
import * as http from 'http';
import { AddressInfo } from 'net';
import GraphqlQueryService from '../lib';

const SECRET = 'tj-secret-credential-value';
const USERNAME = 'svc-user';

const AUTH_CASES: [string, Record<string, unknown>, string][] = [
  ['bearer', { auth_type: 'bearer', bearer_token: SECRET }, `Bearer ${SECRET}`],
  [
    'basic',
    { auth_type: 'basic', username: USERNAME, password: SECRET },
    `Basic ${Buffer.from(`${USERNAME}:${SECRET}`).toString('base64')}`,
  ],
];

describe('GraphQL request diagnostics never return the data source credentials', () => {
  let server: http.Server;
  let url: string;
  let receivedAuthorization: string | undefined;

  beforeAll(async () => {
    server = http.createServer((req, res) => {
      receivedAuthorization = req.headers.authorization;
      const status = req.url.startsWith('/fail') ? 400 : 200;
      res.writeHead(status, { 'content-type': 'application/json' });
      res.end(JSON.stringify({ data: { ok: status === 200 } }));
    });
    await new Promise<void>((resolve) => server.listen(0, 'localhost', resolve));
    url = `http://localhost:${(server.address() as AddressInfo).port}`;
  });

  beforeEach(() => {
    receivedAuthorization = undefined;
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

  // The credential's plain value and, for Basic, the encoded header value; neither may come back.
  const expectNoCredential = (returned: unknown, sentHeader: string) => {
    const json = JSON.stringify(returned);
    expect(json).not.toContain(SECRET);
    expect(json).not.toContain(sentHeader.split(' ')[1]);
  };

  describe.each(AUTH_CASES)('with %s auth', (_label, sourceOptions, sentHeader) => {
    it('sends the credential, and leaves it out of a successful result', async () => {
      const result = await diagnostics('/ok', sourceOptions);

      expect(receivedAuthorization).toBe(sentHeader);
      expect(result.status).toBe('ok');
      // Bearer is a request header and comes back redacted; Basic goes through got's username/password and is absent.
      expect([undefined, '[REDACTED]']).toContain(result.metadata.request.headers.authorization);
      expectNoCredential(result, sentHeader);
    });

    it('sends the credential, and leaves it out of an HTTP error', async () => {
      const data = await diagnostics('/fail', sourceOptions);

      expect(receivedAuthorization).toBe(sentHeader);
      expect(data.responseObject.statusCode).toBe(400);
      expect([undefined, '[REDACTED]']).toContain(data.requestObject.requestHeaders.authorization);
      expectNoCredential(data, sentHeader);
    });
  });

  it('keeps the non-secret request headers in an HTTP error', async () => {
    const data = await diagnostics('/fail', { auth_type: 'bearer', bearer_token: SECRET });
    expect(data.requestObject.requestHeaders['x-trace']).toBe('kept');
  });
});
