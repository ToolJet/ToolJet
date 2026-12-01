import { ConnectionTestResult, QueryError, QueryResult, QueryService } from '@tooljet-plugins/common';
import { QueryOptions, SourceOptions } from './types';

export default class Mcp implements QueryService {
  async run(_sourceOptions: SourceOptions, _queryOptions: QueryOptions): Promise<QueryResult> {
    throw new QueryError('Choose a tool for this query', 'Choose a tool for this query', {});
  }

  async testConnection(_sourceOptions: SourceOptions): Promise<ConnectionTestResult> {
    return { status: 'failed', message: 'Not implemented yet' };
  }

  async invokeMethod(methodName: string): Promise<unknown> {
    throw new QueryError(`Method ${methodName} is not supported`, `Method ${methodName} is not supported`, {});
  }
}
