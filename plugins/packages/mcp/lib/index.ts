import { ConnectionTestResult, QueryError, QueryResult, QueryService } from '@tooljet-plugins/common';
import { openSession, McpSession } from './session';
import { McpPhase, toQueryError } from './errors';
import { JsonSchema, ListedTool, QueryOptions, SourceOptions } from './types';

export const MAX_TOOL_PAGES = 20;

export default class Mcp implements QueryService {
  async run(_sourceOptions: SourceOptions, _queryOptions: QueryOptions): Promise<QueryResult> {
    throw new QueryError('Choose a tool for this query', 'Choose a tool for this query', {});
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

  async listTools(sourceOptions: SourceOptions): Promise<ListedTool[]> {
    let session: McpSession | undefined;
    let phase: McpPhase = 'connect';
    try {
      session = await openSession(sourceOptions, {});
      phase = 'call';
      const tools: ListedTool[] = [];
      let cursor: string | undefined;
      for (let page = 0; page < MAX_TOOL_PAGES; page++) {
        const result = await session.client.listTools(cursor ? { cursor } : undefined);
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
      return tools;
    } catch (error) {
      throw toQueryError(error, { url: sourceOptions.url, phase });
    } finally {
      await session?.close();
    }
  }
}
