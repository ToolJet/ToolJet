import http from 'http';
import { randomUUID } from 'crypto';
import { AddressInfo } from 'net';
import { Server } from '@modelcontextprotocol/sdk/server/index.js';
import { StreamableHTTPServerTransport } from '@modelcontextprotocol/sdk/server/streamableHttp.js';
import { InMemoryEventStore } from '@modelcontextprotocol/sdk/examples/shared/inMemoryEventStore.js';
import { SSEServerTransport } from '@modelcontextprotocol/sdk/server/sse.js';
import { CallToolRequestSchema, ErrorCode, ListToolsRequestSchema, McpError } from '@modelcontextprotocol/sdk/types.js';

const emptyObject = { type: 'object' as const, properties: {} };

export const TOOLS = [
  {
    name: 'echo',
    description: 'Echo the arguments back',
    inputSchema: {
      type: 'object' as const,
      properties: { id: { type: 'number' }, note: { type: 'string' } },
      required: ['id'],
    },
  },
  { name: 'text_json', description: 'Returns JSON as text', inputSchema: emptyObject },
  { name: 'plain', description: 'Returns plain text', inputSchema: emptyObject },
  { name: 'multi', description: 'Returns two blocks', inputSchema: emptyObject },
  { name: 'image', description: 'Returns an image', inputSchema: emptyObject },
  { name: 'lookup', description: 'Returns a not-found tool error', inputSchema: emptyObject },
  { name: 'fails', description: 'Returns a tool error', inputSchema: emptyObject },
  { name: 'bad_params', description: 'Rejects its arguments', inputSchema: emptyObject },
  { name: 'slow', description: 'Waits until cancelled', inputSchema: emptyObject },
  { name: 'big', description: 'Returns 200 KB of text', inputSchema: emptyObject },
  { name: 'drop', description: 'Drops the connection mid-call', inputSchema: emptyObject },
  {
    name: 'resume',
    description: 'Closes its response stream gracefully; only on /resumable',
    inputSchema: emptyObject,
  },
  {
    name: 'drop_resume',
    description: 'Drops the connection, then answers; only on /resumable',
    inputSchema: emptyObject,
  },
];
const PAGE_SIZE = 5;

// Server-side waits end when the request is cancelled or its connection closes, so no timer outlives a test.
const waitOrAbort = (ms: number, signal: AbortSignal): Promise<void> =>
  new Promise<void>((resolve) => {
    const done = () => {
      clearTimeout(timer);
      signal.removeEventListener('abort', done);
      resolve();
    };
    const timer = setTimeout(done, ms);
    signal.addEventListener('abort', done);
  });

function buildServer(listDelayMs = 0, dropConnection?: () => void): Server {
  const server = new Server({ name: 'tooljet-test', version: '1.0.0' }, { capabilities: { tools: {}, logging: {} } });
  server.setRequestHandler(ListToolsRequestSchema, async (request, extra) => {
    if (listDelayMs) await waitOrAbort(listDelayMs, extra.signal);
    const start = request.params?.cursor ? Number(request.params.cursor) : 0;
    const next = start + PAGE_SIZE < TOOLS.length ? String(start + PAGE_SIZE) : undefined;
    return { tools: TOOLS.slice(start, start + PAGE_SIZE), ...(next ? { nextCursor: next } : {}) };
  });
  server.setRequestHandler(CallToolRequestSchema, async (request, extra) => {
    const args = request.params.arguments ?? {};
    switch (request.params.name) {
      case 'echo':
        return { content: [{ type: 'text', text: JSON.stringify(args) }], structuredContent: { received: args } };
      case 'text_json':
        return { content: [{ type: 'text', text: '{"total":3}' }] };
      case 'plain':
        return { content: [{ type: 'text', text: 'hello' }] };
      case 'multi':
        return {
          content: [
            { type: 'text', text: 'one' },
            { type: 'text', text: '{"two":2}' },
          ],
        };
      case 'image':
        return { content: [{ type: 'image', data: 'iVBORw0KGgo=', mimeType: 'image/png' }] };
      case 'fails':
        return { content: [{ type: 'text', text: 'Invoice 9 is locked' }], isError: true };
      case 'lookup':
        return { content: [{ type: 'text', text: 'lookup: invoice 7 not found' }], isError: true };
      case 'gone_via_mcp_server':
        // How the SDK's McpServer reports a tool it doesn't have: an isError result, not a JSON-RPC error.
        return {
          content: [{ type: 'text', text: 'MCP error -32602: Tool gone_via_mcp_server not found' }],
          isError: true,
        };
      case 'bad_params':
        throw new McpError(ErrorCode.InvalidParams, 'id must be a number');
      case 'slow':
        await waitOrAbort(5_000, extra.signal);
        return { content: [] };
      case 'drop':
        // Open the response stream first, then cut the connection so the response can never arrive.
        await extra.sendNotification({ method: 'notifications/message', params: { level: 'info', data: 'working' } });
        await new Promise((resolve) => setTimeout(resolve, 20)); // let the notification reach the client
        dropConnection?.();
        await waitOrAbort(5_000, extra.signal);
        return { content: [] };
      case 'resume':
        // Close the POST response stream gracefully after the priming event; the client must resume it with GET.
        await extra.sendNotification({ method: 'notifications/message', params: { level: 'info', data: 'working' } });
        extra.closeSSEStream?.();
        await new Promise((resolve) => setTimeout(resolve, 200));
        return { content: [{ type: 'text', text: 'resumed' }] };
      case 'drop_resume':
        // Cut the connection after the priming event, then answer; the client must resume with GET.
        await extra.sendNotification({ method: 'notifications/message', params: { level: 'info', data: 'working' } });
        await new Promise((resolve) => setTimeout(resolve, 20)); // let the notification reach the client
        dropConnection?.();
        await new Promise((resolve) => setTimeout(resolve, 200));
        return { content: [{ type: 'text', text: 'resumed' }] };
      case 'big':
        return { content: [{ type: 'text', text: 'x'.repeat(200_000) }] };
      default:
        throw new McpError(ErrorCode.InvalidParams, `Tool ${request.params.name} not found`);
    }
  });
  return server;
}

/** Every page of tools says there is another one. */
function buildEndlessServer(): Server {
  const server = new Server({ name: 'tooljet-endless', version: '1.0.0' }, { capabilities: { tools: {} } });
  server.setRequestHandler(ListToolsRequestSchema, async (request) => {
    const page = request.params?.cursor ? Number(request.params.cursor) : 0;
    return { tools: [{ name: `tool_${page}`, inputSchema: emptyObject }], nextCursor: String(page + 1) };
  });
  return server;
}

export type RecordedRequest = { method: string; path: string; headers: http.IncomingHttpHeaders };
export type TestMcpServer = { url: (path?: string) => string; requests: RecordedRequest[]; close: () => Promise<void> };

export async function startTestMcpServer(
  options: { bearerToken?: string; listDelayMs?: number } = {}
): Promise<TestMcpServer> {
  const requests: RecordedRequest[] = [];
  const sseTransports = new Map<string, SSEServerTransport>();
  const resumable = new Map<string, StreamableHTTPServerTransport>();
  let resumablePost: http.ServerResponse | undefined;
  const sessions = new Map<string, StreamableHTTPServerTransport>();

  const httpServer = http.createServer(async (req, res) => {
    const { pathname, searchParams } = new URL(req.url ?? '/', 'http://127.0.0.1');
    requests.push({ method: req.method ?? '', path: pathname, headers: req.headers });

    if (options.bearerToken && req.headers.authorization !== `Bearer ${options.bearerToken}`) {
      res.writeHead(401).end('unauthorized');
      return;
    }
    if (pathname === '/mcp') {
      const transport = new StreamableHTTPServerTransport({ sessionIdGenerator: undefined });
      const server = buildServer(options.listDelayMs, () => res.socket?.destroy());
      res.on('close', () => {
        void transport.close();
        void server.close();
      });
      await server.connect(transport);
      await transport.handleRequest(req, res);
      return;
    }
    if (pathname === '/resumable') {
      // A stateful server with an event store, so a stream closed mid-call can be resumed with GET + Last-Event-ID.
      const sessionId = req.headers['mcp-session-id'];
      let transport = typeof sessionId === 'string' ? resumable.get(sessionId) : undefined;
      if (!transport) {
        const created: StreamableHTTPServerTransport = new StreamableHTTPServerTransport({
          sessionIdGenerator: () => randomUUID(),
          eventStore: new InMemoryEventStore(),
          retryInterval: 50,
          onsessioninitialized: (id) => void resumable.set(id, created),
        });
        created.onclose = () => {
          if (created.sessionId) resumable.delete(created.sessionId);
        };
        await buildServer(0, () => resumablePost?.socket?.destroy()).connect(created);
        transport = created;
      }
      if (req.method === 'POST') resumablePost = res;
      await transport.handleRequest(req, res);
      return;
    }
    if (pathname === '/mcp-session') {
      // A stateful server that issues a session id but never answers the DELETE that ends the session.
      if (req.method === 'DELETE') return;
      const sessionId = req.headers['mcp-session-id'];
      let transport = typeof sessionId === 'string' ? sessions.get(sessionId) : undefined;
      if (!transport) {
        const created: StreamableHTTPServerTransport = new StreamableHTTPServerTransport({
          sessionIdGenerator: () => randomUUID(),
          onsessioninitialized: (id) => void sessions.set(id, created),
        });
        await buildServer().connect(created);
        transport = created;
      }
      await transport.handleRequest(req, res);
      return;
    }
    if (pathname === '/endless') {
      const transport = new StreamableHTTPServerTransport({ sessionIdGenerator: undefined });
      const server = buildEndlessServer();
      res.on('close', () => {
        void transport.close();
        void server.close();
      });
      await server.connect(transport);
      await transport.handleRequest(req, res);
      return;
    }
    if (pathname === '/sse' && req.method === 'GET') {
      const transport = new SSEServerTransport('/messages', res);
      sseTransports.set(transport.sessionId, transport);
      res.on('close', () => sseTransports.delete(transport.sessionId));
      await buildServer(options.listDelayMs, () => res.socket?.destroy()).connect(transport);
      return;
    }
    if (pathname === '/sse') {
      res.writeHead(405).end();
      return;
    }
    if (pathname === '/messages' && req.method === 'POST') {
      const transport = sseTransports.get(searchParams.get('sessionId') ?? '');
      if (!transport) {
        res.writeHead(404).end();
        return;
      }
      await transport.handlePostMessage(req, res);
      return;
    }
    if (pathname === '/moved') {
      res.writeHead(302, { location: '/mcp' }).end();
      return;
    }
    res.writeHead(404).end('not found');
  });

  await new Promise<void>((resolve) => httpServer.listen(0, '127.0.0.1', resolve));
  const { port } = httpServer.address() as AddressInfo;
  return {
    url: (path = '/mcp') => `http://127.0.0.1:${port}${path}`,
    requests,
    close: async () => {
      await Promise.all([...sessions.values()].map((transport) => transport.close()));
      sessions.clear();
      await new Promise<void>((resolve) => {
        httpServer.closeAllConnections();
        httpServer.close(() => resolve());
      });
    },
  };
}
