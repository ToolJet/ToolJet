/* eslint-disable @typescript-eslint/no-var-requires */
// The only file that touches @modelcontextprotocol/sdk. The SDK's .d.ts files pull in zod 4 typings that
// TypeScript 4.9 (plugins/) cannot parse, so the SDK is loaded with plain require() and typed by hand here.
// Remove this file's hand-written types once plugins/ moves to TypeScript 5.

export interface RequestOptions {
  timeout?: number;
  signal?: AbortSignal;
  resetTimeoutOnProgress?: boolean;
  onresumptiontoken?: (token: string) => void;
}

/** Opaque: only ever handed from a transport to Client.connect. */
export interface Transport {
  readonly __opaque?: never;
}

export interface McpClient {
  onerror?: (error: Error) => void;
  connect(transport: Transport, options?: RequestOptions): Promise<void>;
  listTools(
    params?: { cursor?: string },
    options?: RequestOptions
  ): Promise<{
    tools: Array<{ name: string; title?: string; description?: string; inputSchema: unknown }>;
    nextCursor?: string;
  }>;
  callTool(
    params: { name: string; arguments?: Record<string, unknown> },
    resultSchema?: unknown,
    options?: RequestOptions
  ): Promise<unknown>;
  close(): Promise<void>;
}

export interface McpTransportOptions {
  fetch?: unknown;
  requestInit?: unknown;
}

export interface StreamableHttpTransport extends Transport {
  terminateSession(): Promise<void>;
}

export interface HttpStatusError extends Error {
  code: number | undefined;
}

export interface McpProtocolError extends Error {
  code: number;
}

const clientModule = require('@modelcontextprotocol/sdk/client/index.js');
const streamableModule = require('@modelcontextprotocol/sdk/client/streamableHttp.js');
const sseModule = require('@modelcontextprotocol/sdk/client/sse.js');
const typesModule = require('@modelcontextprotocol/sdk/types.js');

export const Client: new (info: { name: string; version: string }) => McpClient = clientModule.Client;
export const StreamableHTTPClientTransport: new (url: URL, options?: McpTransportOptions) => StreamableHttpTransport =
  streamableModule.StreamableHTTPClientTransport;
export const StreamableHTTPError: new (...args: unknown[]) => HttpStatusError = streamableModule.StreamableHTTPError;
export const SSEClientTransport: new (url: URL, options?: McpTransportOptions) => Transport =
  sseModule.SSEClientTransport;
export const SseError: new (...args: unknown[]) => HttpStatusError = sseModule.SseError;
export const McpError: new (...args: unknown[]) => McpProtocolError = typesModule.McpError;
export const ErrorCode: { RequestTimeout: number; InvalidParams: number; MethodNotFound: number } =
  typesModule.ErrorCode;
