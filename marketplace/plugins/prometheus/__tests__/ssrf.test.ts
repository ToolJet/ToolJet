/**
 * The Prometheus connector requests a user-configured server_url. It goes through ToolJet's SSRF policy:
 * the URL itself, every redirect and the DNS answer it connects to. A Prometheus on the same host (loopback) is
 * reachable as `localhost` on CE, and on EE only when the administrator allowlists it; Cloud never reaches it.
 *
 * The policy is switched on explicitly here, every refusal is asserted by the policy's own message (a timeout or
 * an unreachable host would fail differently), and the only server contacted is the local one below: a blocked
 * address is refused before any connection is opened.
 */
import * as http from 'http';
import { AddressInfo, BlockList } from 'net';
import { QueryError } from '@tooljet-marketplace/common';
import Prometheus from '../lib';

const METRICS = { status: 'success', data: { resultType: 'vector', result: [] } };
const METADATA = 'http://169.254.169.254';

const BLOCKED_METADATA = /Requests to 169\.254\.169\.254 are blocked because it/;
const BLOCKED_LOOPBACK = /Requests to 127\.0\.0\.1 are blocked because it/;
const BLOCKED_LOCALHOST = /Requests to localhost are blocked because it/;
const BLOCKED_REDIRECT = /Redirect to http:\/\/169\.254\.169\.254\/latest\/meta-data\/ was blocked/;

describe('Prometheus connector SSRF protection', () => {
  const ENV_KEYS = ['SSRF_PROTECTION_ENABLED', 'TOOLJET_EDITION'] as const;
  const savedEnv: Partial<Record<(typeof ENV_KEYS)[number], string>> = {};
  beforeAll(() => {
    ENV_KEYS.forEach((key) => (savedEnv[key] = process.env[key]));
    process.env.SSRF_PROTECTION_ENABLED = 'true';
    delete process.env.TOOLJET_EDITION; // self-hosted CE unless a describe below says otherwise
  });
  afterAll(() => {
    ENV_KEYS.forEach((key) =>
      savedEnv[key] === undefined ? delete process.env[key] : (process.env[key] = savedEnv[key])
    );
  });

  let server: http.Server;
  let port: number;
  let loopbackUrl: string;
  let localhostUrl: string;

  beforeAll(async () => {
    server = http.createServer((req, res) => {
      if (req.url.startsWith('/redirect')) {
        // An allowed host bouncing the request to the cloud metadata address.
        res.writeHead(302, { location: `${METADATA}/latest/meta-data/` });
        return res.end();
      }
      res.writeHead(200, { 'content-type': 'application/json' });
      res.end(JSON.stringify(METRICS));
    });
    await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
    port = (server.address() as AddressInfo).port;
    loopbackUrl = `http://127.0.0.1:${port}`;
    localhostUrl = `http://localhost:${port}`;
  });

  afterAll(() => new Promise((resolve) => server.close(resolve)));

  const instantQuery = (server_url: string, iq_requestMethod = 'get') =>
    new Prometheus().run(
      { server_url } as any,
      { operation: 'instant_query', iq_query: 'up', iq_requestMethod } as any,
      'data-source-id'
    );

  describe('on a self-hosted CE install', () => {
    it.each(['get', 'post'])('still queries a Prometheus on localhost (%s)', async (method) => {
      await expect(instantQuery(localhostUrl, method)).resolves.toMatchObject({ status: 'ok', data: METRICS });
    });

    it('still runs a range query against localhost', async () => {
      const query = new Prometheus().run(
        { server_url: localhostUrl } as any,
        { operation: 'range_query', rq_query: 'up', rq_start: '1', rq_end: '2', rq_step: '1' } as any,
        'data-source-id'
      );
      await expect(query).resolves.toMatchObject({ status: 'ok' });
    });

    it('still passes the connection test for localhost', async () => {
      await expect(new Prometheus().testConnection({ server_url: localhostUrl } as any)).resolves.toMatchObject({
        status: 'ok',
      });
    });

    it('refuses a 127.0.0.1 literal, which is not on the default allowlist', async () => {
      const query = instantQuery(loopbackUrl);
      await expect(query).rejects.toBeInstanceOf(QueryError);
      await expect(query).rejects.toMatchObject({ message: expect.stringMatching(BLOCKED_LOOPBACK) });
    });

    it('refuses the cloud metadata address', async () => {
      const query = instantQuery(METADATA);
      await expect(query).rejects.toBeInstanceOf(QueryError);
      await expect(query).rejects.toMatchObject({ message: expect.stringMatching(BLOCKED_METADATA) });
    });

    it('refuses a redirect to the cloud metadata address', async () => {
      const query = instantQuery(`${localhostUrl}/redirect`);
      await expect(query).rejects.toBeInstanceOf(QueryError);
      // The connector's message is generic here; the policy's reason is the QueryError description.
      await expect(query).rejects.toMatchObject({ description: expect.stringMatching(BLOCKED_REDIRECT) });
    });

    it('fails the connection test for the cloud metadata address', async () => {
      await expect(new Prometheus().testConnection({ server_url: METADATA } as any)).resolves.toMatchObject({
        status: 'failed',
        message: expect.stringMatching(BLOCKED_METADATA),
      });
    });
  });

  describe('on EE with the protection on (the administrator runtime config)', () => {
    const KEY = '__TOOLJET_SSRF_RUNTIME_CONFIG__';
    const allowlist = (...ranges: string[]) => {
      const allowedRanges = new BlockList();
      ranges.forEach((cidr) => allowedRanges.addSubnet(cidr.split('/')[0], Number(cidr.split('/')[1]), 'ipv4'));
      (globalThis as any)[KEY] = { enabled: true, allowedHostnames: new Set<string>(), allowedRanges };
    };
    afterEach(() => delete (globalThis as any)[KEY]);

    it('refuses loopback that the administrator did not allowlist', async () => {
      allowlist('10.0.4.0/24');
      await expect(instantQuery(loopbackUrl)).rejects.toMatchObject({
        message: expect.stringMatching(BLOCKED_LOOPBACK),
      });
      await expect(instantQuery(localhostUrl)).rejects.toMatchObject({
        message: expect.stringMatching(BLOCKED_LOCALHOST),
      });
    });

    it('queries a loopback Prometheus once the administrator allowlists it', async () => {
      allowlist('127.0.0.0/8');
      await expect(instantQuery(loopbackUrl)).resolves.toMatchObject({ status: 'ok', data: METRICS });
    });
  });

  describe('on Cloud', () => {
    const edition = process.env.TOOLJET_EDITION;
    beforeEach(() => (process.env.TOOLJET_EDITION = 'cloud'));
    afterEach(() => {
      if (edition === undefined) delete process.env.TOOLJET_EDITION;
      else process.env.TOOLJET_EDITION = edition;
    });

    it('refuses a loopback address', async () => {
      const query = instantQuery(loopbackUrl);
      await expect(query).rejects.toBeInstanceOf(QueryError);
      await expect(query).rejects.toMatchObject({ message: expect.stringMatching(BLOCKED_LOOPBACK) });
    });

    it('fails the connection test for a loopback address', async () => {
      await expect(new Prometheus().testConnection({ server_url: loopbackUrl } as any)).resolves.toMatchObject({
        status: 'failed',
        message: expect.stringMatching(BLOCKED_LOOPBACK),
      });
    });
  });
});
