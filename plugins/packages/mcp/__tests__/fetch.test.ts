/**
 * @jest-environment ./packages/mcp/__tests__/helpers/node-web-environment.js
 */
import http from 'http';
import { AddressInfo } from 'net';
import { createMcpFetch, McpRedirectError } from '../lib/fetch';
import { allowLoopback, clearSsrf, strictSsrf } from './helpers/ssrf';

let server: http.Server;
let base: string;
let hits = 0;

beforeAll(async () => {
  server = http.createServer((req, res) => {
    hits += 1;
    if (req.url === '/moved') {
      res.writeHead(302, { location: 'http://169.254.169.254/latest' }).end();
      return;
    }
    if (req.url === '/big') {
      res.writeHead(200, { 'content-type': 'text/plain' }).end('x'.repeat(50_000));
      return;
    }
    if (req.url === '/bad-location') {
      res.writeHead(302, { location: 'http://[::1' }).end();
      return;
    }
    res.writeHead(200, { 'content-type': 'application/json' }).end('{"ok":true}');
  });
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
  base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
});

afterAll(async () => {
  clearSsrf();
  await new Promise<void>((resolve) => server.close(() => resolve()));
});

beforeEach(() => {
  hits = 0;
  allowLoopback();
});

describe('createMcpFetch', () => {
  it('should fetch an allowlisted host', async () => {
    const { fetch } = createMcpFetch();
    const response = await fetch(`${base}/ok`);
    expect(response.status).toBe(200);
    expect(await response.json()).toEqual({ ok: true });
  });

  it('should refuse a loopback host when it is not allowlisted, before sending anything', async () => {
    strictSsrf();
    const { fetch } = createMcpFetch();
    await expect(fetch(`${base}/ok`)).rejects.toThrow('blocked because it is a private network address');
    expect(hits).toBe(0);
  });

  it('should refuse the cloud metadata address', async () => {
    const { fetch } = createMcpFetch();
    await expect(fetch('http://169.254.169.254/latest/meta-data')).rejects.toThrow(
      'blocked because it is a private network address'
    );
    expect(hits).toBe(0);
  });

  it('should refuse redirects and name the target host', async () => {
    const { fetch } = createMcpFetch();
    const attempt = fetch(`${base}/moved`);
    await expect(attempt).rejects.toBeInstanceOf(McpRedirectError);
    await expect(fetch(`${base}/moved`)).rejects.toThrow(
      'The MCP server redirected to 169.254.169.254; redirects are not followed'
    );
  });

  it('should surface a redirect with a malformed location as a redirect error naming the request host', async () => {
    const { fetch } = createMcpFetch();
    await expect(fetch(`${base}/bad-location`)).rejects.toThrow(
      `The MCP server redirected to ${new URL(base).host}; redirects are not followed`
    );
  });

  it('should stop reading a response past the byte cap and report it', async () => {
    const { fetch, exceeded } = createMcpFetch({ maxResponseBytes: 10_000 });
    const response = await fetch(`${base}/big`);
    await expect(response.text()).rejects.toThrow('larger than the 10000 bytes allowed');
    expect(exceeded()).toBe(true);
  });

  it('should count bytes across responses and leave small ones alone', async () => {
    const { fetch, exceeded } = createMcpFetch({ maxResponseBytes: 10_000 });
    expect(await (await fetch(`${base}/ok`)).json()).toEqual({ ok: true });
    expect(exceeded()).toBe(false);
  });
});
