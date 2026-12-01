/**
 * @jest-environment ./packages/mcp/__tests__/helpers/node-web-environment.js
 */
import http from 'http';
import * as net from 'net';
import { AddressInfo } from 'net';
import Mcp from '../lib';
import { createMcpFetch } from '../lib/fetch';
import { clearSsrf, strictSsrf } from './helpers/ssrf';

// The URL check is stubbed out so these tests exercise only the connect-time (DNS lookup) guard.
jest.mock('@tooljet-plugins/common', () => ({
  ...jest.requireActual('@tooljet-plugins/common'),
  validateUrlForSSRF: jest.fn(),
}));

let server: http.Server;
let base: string;
let hits = 0;

beforeAll(async () => {
  server = http.createServer((_req, res) => {
    hits += 1;
    res.writeHead(200, { 'content-type': 'application/json' }).end('{"ok":true}');
  });
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
  base = `http://localhost:${(server.address() as AddressInfo).port}`;
});

afterAll(async () => {
  clearSsrf();
  await new Promise<void>((resolve) => server.close(() => resolve()));
});

beforeEach(() => {
  hits = 0;
});

const allowLocalhostByName = () => {
  const ranges = new net.BlockList();
  ranges.addAddress('127.0.0.1');
  (globalThis as Record<string, unknown>)['__TOOLJET_SSRF_RUNTIME_CONFIG__'] = {
    enabled: true,
    allowedHostnames: new Set<string>(['localhost']),
    allowedRanges: ranges,
  };
};

describe('createMcpFetch connect-time guard', () => {
  it('should block a hostname resolving to loopback at DNS lookup, before connecting', async () => {
    strictSsrf();
    const { fetch } = createMcpFetch();
    await expect(fetch(`${base}/ok`)).rejects.toMatchObject({ cause: { code: 'SSRF_BLOCKED' } });
    expect(hits).toBe(0);
  });

  it('should apply the current SSRF config on each new connection, not the first one seen', async () => {
    allowLocalhostByName();
    const first = createMcpFetch();
    expect((await first.fetch(`${base}/ok`)).status).toBe(200);
    expect(hits).toBe(1);

    strictSsrf();
    const second = createMcpFetch();
    await expect(second.fetch(`${base}/ok`)).rejects.toMatchObject({ cause: { code: 'SSRF_BLOCKED' } });
    expect(hits).toBe(1);
  });
});

describe('testConnection with the connect-time guard', () => {
  it('should report the SSRF reason, not "fetch failed", when the block happens at DNS lookup', async () => {
    // A server of its own, so no pooled connection from the tests above skips the lookup.
    let mcpHits = 0;
    const mcp = http.createServer((_req, res) => {
      mcpHits += 1;
      res.writeHead(404).end();
    });
    await new Promise<void>((resolve) => mcp.listen(0, '127.0.0.1', resolve));
    try {
      strictSsrf();
      const url = `http://localhost:${(mcp.address() as AddressInfo).port}/mcp`;
      await expect(new Mcp().testConnection({ url, auth_type: 'none' })).resolves.toEqual({
        status: 'failed',
        message: expect.stringContaining('resolves to a private network address'),
      });
      expect(mcpHits).toBe(0);
    } finally {
      await new Promise<void>((resolve) => mcp.close(() => resolve()));
    }
  });
});
