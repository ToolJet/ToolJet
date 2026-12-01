import { QueryError, ResponseTooLargeError, queryErrorMessage } from '@tooljet-plugins/common';
import { ErrorCode, McpError, SseError, StreamableHTTPError } from './sdk';
import { McpRedirectError } from './fetch';

export class NotAnMcpServerError extends Error {
  constructor(readonly url: string) {
    super(`${url} doesn't look like an MCP server (no Streamable HTTP or SSE endpoint)`);
    this.name = 'NotAnMcpServerError';
  }
}

export type McpPhase = 'connect' | 'list' | 'call';

const REACH_CODES = new Set([
  'ECONNREFUSED',
  'ECONNRESET',
  'ENOTFOUND',
  'EAI_AGAIN',
  'ETIMEDOUT',
  'EHOSTUNREACH',
  'ENETUNREACH',
  'UND_ERR_CONNECT_TIMEOUT',
  'UND_ERR_SOCKET',
]);

export const missingToolMessage = (toolName: string): string =>
  `Tool "${toolName}" isn't on the server any more. Refresh the tool in the query.`;

const escapeRegExp = (text: string): string => text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

/** Only tool-specific wording counts: a tool's own "page not found" must not read as "tool is gone". */
export const isMissingToolMessage = (message: string, toolName: string): boolean =>
  /\bunknown tool\b/i.test(message) ||
  /\bno such tool\b/i.test(message) ||
  new RegExp(`\\btool\\s+["'\`]?${escapeRegExp(toolName)}["'\`]?\\s+(not found|disabled)`, 'i').test(message);

const isAbort = (error: unknown): boolean =>
  (error as { name?: string })?.name === 'AbortError' ||
  (error instanceof McpError && /cancel|abort/i.test(error.message));

export const LIST_TIMEOUT_MESSAGE = 'The MCP server did not list its tools in time';

const hostOf = (url: string): string => {
  try {
    return new URL(url).host;
  } catch {
    return url;
  }
};

const withCode = (error: unknown): { code?: unknown; message?: string } | undefined => {
  const candidates = [error, (error as { cause?: unknown })?.cause];
  return candidates.find((candidate) => (candidate as { code?: unknown })?.code !== undefined) as
    | { code?: unknown; message?: string }
    | undefined;
};

const fail = (message: string): QueryError => new QueryError(message, message, {});

/** One user-facing QueryError per failure; never includes request headers or tokens. */
export function toQueryError(error: unknown, context: { url: string; phase: McpPhase; toolName?: string }): QueryError {
  if (error instanceof QueryError) return error;
  const host = hostOf(context.url);

  if (
    error instanceof ResponseTooLargeError ||
    error instanceof McpRedirectError ||
    error instanceof NotAnMcpServerError
  ) {
    return fail(error.message);
  }

  if (isAbort(error)) {
    return fail(context.phase === 'list' ? LIST_TIMEOUT_MESSAGE : 'The query was cancelled');
  }

  if (error instanceof McpError) {
    if (error.code === ErrorCode.RequestTimeout) {
      return fail(
        context.phase === 'connect'
          ? `Couldn't reach the MCP server at ${host} (timed out)`
          : context.phase === 'list'
          ? LIST_TIMEOUT_MESSAGE
          : 'The MCP tool did not answer in time'
      );
    }
    const message = error.message.replace(/^MCP error -?\d+:\s*/, '');
    if (context.toolName && isMissingToolMessage(message, context.toolName)) {
      return fail(missingToolMessage(context.toolName));
    }
    return fail(`${message} (MCP error ${error.code})`);
  }

  const status = error instanceof StreamableHTTPError || error instanceof SseError ? error.code : undefined;
  if (status === 401 || status === 403) {
    return fail(`The MCP server rejected the credentials (${status}). Check the bearer token or headers.`);
  }

  const coded = withCode(error);
  if (coded?.code === 'SSRF_BLOCKED') return fail(queryErrorMessage(coded));
  if (typeof coded?.code === 'string' && REACH_CODES.has(coded.code)) {
    return fail(`Couldn't reach the MCP server at ${host} (${coded.code})`);
  }
  if (typeof status === 'number') return fail(`The MCP server at ${host} answered HTTP ${status}`);

  return fail(error instanceof Error ? error.message : String(error));
}
