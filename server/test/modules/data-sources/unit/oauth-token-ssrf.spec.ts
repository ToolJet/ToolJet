import * as http from 'http';
import { AddressInfo } from 'net';
import { BadRequestException } from '@nestjs/common';
import { DataSourcesUtilService } from '../../../../src/modules/data-sources/util.service';
import { createSSRFSafeLookup, SSRF_RUNTIME_CONFIG_KEY } from '../../../../src/helpers/ssrf-protection.helper';
import { buildSSRFRuntimeConfig } from '../../../../src/helpers/ssrf-allowlist.helper';

const service = () =>
  new DataSourcesUtilService(
    null as unknown as never,
    null as unknown as never,
    null as unknown as never,
    null as unknown as never,
    null as unknown as never,
    null as unknown as never,
    null as unknown as never,
    null as unknown as never,
    null as unknown as never
  );

const publish = (enabled: boolean, allowlist: string[]) => {
  (globalThis as any)[SSRF_RUNTIME_CONFIG_KEY] = buildSSRFRuntimeConfig(enabled, allowlist);
};

type LookupResult = { err: NodeJS.ErrnoException | null; address?: unknown; family?: number };

const runLookup = (hostname: string, options: object): Promise<LookupResult> =>
  new Promise((resolve) => {
    const lookup = createSSRFSafeLookup();
    lookup(hostname, options, (err, address, family) => resolve({ err, address, family }));
  });

const originalEdition = process.env.TOOLJET_EDITION;

afterEach(() => {
  delete (globalThis as any)[SSRF_RUNTIME_CONFIG_KEY];
  if (originalEdition === undefined) delete process.env.TOOLJET_EDITION;
  else process.env.TOOLJET_EDITION = originalEdition;
});

describe('DataSourcesUtilService.fetchOAuthToken', () => {
  let server: http.Server;
  let baseUrl: string;
  const hits: string[] = [];
  // Form bodies the token endpoint received, so a test can assert which credentials actually left the server.
  const postedBodies: URLSearchParams[] = [];

  beforeAll(async () => {
    server = http.createServer((req, res) => {
      hits.push(req.url);
      let raw = '';
      req.on('data', (chunk) => (raw += chunk));
      req.on('end', () => {
        if (raw) postedBodies.push(new URLSearchParams(raw));
        if (req.url === '/redirect') {
          res.writeHead(307, { Location: '/stolen' });
          return res.end();
        }
        res.writeHead(200, { 'Content-Type': 'application/json' });
        res.end(JSON.stringify({ access_token: 'access', refresh_token: 'refresh' }));
      });
    });
    await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
    baseUrl = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
  });

  afterAll(() => new Promise((resolve) => server.close(resolve)));

  afterEach(() => {
    delete process.env.ARBITRARY_ENV_PROBE;
    delete process.env.GOOGLE_CLIENT_ID;
    delete process.env.GOOGLE_CLIENT_SECRET;
  });

  beforeEach(() => {
    hits.length = 0;
    postedBodies.length = 0;
    process.env.TOOLJET_EDITION = 'ee';
    publish(true, ['127.0.0.1']);
  });

  const fetchToken = (path: string) =>
    service().fetchOAuthToken(
      { access_token_url: `${baseUrl}${path}`, client_id: 'id', client_secret: 'secret', grant_type: 'code' },
      'code',
      'user',
      false,
      { kind: 'restapi' } as never
    );

  it('returns the token when the token endpoint answers 200', async () => {
    await expect(fetchToken('/token')).resolves.toMatchObject({ access_token: 'access', refresh_token: 'refresh' });
  });

  it('does not follow a 307 from the token endpoint, so the client secret is not re-sent', async () => {
    const result = fetchToken('/redirect');

    await expect(result).rejects.toThrow(BadRequestException);
    await expect(result).rejects.toThrow(/redirect/i);
    expect(hits).toEqual(['/redirect']);
  });

  // Managed (tooljet_app) OAuth env-var exfiltration — the generic REST-style source should never
  // reach the managed-credential lookup, which read an env var whose NAME came from the request.
  it('rejects tooljet_app managed OAuth on a non-managed kind and never calls the token endpoint', async () => {
    process.env.ARBITRARY_ENV_PROBE = 'super-secret-db-password';

    const result = service().fetchOAuthToken(
      {
        oauth_type: 'tooljet_app',
        access_token_url: `${baseUrl}/token`,
        grant_type: 'authorization_code',
        // attacker names an arbitrary server env var as the client-id/secret env key
        undefined_CLIENT_ID: 'ARBITRARY_ENV_PROBE',
        undefined_CLIENT_SECRET: 'ARBITRARY_ENV_PROBE',
      } as never,
      'code',
      'user',
      false,
      { kind: 'restapi' } as never
    );

    await expect(result).rejects.toThrow(BadRequestException);
    await expect(result).rejects.toThrow(/not supported/i);
    expect(hits).toEqual([]); // rejected before any request — the secret never left the server
  });

  it('for a managed kind, sends the provider credentials from fixed env vars, not a request-named env var', async () => {
    process.env.GOOGLE_CLIENT_ID = 'real-google-client-id';
    process.env.GOOGLE_CLIENT_SECRET = 'real-google-client-secret';
    process.env.ARBITRARY_ENV_PROBE = 'super-secret-db-password';

    await service().fetchOAuthToken(
      {
        oauth_type: 'tooljet_app',
        access_token_url: `${baseUrl}/token`,
        grant_type: 'authorization_code',
        // attacker tries to point the credential lookup at an unrelated env var
        GOOGLE_CLIENT_ID: 'ARBITRARY_ENV_PROBE',
        GOOGLE_CLIENT_SECRET: 'ARBITRARY_ENV_PROBE',
      } as never,
      'code',
      'user',
      false,
      { kind: 'googlecalendar' } as never
    );

    const body = postedBodies.at(-1);
    expect(body?.get('client_id')).toBe('real-google-client-id');
    expect(body?.get('client_secret')).toBe('real-google-client-secret');
    // the arbitrary env var's value must never be transmitted anywhere
    const transmitted = postedBodies.flatMap((b) => [...b.values()]);
    expect(transmitted).not.toContain('super-secret-db-password');
  });
});

describe('createSSRFSafeLookup', () => {
  beforeEach(() => {
    process.env.TOOLJET_EDITION = 'ee';
  });

  it('is undefined when protection is off', () => {
    publish(false, []);
    expect(createSSRFSafeLookup()).toBeUndefined();
  });

  it('rejects a hostname that resolves to 127.0.0.1 when protection is on', async () => {
    publish(true, []);
    const { err } = await runLookup('localhost', { family: 4 });

    expect(err).toMatchObject({
      code: 'SSRF_BLOCKED',
      address: '127.0.0.1',
      message: expect.stringContaining(
        'Requests to localhost are blocked because it resolves to a private network address (127.0.0.1).'
      ),
    });
  });

  it('allows the resolved address when it is allowlisted', async () => {
    publish(true, ['127.0.0.1']);

    await expect(runLookup('localhost', { family: 4 })).resolves.toMatchObject({
      err: null,
      address: '127.0.0.1',
      family: 4,
    });
  });

  it('returns the array shape for all:true lookups', async () => {
    publish(true, ['127.0.0.1']);

    const { err, address } = await runLookup('localhost', { all: true, family: 4 });

    // How many entries come back depends on the host's /etc/hosts (CI containers list localhost twice),
    // so check the array shape rather than its length.
    expect(err).toBeNull();
    expect(address).toEqual(expect.arrayContaining([{ address: '127.0.0.1', family: 4 }]));
  });

  it('rejects an all:true lookup when any resolved address is blocked', async () => {
    publish(true, []);
    const { err } = await runLookup('localhost', { all: true, family: 4 });

    expect(err).toMatchObject({ code: 'SSRF_BLOCKED' });
  });
});
