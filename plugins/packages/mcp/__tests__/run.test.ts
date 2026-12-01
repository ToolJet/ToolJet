/**
 * @jest-environment ./packages/mcp/__tests__/helpers/node-web-environment.js
 */
import Mcp from '../lib';
import { isMissingToolMessage, toQueryError } from '../lib/errors';
import { ErrorCode, McpError, StreamableHTTPClientTransport } from '../lib/sdk';
import { encodeModelArguments, encodeSavedTool } from '../lib/saved-tool';
import { allowLoopback, clearSsrf } from './helpers/ssrf';
import { startTestMcpServer, TestMcpServer, TOOLS } from './helpers/test-mcp-server';

const service = new Mcp();
let server: TestMcpServer;

const saved = (name: string) => {
  const tool = TOOLS.find((t) => t.name === name) ?? { name, description: '', inputSchema: { type: 'object' } };
  return { ...tool, savedAt: '2026-12-01T00:00:00.000Z' };
};
const source = () => ({ url: server.url('/mcp'), auth_type: 'none' as const });
const call = (name: string, args?: Record<string, unknown>, context?: Record<string, unknown>) =>
  service.run(source(), { savedTool: encodeSavedTool(saved(name)), arguments: args }, 'ds-1', undefined, context);

beforeAll(async () => {
  server = await startTestMcpServer();
});

afterAll(async () => {
  clearSsrf();
  await server.close();
});

beforeEach(() => allowLoopback());

describe('run', () => {
  it('should send prepared arguments and return structured content', async () => {
    await expect(call('echo', { id: '7', note: '' })).resolves.toEqual({
      status: 'ok',
      data: { received: { id: 7 } },
    });
  });

  it('should map text, plain, several blocks and images', async () => {
    await expect(call('text_json')).resolves.toEqual({ status: 'ok', data: { total: 3 } });
    await expect(call('plain')).resolves.toEqual({ status: 'ok', data: 'hello' });
    await expect(call('multi')).resolves.toEqual({ status: 'ok', data: ['one', { two: 2 }] });
    await expect(call('image')).resolves.toEqual({
      status: 'ok',
      data: { type: 'image', mimeType: 'image/png', data: 'iVBORw0KGgo=' },
    });
  });

  it('should fail with the tool text when the tool reports an error', async () => {
    await expect(call('fails')).rejects.toThrow('Invoice 9 is locked');
  });

  it('should show the server message and code for a JSON-RPC error', async () => {
    await expect(call('bad_params')).rejects.toThrow('id must be a number (MCP error -32602)');
  });

  it('should say when the saved tool is gone from the server', async () => {
    await expect(call('retired_tool')).rejects.toThrow(
      'Tool "retired_tool" isn\'t on the server any more. Refresh the tool in the query.'
    );
  });

  it('should say the saved tool is gone when the server reports it as a tool error', async () => {
    await expect(call('gone_via_mcp_server')).rejects.toThrow(
      'Tool "gone_via_mcp_server" isn\'t on the server any more. Refresh the tool in the query.'
    );
  });

  it('should ask for a tool when none is chosen', async () => {
    await expect(service.run(source(), {})).rejects.toThrow('Choose a tool for this query');
  });

  it('should ask for the tool again when the saved copy is unreadable', async () => {
    await expect(service.run(source(), { savedTool: 'not base64 !!' })).rejects.toThrow(
      "The saved tool can't be read. Choose the tool again in the query."
    );
  });

  it('should send the model arguments with pinned values winning, without coercing the model values', async () => {
    const result = await service.run(
      source(),
      {
        savedTool: encodeSavedTool(saved('echo')),
        arguments: { id: '7', note: '' },
        modelArguments: encodeModelArguments({ id: 99, note: '{{secrets.x}}', extra: '5' }),
      },
      'ds-1'
    );
    expect(result).toEqual({ status: 'ok', data: { received: { id: 7, note: '{{secrets.x}}', extra: '5' } } });
  });

  it('should not let an empty pinned value override the model argument', async () => {
    const result = await service.run(
      source(),
      {
        savedTool: encodeSavedTool(saved('echo')),
        arguments: { id: '' },
        modelArguments: encodeModelArguments({ id: 7 }),
      },
      'ds-1'
    );
    expect(result).toEqual({ status: 'ok', data: { received: { id: 7 } } });
  });

  it('should still send a required-but-empty value from a plain query without model arguments', async () => {
    await expect(call('echo', { id: '' })).resolves.toEqual({ status: 'ok', data: { received: { id: '' } } });
  });

  it('should resume a response stream the server closed gracefully', async () => {
    await expect(
      service.run({ url: server.url('/resumable'), auth_type: 'none' }, { savedTool: encodeSavedTool(saved('resume')) }, 'ds-1')
    ).resolves.toEqual({ status: 'ok', data: 'resumed' });
  }, 15_000);

  it('should fail clearly when the model arguments are unreadable', async () => {
    await expect(
      service.run(source(), { savedTool: encodeSavedTool(saved('echo')), modelArguments: 'not base64 !!' }, 'ds-1')
    ).rejects.toThrow("The agent's arguments for this tool can't be read.");
  });

  it('should stop when the query is cancelled', async () => {
    const controller = new AbortController();
    const started = Date.now();
    setTimeout(() => controller.abort(), 200);
    await expect(call('slow', {}, { signal: controller.signal })).rejects.toThrow('The query was cancelled');
    expect(Date.now() - started).toBeLessThan(3_000);
  });

  it('should reject straight away when the signal is already aborted', async () => {
    await expect(call('echo', { id: 1 }, { signal: AbortSignal.abort() })).rejects.toThrow('The query was cancelled');
  });

  it("should show a tool's own not-found text instead of the missing-tool message", async () => {
    await expect(call('lookup')).rejects.toThrow('lookup: invoice 7 not found');
    await expect(call('lookup')).rejects.not.toThrow("isn't on the server any more");
  });

  // The test server is stateless (no session id), so terminateSession never sends a DELETE; assert instead
  // that the client's transport was closed, which is what releases the connection.
  describe('closing the session', () => {
    let closeSpy: jest.SpyInstance;
    beforeEach(() => {
      closeSpy = jest.spyOn(StreamableHTTPClientTransport.prototype, 'close');
    });
    afterEach(() => closeSpy.mockRestore());

    it('should close the transport after a successful run', async () => {
      await call('plain');
      expect(closeSpy).toHaveBeenCalledTimes(1);
    });

    it('should close the transport after a tool error', async () => {
      await expect(call('fails')).rejects.toThrow('Invoice 9 is locked');
      expect(closeSpy).toHaveBeenCalledTimes(1);
    });
  });

  it('should refuse a response over the byte cap', async () => {
    await expect(call('big', {}, { maxResponseBytes: 10_000 })).rejects.toThrow(
      'The response is larger than the 10000 bytes allowed'
    );
  });

  it.each([
    ['Streamable HTTP', '/mcp'],
    ['legacy SSE', '/sse'],
  ])(
    'should fail fast when the %s connection drops mid-call',
    async (_label, path) => {
      const started = Date.now();
      await expect(
        service.run({ url: server.url(path), auth_type: 'none' }, { savedTool: encodeSavedTool(saved('drop')) }, 'ds-1')
      ).rejects.toThrow('The connection to the MCP server dropped before the tool answered');
      expect(Date.now() - started).toBeLessThan(3_000);
    },
    10_000
  );
});

describe('isMissingToolMessage', () => {
  it('should recognise the SDK server and fixture wording', () => {
    expect(isMissingToolMessage('MCP error -32602: Tool retired_tool not found', 'retired_tool')).toBe(true);
    expect(isMissingToolMessage('Unknown tool: retired_tool', 'retired_tool')).toBe(true);
    expect(isMissingToolMessage('Tool "a.b" disabled', 'a.b')).toBe(true);
  });

  it("should not treat a tool's own not-found text as a missing tool", () => {
    expect(isMissingToolMessage('search: page not found', 'search')).toBe(false);
    expect(isMissingToolMessage('Tool axb not found', 'a.b')).toBe(false);
  });

  it('should only count unknown-tool wording that names this tool', () => {
    expect(isMissingToolMessage('No such tool "retired_tool"', 'retired_tool')).toBe(true);
    expect(isMissingToolMessage('Unknown tool: child_tool', 'proxy')).toBe(false);
    expect(isMissingToolMessage('Unknown tool: proxy_v2', 'proxy')).toBe(false);
    expect(isMissingToolMessage('no such tool', 'proxy')).toBe(false);
  });
});

describe('toQueryError for cancellation', () => {
  const context = { url: 'https://mcp.example.com/mcp', phase: 'call' as const, toolName: 'orders' };

  it('should treat only the SDK cancellation as a cancelled query', () => {
    expect(
      toQueryError(new McpError(ErrorCode.RequestTimeout, 'AbortError: This operation was aborted'), context).message
    ).toBe('The query was cancelled');
  });

  it('should keep a server error that merely mentions cancelling', () => {
    expect(toQueryError(new McpError(ErrorCode.InvalidParams, 'Order 12 was cancelled'), context).message).toBe(
      'Order 12 was cancelled (MCP error -32602)'
    );
  });
});
