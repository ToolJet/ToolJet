import { Response } from 'express';
import { User } from '@entities/user.entity';
import { DataSource } from '@entities/data_source.entity';
import { App } from '@entities/app.entity';
import * as ivm from 'isolated-vm';

export interface WorkflowExecutionOptions {
  bundleContent?: string | null;
  isolate?: ivm.Isolate | null;
  context?: ivm.Context | null;
}

export interface DataQueryExecutionOptions {
  workflow?: WorkflowExecutionOptions;
  library?: {
    standalone?: { organizationId: string; name: string; id?: never; isPublic?: false };
  };
  // EE query response cache. refresh: skip lookup and replace this run's entry (editor Preview).
  // clearAll (with refresh): first invalidate every cached variant of the query (run refresh).
  responseCache?: { refresh?: boolean; clearAll?: boolean };
  /** Stops the query when it fires (a workflow step's deadline); also handed to the plugin. */
  signal?: AbortSignal;
  /** The largest response the plugin should read (workflow queries); HTTP plugins honour it. */
  maxResponseBytes?: number;
  /** Gets the plugin's own run, which keeps going after `signal` or `query_timeout` gives up on it. */
  onQueryStarted?: (query: Promise<unknown>) => void;
}

export interface IDataQueriesUtilService {
  validateQueryActionsAgainstEnvironment(
    organizationId: string,
    appVersionId: string,
    errorMessage: string
  ): Promise<void>;

  runQuery(
    user: User,
    dataQuery: any,
    queryOptions: object,
    response: Response,
    environmentId?: string,
    mode?: string,
    app?: App,
    opts?: DataQueryExecutionOptions
  ): Promise<object>;

  fetchServiceAndParsedParams(
    dataSource: DataSource,
    dataQuery: any,
    queryOptions: object,
    organization_id: string,
    environmentId?: string,
    user?: User,
    opts?: DataQueryExecutionOptions,
    dataSourceOptionId?: string,
    collectedSecretValues?: string[]
  ): Promise<{
    service: any;
    sourceOptions: object;
    parsedQueryOptions: object;
  }>;

  setCookiesBackToClient(response: Response, responseHeaders: any): void;

  parseQueryOptions(
    object: any,
    options: object,
    organization_id: string,
    environmentId?: string,
    user?: User,
    opts?: DataQueryExecutionOptions,
    collectedSecretValues?: string[],
    pluginKind?: string
  ): Promise<object>;
}
