/**
 * @jest-environment ./packages/mcp/__tests__/helpers/node-web-environment.js
 */
import net, { AddressInfo } from 'net';
import Mcp from '../lib';
import { isListenStreamRequest, requestHeaders, shouldFallBackToSse } from '../lib/session';
import { StreamableHTTPError } from '@modelcontextprotocol/sdk/client/streamableHttp.js';
import { allowLoopback, clearSsrf, strictSsrf } from './helpers/ssrf';
import { startTestMcpServer, TestMcpServer, TOOLS } from './helpers/test-mcp-server';

const service = new Mcp();
let open: TestMcpServer;
let secured: TestMcpServer;

beforeAll(async () => {
  open = await startTestMcpServer();
  secured = await startTestMcpServer({ bearerToken: 'right-secret' });
});

afterAll(async () => {
  clearSsrf();
  await open.close();
  await secured.close();
});

beforeEach(() => {
  allowLoopback();
  open.requests.length = 0;
  secured.requests.length = 0;
});

describe('requestHeaders', () => {
  it('should build headers for each auth type and skip blank header names', () => {
    expect(requestHeaders({ url: 'x', auth_type: 'none', bearer_token: 'ignored' })).toEqual({});
    expect(requestHeaders({ url: 'x', auth_type: 'bearer', bearer_token: 'tok' })).toEqual({
      Authorization: 'Bearer tok',
    });
    expect(
      requestHeaders({
        url: 'x',
        auth_type: 'headers',
        headers: [
          [' X-Api-Key ', 'k1'],
          ['', 'dropped'],
        ],
      })
    ).toEqual({ 'X-Api-Key': 'k1' });
  });
});

describe('shouldFallBackToSse', () => {
  it('should fall back on 4xx except 401, 403 and 429', () => {
    expect(shouldFallBackToSse(new StreamableHTTPError(404, 'x'))).toBe(true);
    expect(shouldFallBackToSse(new StreamableHTTPError(405, 'x'))).toBe(true);
    expect(shouldFallBackToSse(new StreamableHTTPError(400, 'x'))).toBe(true);
    expect(shouldFallBackToSse(new StreamableHTTPError(401, 'x'))).toBe(false);
    expect(shouldFallBackToSse(new StreamableHTTPError(429, 'x'))).toBe(false);
    expect(shouldFallBackToSse(new StreamableHTTPError(500, 'x'))).toBe(false);
    expect(shouldFallBackToSse(new Error('fetch failed'))).toBe(false);
  });
});

describe('isListenStreamRequest', () => {
  it('should block a GET without Last-Event-ID but let a resumption GET through, in every header form', () => {
    expect(isListenStreamRequest({ method: 'GET', headers: new Headers({ accept: 'text/event-stream' }) })).toBe(true);
    expect(isListenStreamRequest({ method: 'GET' })).toBe(true);
    expect(isListenStreamRequest({ method: 'GET', headers: new Headers({ 'last-event-id': '1' }) })).toBe(false);
    expect(isListenStreamRequest({ method: 'GET', headers: { 'Last-Event-ID': '1' } })).toBe(false);
    expect(isListenStreamRequest({ method: 'get', headers: [['last-event-id', '1']] })).toBe(false);
    expect(isListenStreamRequest({ method: 'POST' })).toBe(false);
  });
});

describe('testConnection', () => {
  it('should not open the optional GET listen stream on Streamable HTTP', async () => {
    await service.testConnection({ url: open.url('/mcp'), auth_type: 'none' });
    expect(open.requests.length).toBeGreaterThan(0);
    expect(open.requests.filter((r) => r.method === 'GET')).toEqual([]);
  });

  it('should connect over Streamable HTTP and count every tool across pages', async () => {
    await expect(service.testConnection({ url: open.url('/mcp'), auth_type: 'none' })).resolves.toEqual({
      status: 'ok',
      message: `Connected, ${TOOLS.length} tools`,
    });
  });

  it('should fall back to SSE when the endpoint refuses Streamable HTTP', async () => {
    await expect(service.testConnection({ url: open.url('/sse'), auth_type: 'none' })).resolves.toMatchObject({
      status: 'ok',
    });
    expect(open.requests.map((r) => `${r.method} ${r.path}`)).toEqual(
      expect.arrayContaining(['POST /sse', 'GET /sse', 'POST /messages'])
    );
  });

  it('should send the bearer token', async () => {
    await expect(
      service.testConnection({ url: secured.url('/mcp'), auth_type: 'bearer', bearer_token: 'right-secret' })
    ).resolves.toMatchObject({ status: 'ok' });
  });

  it('should send custom headers on both SSE requests', async () => {
    await service.testConnection({ url: open.url('/sse'), auth_type: 'headers', headers: [['X-Api-Key', 'k1']] });
    const sse = open.requests.filter((r) => r.path === '/sse' && r.method === 'GET');
    const posts = open.requests.filter((r) => r.path === '/messages');
    expect(sse[0].headers['x-api-key']).toBe('k1');
    expect(posts[0].headers['x-api-key']).toBe('k1');
  });

  it('should report rejected credentials without echoing the token', async () => {
    const result = await service.testConnection({
      url: secured.url('/mcp'),
      auth_type: 'bearer',
      bearer_token: 'wrong-secret',
    });
    expect(result).toEqual({
      status: 'failed',
      message: 'The MCP server rejected the credentials (401). Check the bearer token or headers.',
    });
    expect(JSON.stringify(result)).not.toContain('wrong-secret');
  });

  it('should say when the URL is not an MCP server', async () => {
    const url = open.url('/not-mcp');
    await expect(service.testConnection({ url, auth_type: 'none' })).resolves.toEqual({
      status: 'failed',
      message: `${url} doesn't look like an MCP server (no Streamable HTTP or SSE endpoint)`,
    });
  });

  it('should not echo the query string or fragment when the URL is not an MCP server', async () => {
    const url = `${open.url('/not-mcp')}?api_key=secret#frag`;
    const result = await service.testConnection({ url, auth_type: 'none' });
    expect(result).toEqual({
      status: 'failed',
      message: `${open.url('/not-mcp')} doesn't look like an MCP server (no Streamable HTTP or SSE endpoint)`,
    });
    const text = JSON.stringify(result);
    for (const leaked of ['api_key', 'secret', 'frag']) expect(text).not.toContain(leaked);
  });

  it('should refuse a URL with a username or password before connecting', async () => {
    const url = open.url('/mcp').replace('http://', 'http://user:s3cret@');
    const result = await service.testConnection({ url, auth_type: 'none' });
    expect(result).toEqual({
      status: 'failed',
      message: 'Remove the username and password from the server URL; use a bearer token or custom headers instead',
    });
    expect(JSON.stringify(result)).not.toContain('s3cret');
    expect(open.requests).toHaveLength(0);
  });

  it('should name only the header when a bearer token has an invalid character', async () => {
    const result = await service.testConnection({
      url: open.url('/mcp'),
      auth_type: 'bearer',
      bearer_token: 'tok-secret\nmore',
    });
    expect(result).toEqual({ status: 'failed', message: 'The bearer token has an invalid character' });
    expect(JSON.stringify(result)).not.toContain('tok-secret');
  });

  it('should name only the header when a custom header value has a control character', async () => {
    const result = await service.testConnection({
      url: open.url('/mcp'),
      auth_type: 'headers',
      headers: [['X-Api-Key', 'key-secret\u0000x']],
    });
    expect(result).toEqual({ status: 'failed', message: 'Header "X-Api-Key" has an invalid value' });
    expect(JSON.stringify(result)).not.toContain('key-secret');
  });

  it('should reject an invalid header name', async () => {
    const result = await service.testConnection({
      url: open.url('/mcp'),
      auth_type: 'headers',
      headers: [['Bad Name', 'v']],
    });
    expect(result).toEqual({ status: 'failed', message: 'Header "Bad Name" has an invalid name' });
  });

  it('should refuse a redirect', async () => {
    const result = await service.testConnection({ url: open.url('/moved'), auth_type: 'none' });
    expect(result.status).toBe('failed');
    expect(result.message).toMatch(/^The MCP server redirected to 127\.0\.0\.1:\d+; redirects are not followed$/);
  });

  it('should report an unreachable server', async () => {
    const probe = net.createServer();
    await new Promise<void>((resolve) => probe.listen(0, '127.0.0.1', resolve));
    const { port } = probe.address() as AddressInfo;
    await new Promise<void>((resolve) => probe.close(() => resolve()));
    const result = await service.testConnection({ url: `http://127.0.0.1:${port}/mcp`, auth_type: 'none' });
    expect(result).toEqual({
      status: 'failed',
      message: `Couldn't reach the MCP server at 127.0.0.1:${port} (ECONNREFUSED)`,
    });
  });

  it('should reject an invalid URL', async () => {
    await expect(service.testConnection({ url: 'not a url', auth_type: 'none' })).resolves.toEqual({
      status: 'failed',
      message: 'Enter a valid http or https MCP server URL',
    });
  });

  it('should apply the SSRF rules before connecting', async () => {
    strictSsrf();
    await expect(service.testConnection({ url: open.url('/mcp'), auth_type: 'none' })).resolves.toEqual({
      status: 'failed',
      message: expect.stringContaining('private network address'),
    });
    expect(open.requests).toHaveLength(0);
    await expect(service.testConnection({ url: 'http://169.254.169.254/mcp', auth_type: 'none' })).resolves.toEqual({
      status: 'failed',
      message: expect.stringContaining('private network address'),
    });
  });
});

describe('listTools', () => {
  it('should list every tool with its schema through invokeMethod', async () => {
    const tools = (await service.invokeMethod('listTools', {}, { url: open.url('/mcp'), auth_type: 'none' })) as Array<{
      name: string;
      description: string;
      inputSchema: unknown;
    }>;
    expect(tools.map((t) => t.name)).toEqual(TOOLS.map((t) => t.name));
    expect(tools[0]).toEqual({
      name: 'echo',
      description: 'Echo the arguments back',
      inputSchema: TOOLS[0].inputSchema,
    });
  });

  it('should say the server did not list its tools in time when the deadline passes', async () => {
    const slow = await startTestMcpServer({ listDelayMs: 1_500 });
    try {
      await expect(service.listTools({ url: slow.url('/mcp'), auth_type: 'none' }, 200)).rejects.toThrow(
        'The MCP server did not list its tools in time'
      );
    } finally {
      await slow.close();
    }
  });

  it('should not wait on a session DELETE the server never answers', async () => {
    const started = Date.now();
    const tools = await service.listTools({ url: open.url('/mcp-session'), auth_type: 'none' }, 200);
    expect(tools.map((t) => t.name)).toEqual(TOOLS.map((t) => t.name));
    expect(Date.now() - started).toBeLessThan(3_000);
    expect(open.requests.some((r) => r.method === 'DELETE' && r.path === '/mcp-session')).toBe(true);
  }, 10_000);

  it('should fail rather than return a partial list when the server has more pages than ToolJet reads', async () => {
    await expect(service.listTools({ url: open.url('/endless'), auth_type: 'none' })).rejects.toThrow(
      'The MCP server lists more tools than ToolJet reads (20 pages)'
    );
  });

  it('should reject unknown methods', async () => {
    await expect(service.invokeMethod('dropEverything', {}, { url: open.url('/mcp') })).rejects.toThrow(
      'Method dropEverything is not supported'
    );
  });
});
