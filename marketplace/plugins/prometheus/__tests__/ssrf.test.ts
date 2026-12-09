/**
 * The Prometheus connector requests a user-configured server_url. It goes through ToolJet's SSRF policy:
 * the URL itself, every redirect and the DNS answer it connects to. Self-hosted installs can reach a
 * Prometheus on the same host (loopback); Cloud cannot.
 */
import * as http from 'http';
import { AddressInfo } from 'net';
import { QueryError } from '@tooljet-marketplace/common';
import Prometheus from '../lib';

const METRICS = { status: 'success', data: { resultType: 'vector', result: [] } };
const METADATA = 'http://169.254.169.254';

describe('Prometheus connector SSRF protection', () => {
  let server: http.Server;
  let port: number;
  let loopbackUrl: string;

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
  });

  afterAll(() => new Promise((resolve) => server.close(resolve)));

  const instantQuery = (server_url: string, iq_requestMethod = 'get') =>
    new Prometheus().run(
      { server_url } as any,
      { operation: 'instant_query', iq_query: 'up', iq_requestMethod } as any,
      'data-source-id'
    );

  describe('on a self-hosted install', () => {
    it.each(['get', 'post'])('still queries a Prometheus on a loopback address (%s)', async (method) => {
      await expect(instantQuery(loopbackUrl, method)).resolves.toMatchObject({ status: 'ok', data: METRICS });
    });

    it('still runs a range query against a loopback address', async () => {
      const query = new Prometheus().run(
        { server_url: loopbackUrl } as any,
        { operation: 'range_query', rq_query: 'up', rq_start: '1', rq_end: '2', rq_step: '1' } as any,
        'data-source-id'
      );
      await expect(query).resolves.toMatchObject({ status: 'ok' });
    });

    it('still passes the connection test for a loopback address', async () => {
      await expect(new Prometheus().testConnection({ server_url: loopbackUrl } as any)).resolves.toMatchObject({
        status: 'ok',
      });
    });

    it('refuses the cloud metadata address', async () => {
      await expect(instantQuery(METADATA)).rejects.toBeInstanceOf(QueryError);
    });

    it('refuses a redirect to the cloud metadata address', async () => {
      await expect(instantQuery(`${loopbackUrl}/redirect`)).rejects.toBeInstanceOf(QueryError);
    });

    it('fails the connection test for the cloud metadata address', async () => {
      await expect(new Prometheus().testConnection({ server_url: METADATA } as any)).resolves.toMatchObject({
        status: 'failed',
      });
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
      await expect(instantQuery(loopbackUrl)).rejects.toBeInstanceOf(QueryError);
    });

    it('fails the connection test for a loopback address', async () => {
      await expect(new Prometheus().testConnection({ server_url: loopbackUrl } as any)).resolves.toMatchObject({
        status: 'failed',
      });
    });
  });
});
