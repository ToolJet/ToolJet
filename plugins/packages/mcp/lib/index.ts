import {
  ConnectionTestResult,
  QueryError,
  QueryResult,
  QueryService,
  ResponseTooLargeError,
} from '@tooljet-plugins/common';
import { openSession, McpSession } from './session';
import { isMissingToolMessage, McpPhase, missingToolMessage, toQueryError } from './errors';
import { isFatalStreamError, StreamLostError } from './stream-errors';
import { prepareArguments } from './arguments';
import { decodeModelArguments, decodeSavedTool } from './saved-tool';
import { CallToolResultLike, mapToolResult, toolErrorText } from './result';
import { JsonSchema, ListedTool, QueryOptions, SourceOptions } from './types';

export const MAX_TOOL_PAGES = 20;
export const CALL_TIMEOUT_MS = 5 * 60_000;
export const LIST_DEADLINE_MS = 30_000;
export const LIST_MAX_RESPONSE_BYTES = 5 * 1024 * 1024;
const TOO_MANY_PAGES_MESSAGE = `The MCP server lists more tools than ToolJet reads (${MAX_TOOL_PAGES} pages)`;

export default class Mcp implements QueryService {
  async run(
    sourceOptions: SourceOptions,
    queryOptions: QueryOptions,
    _dataSourceId?: string,
    _dataSourceUpdatedAt?: string,
    context?: { signal?: AbortSignal; maxResponseBytes?: number }
  ): Promise<QueryResult> {
    if (!queryOptions?.savedTool) {
      throw new QueryError('Choose a tool for this query', 'Choose a tool for this query', {});
    }
    const tool = decodeSavedTool(queryOptions.savedTool);
    if (!tool) {
      const message = "The saved tool can't be read. Choose the tool again in the query.";
      throw new QueryError(message, message, {});
    }
    let modelArgs: Record<string, unknown> = {};
    if (queryOptions.modelArguments !== undefined) {
      const decoded = decodeModelArguments(queryOptions.modelArguments);
      if (!decoded) {
        const message = "The agent's arguments for this tool can't be read.";
        throw new QueryError(message, message, {});
      }
      modelArgs = decoded;
    }
    // Pinned values (the builder's, already resolved) win over the model's, but only when filled: an empty pinned
    // value never blanks what the model sent. Without model arguments (a plain app query) everything prepared is sent.
    const pinned = prepareArguments(queryOptions.arguments, tool.inputSchema);
    const args: Record<string, unknown> = { ...modelArgs };
    for (const [name, value] of Object.entries(pinned)) {
      if (queryOptions.modelArguments === undefined || (value !== undefined && value !== null && value !== '')) {
        args[name] = value;
      }
    }

    let session: McpSession | undefined;
    let phase: McpPhase = 'connect';
    let forwardAbort: (() => void) | undefined;
    let capHit: AbortController | undefined;
    try {
      session = await openSession(sourceOptions, {
        signal: context?.signal,
        maxResponseBytes: context?.maxResponseBytes,
      });
      phase = 'call';
      // The SDK reports a broken response stream through onerror and leaves the request pending, so
      // abort the call ourselves once the response cap has been hit.
      const current = session;
      const abortCall = new AbortController();
      capHit = abortCall;
      current.client.onerror = (error) => {
        if (current.exceeded()) abortCall.abort();
        else if (isFatalStreamError(error, current.transport)) abortCall.abort(new StreamLostError());
      };
      forwardAbort = () => abortCall.abort(context.signal.reason);
      if (context?.signal?.aborted) forwardAbort();
      else context?.signal?.addEventListener('abort', forwardAbort, { once: true });
      const result = (await session.client.callTool({ name: tool.name, arguments: args }, undefined, {
        signal: abortCall.signal,
        timeout: CALL_TIMEOUT_MS,
        resetTimeoutOnProgress: true,
      })) as CallToolResultLike;

      if (result.isError) {
        const text = toolErrorText(result);
        const message = isMissingToolMessage(text, tool.name) ? missingToolMessage(tool.name) : text;
        throw new QueryError(message, message, {});
      }
      return { status: 'ok', data: mapToolResult(result) as object };
    } catch (error) {
      // A cap breach wins over a lost stream: the breach is what broke the stream.
      const reason = capHit?.signal.reason;
      const lost = error instanceof StreamLostError ? error : reason instanceof StreamLostError ? reason : undefined;
      const cause = session?.exceeded() ? new ResponseTooLargeError(context.maxResponseBytes) : lost ?? error;
      throw toQueryError(cause, { url: sourceOptions.url, phase, toolName: tool.name });
    } finally {
      if (forwardAbort) context?.signal?.removeEventListener('abort', forwardAbort);
      await session?.close();
    }
  }

  async testConnection(sourceOptions: SourceOptions): Promise<ConnectionTestResult> {
    try {
      const tools = await this.listTools(sourceOptions);
      return { status: 'ok', message: `Connected, ${tools.length} ${tools.length === 1 ? 'tool' : 'tools'}` };
    } catch (error) {
      // The server's testConnection catch would append description and data; return the message alone.
      return { status: 'failed', message: (error as Error).message };
    }
  }

  async invokeMethod(
    methodName: string,
    _context: { user?: unknown; app?: unknown },
    sourceOptions: SourceOptions
  ): Promise<unknown> {
    if (methodName === 'listTools') return this.listTools(sourceOptions);
    throw new QueryError(`Method ${methodName} is not supported`, `Method ${methodName} is not supported`, {});
  }

  async listTools(sourceOptions: SourceOptions, deadlineMs: number = LIST_DEADLINE_MS): Promise<ListedTool[]> {
    let session: McpSession | undefined;
    let phase: McpPhase = 'connect';
    const deadline = new AbortController();
    const timer = setTimeout(() => deadline.abort(), deadlineMs);
    try {
      session = await openSession(sourceOptions, {
        signal: deadline.signal,
        maxResponseBytes: LIST_MAX_RESPONSE_BYTES,
      });
      phase = 'list';
      const tools: ListedTool[] = [];
      let cursor: string | undefined;
      for (let page = 0; page < MAX_TOOL_PAGES; page++) {
        const result = await session.client.listTools(cursor ? { cursor } : undefined, {
          signal: deadline.signal,
          timeout: deadlineMs,
        });
        for (const tool of result.tools) {
          tools.push({
            name: tool.name,
            ...(tool.title ? { title: tool.title } : {}),
            description: tool.description ?? '',
            inputSchema: tool.inputSchema as JsonSchema,
          });
        }
        cursor = result.nextCursor;
        if (!cursor) break;
      }
      if (cursor) throw new QueryError(TOO_MANY_PAGES_MESSAGE, TOO_MANY_PAGES_MESSAGE, {});
      return tools;
    } catch (error) {
      const cause = session?.exceeded() ? new ResponseTooLargeError(LIST_MAX_RESPONSE_BYTES) : error;
      // A deadline that fires while still connecting is the same "took too long" to the builder.
      throw toQueryError(cause, { url: sourceOptions.url, phase: deadline.signal.aborted ? 'list' : phase });
    } finally {
      clearTimeout(timer);
      await session?.close();
    }
  }
}
