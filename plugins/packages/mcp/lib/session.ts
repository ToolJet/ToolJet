import { QueryError } from '@tooljet-plugins/common';
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import type { Transport } from '@modelcontextprotocol/sdk/shared/transport.js';
import { StreamableHTTPClientTransport, StreamableHTTPError } from '@modelcontextprotocol/sdk/client/streamableHttp.js';
import { SSEClientTransport, SseError } from '@modelcontextprotocol/sdk/client/sse.js';
import { createMcpFetch } from './fetch';
import { NotAnMcpServerError } from './errors';
import { SourceOptions } from './types';

export const CONNECT_TIMEOUT_MS = 15_000;
const CLIENT_INFO = { name: 'ToolJet', version: '1.0.0' };

export function requestHeaders(sourceOptions: SourceOptions): Record<string, string> {
  if (sourceOptions.auth_type === 'bearer' && sourceOptions.bearer_token) {
    return { Authorization: `Bearer ${sourceOptions.bearer_token}` };
  }
  if (sourceOptions.auth_type === 'headers') {
    return Object.fromEntries(
      (sourceOptions.headers ?? [])
        .filter(([name]) => typeof name === 'string' && name.trim() !== '')
        .map(([name, value]) => [name.trim(), value ?? ''])
    );
  }
  return {};
}

const httpStatus = (error: unknown): number | undefined =>
  error instanceof StreamableHTTPError || error instanceof SseError ? error.code : undefined;

/** MCP backwards compatibility: a 4xx to the Streamable HTTP POST means "try the legacy SSE transport". */
export function shouldFallBackToSse(error: unknown): boolean {
  const status = httpStatus(error);
  return typeof status === 'number' && status >= 400 && status < 500 && ![401, 403, 429].includes(status);
}

export type McpSession = { client: Client; close: () => Promise<void>; exceeded: () => boolean };

const parseServerUrl = (raw: string): URL => {
  try {
    const url = new URL(raw);
    if (url.protocol === 'http:' || url.protocol === 'https:') return url;
  } catch {
    // fall through
  }
  throw new QueryError('Enter a valid http or https MCP server URL', 'Enter a valid http or https MCP server URL', {});
};

export async function openSession(
  sourceOptions: SourceOptions,
  options: { signal?: AbortSignal; maxResponseBytes?: number }
): Promise<McpSession> {
  const url = parseServerUrl(sourceOptions.url);
  const { fetch, exceeded } = createMcpFetch({ maxResponseBytes: options.maxResponseBytes });
  const requestInit = { headers: requestHeaders(sourceOptions) };

  const connect = async (transport: Transport): Promise<Client> => {
    const client = new Client(CLIENT_INFO);
    try {
      await client.connect(transport, { timeout: CONNECT_TIMEOUT_MS, signal: options.signal });
      return client;
    } catch (error) {
      await client.close().catch(() => undefined);
      throw error;
    }
  };

  const streamable = new StreamableHTTPClientTransport(url, { fetch, requestInit });
  try {
    const client = await connect(streamable);
    return {
      client,
      exceeded,
      close: async () => {
        await streamable.terminateSession().catch(() => undefined);
        await client.close().catch(() => undefined);
      },
    };
  } catch (error) {
    if (!shouldFallBackToSse(error)) throw error;
  }

  try {
    const client = await connect(new SSEClientTransport(url, { fetch, requestInit }));
    return { client, exceeded, close: () => client.close().catch(() => undefined) };
  } catch (error) {
    if (shouldFallBackToSse(error)) throw new NotAnMcpServerError(sourceOptions.url);
    throw error;
  }
}
