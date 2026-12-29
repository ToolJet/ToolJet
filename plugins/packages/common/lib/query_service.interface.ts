import { App } from './app.type';
import { ConnectionTestResult } from './connection_test_result.type';
import { QueryResult } from './query_result.type';
import { SubscribeContext } from './stream.types';
import { User } from './user.type';
export interface QueryService {
  run(
    sourceOptions: object,
    queryOptions: object,
    dataSourceId?: string,
    dataSourceUpdatedAt?: string,
    context?: { user?: User; app?: App }
  ): Promise<QueryResult>;
  getConnection?(queryOptions: object, options: any, checkCache: boolean, dataSourceId: string): Promise<object>;
  testConnection?(sourceOptions: object): Promise<ConnectionTestResult>;
  invokeMethod?(methodName: string, ...args: any[]): Promise<unknown>;
  // Streaming operations: resolves when the source ends, rejects with QueryError on failure.
  // Must stop and release its connection as soon as context.signal aborts.
  // Once context.signal has aborted it resolves, never rejects.
  subscribe?(
    sourceOptions: object,
    queryOptions: object,
    dataSourceId: string,
    dataSourceUpdatedAt: string,
    context: SubscribeContext
  ): Promise<void>;
}
