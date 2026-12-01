import { QueryError } from '@tooljet-plugins/common';
import {
  Client,
  McpClient,
  SSEClientTransport,
  SseError,
  StreamableHTTPClientTransport,
  StreamableHTTPError,
  Transport,
} from './sdk';
import { createMcpFetch } from './fetch';
import { NotAnMcpServerError } from './errors';
import { SourceOptions } from './types';
import { McpTransportKind } from './stream-errors';

export const CONNECT_TIMEOUT_MS = 15_000;
export const TERMINATE_BUDGET_MS = 2_000;
const CLIENT_INFO = { name: 'ToolJet', version: '1.0.0' };

const HEADER_NAME = /^[!#$%&'*+\-.^_`|~0-9A-Za-z]+$/;
const HEADER_VALUE = /^[\t\x20-\x7e\x80-\xff]*$/;
const invalid = (message: string): QueryError => new QueryError(message, message, {});

// undici's own "invalid header value" error quotes the value, so reject bad headers here and name only the header.
export function requestHeaders(sourceOptions: SourceOptions): Record<string, string> {
  if (sourceOptions.auth_type === 'bearer' && sourceOptions.bearer_token) {
    if (!HEADER_VALUE.test(sourceOptions.bearer_token)) throw invalid('The bearer token has an invalid character');
    return { Authorization: `Bearer ${sourceOptions.bearer_token}` };
  }
  if (sourceOptions.auth_type === 'headers') {
    const headers: Record<string, string> = {};
    for (const [rawName, rawValue] of sourceOptions.headers ?? []) {
      if (typeof rawName !== 'string' || rawName.trim() === '') continue;
      const name = rawName.trim();
      const value = rawValue ?? '';
      if (!HEADER_NAME.test(name)) throw invalid(`Header "${name}" has an invalid name`);
      if (!HEADER_VALUE.test(value)) throw invalid(`Header "${name}" has an invalid value`);
      headers[name] = value;
    }
    return headers;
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

const hasHeader = (headers: RequestInit['headers'], name: string): boolean => {
  if (!headers) return false;
  if (headers instanceof Headers) return headers.has(name);
  if (Array.isArray(headers)) return headers.some(([key]) => key.toLowerCase() === name);
  return Object.keys(headers).some((key) => key.toLowerCase() === name);
};

/** A GET without Last-Event-ID opens the listen stream; with it, the GET resumes a call's own stream. */
export const isListenStreamRequest = (init?: RequestInit): boolean =>
  (init?.method ?? 'POST').toUpperCase() === 'GET' && !hasHeader(init?.headers, 'last-event-id');

export type McpSession = {
  client: McpClient;
  close: () => Promise<void>;
  exceeded: () => boolean;
  transport: McpTransportKind;
};

const parseServerUrl = (raw: string): URL => {
  try {
    const url = new URL(raw);
    if (url.protocol === 'http:' || url.protocol === 'https:') return url;
  } catch {
    // fall through
  }
  throw new QueryError('Enter a valid http or https MCP server URL', 'Enter a valid http or https MCP server URL', {});
};

const URL_CREDENTIALS_MESSAGE =
  'Remove the username and password from the server URL; use a bearer token or custom headers instead';

export async function openSession(
  sourceOptions: SourceOptions,
  options: { signal?: AbortSignal; maxResponseBytes?: number }
): Promise<McpSession> {
  const url = parseServerUrl(sourceOptions.url);
  // fetch can't send credentials from the URL, and its error would quote them; say so plainly instead.
  if (url.username || url.password) throw new QueryError(URL_CREDENTIALS_MESSAGE, URL_CREDENTIALS_MESSAGE, {});
  const { fetch, exceeded } = createMcpFetch({ maxResponseBytes: options.maxResponseBytes });
  const requestInit = { headers: requestHeaders(sourceOptions) };

  const connect = async (transport: Transport): Promise<McpClient> => {
    const client = new Client(CLIENT_INFO);
    try {
      await client.connect(transport, { timeout: CONNECT_TIMEOUT_MS, signal: options.signal });
      return client;
    } catch (error) {
      await client.close().catch(() => undefined);
      throw error;
    }
  };

  // Answer a GET that opens the optional server-to-client listen stream with 405 locally: the SDK then skips it
  // silently. A proxy dropping that stream would otherwise report "SSE stream disconnected" and look like a lost
  // call, so every such message left is the call's own POST response stream. A GET with Last-Event-ID resumes that
  // POST stream after the server closed it gracefully, so it goes through to the server.
  const noListenFetch: typeof fetch = (input, init) =>
    isListenStreamRequest(init)
      ? Promise.resolve(new Response(null, { status: 405, statusText: 'Method Not Allowed' }))
      : fetch(input, init);
  const streamable = new StreamableHTTPClientTransport(url, { fetch: noListenFetch, requestInit });
  try {
    const client = await connect(streamable);
    return {
      client,
      exceeded,
      transport: 'streamable-http',
      close: async () => {
        // The SDK aborts the session DELETE only in client.close(), so a server that never answers it would hold
        // this for undici's 300 s headers timeout; give it a short budget, then close and abort it.
        let timer: NodeJS.Timeout | undefined;
        const budget = new Promise<void>((resolve) => {
          timer = setTimeout(resolve, TERMINATE_BUDGET_MS);
        });
        await Promise.race([streamable.terminateSession().catch(() => undefined), budget]);
        clearTimeout(timer);
        await client.close().catch(() => undefined);
      },
    };
  } catch (error) {
    if (!shouldFallBackToSse(error)) throw error;
  }

  try {
    const client = await connect(new SSEClientTransport(url, { fetch, requestInit }));
    return { client, exceeded, transport: 'sse', close: () => client.close().catch(() => undefined) };
  } catch (error) {
    if (shouldFallBackToSse(error)) throw new NotAnMcpServerError(`${url.origin}${url.pathname}`);
    throw error;
  }
}
