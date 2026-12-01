import * as requestIp from 'request-ip';
import { App } from '@entities/app.entity';
import { AppEnvironment } from '@entities/app_environments.entity';
import { User } from '@entities/user.entity';
import { dbTransactionWrap } from '@helpers/database.helper';
import { redactSecretValues } from '@helpers/utils.helper';
import {
  collectCredentialValues,
  maskErrorDataForViewer,
  maskMetadataForViewer,
  redactRequestCredentials,
} from '@helpers/query-request-metadata.helper';
import { AppEnvironmentUtilService } from '@modules/app-environments/util.service';
import { VersionRepository } from '@modules/versions/repository';
import { BadRequestException, Injectable, UnauthorizedException } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { QueryError } from '@tooljet/plugins';
import { EntityManager } from 'typeorm';
import { CookieOptions, Response } from 'express';
import { DataSource } from '@entities/data_source.entity';
import { DataSourcesUtilService } from '@modules/data-sources/util.service';
import { PluginsServiceSelector } from '@modules/data-sources/services/plugin-selector.service';
import { IDataQueriesUtilService } from './interfaces/IUtilService';
import { RequestContext } from '@modules/request-context/service';
import { DataQueryStatus } from './services/status.service';
import { recordQueryMetric } from '@otel/audit-metrics';
import { getOrganizationNameCached, getEnvironmentNameCached } from '@otel/org-name-cache';
import { AUDIT_LOGS_REQUEST_CONTEXT_KEY } from '@modules/app/constants';
import { getQueryVariables } from 'lib/utils';
import { DataQueryExecutionOptions } from './interfaces/IUtilService';
import { AbortControllerHandler } from '@helpers/abortqueryhandler.helper';
import { AppVersion } from '@entities/app_version.entity';
import { ListTablesDto } from './dto';
import { DataSourceTypes, SAMPLE_SQL_DISABLED_KEY } from '@modules/data-sources/constants';

// Plugins whose raw SQL gets user-supplied {{}} values bound as parameters instead of interpolated.
// `fields`: option keys holding the SQL text. `isSql`: whether the query is in raw-SQL mode.
// `placeholder`: the driver's bind marker for the Nth parameter (0-based).
// `positional`: the driver binds by order of appearance, so every occurrence gets its own parameter.
type SqlParamConfig = {
  fields: string[];
  isSql: (options: any) => boolean;
  placeholder: (index: number, options: any, value: unknown) => string;
  positional?: boolean;
};

const namedColon = (index: number) => `:tj_param_${index}`;
const namedAt = (index: number) => `@tj_param_${index}`;
const positionalMark: SqlParamConfig['placeholder'] = () => '?';

// ClickHouse placeholders carry a type; the value's JS type picks it.
const clickHouseType = (value: unknown) => {
  if (typeof value === 'number') return Number.isInteger(value) ? 'Int64' : 'Float64';
  if (typeof value === 'boolean') return 'Bool';
  return value === null || value === undefined ? 'Nullable(String)' : 'String';
};

const knexSqlMode: SqlParamConfig = { fields: ['query'], isSql: (o) => o?.mode === 'sql', placeholder: namedColon };

const SQL_PARAMETERIZED_PLUGINS: Record<string, SqlParamConfig> = {
  postgresql: knexSqlMode,
  oracledb: knexSqlMode,
  mysql: knexSqlMode,
  mssql: knexSqlMode,
  mariadb: knexSqlMode,
  ibmdb: knexSqlMode,
  // Old Databricks queries have no `mode`; anything that isn't GUI runs as SQL.
  databricks: { fields: ['sql_query', 'query'], isSql: (o) => o?.mode !== 'gui', placeholder: namedColon },
  // GUI mode's `query` operation also runs raw SQL with query_params.
  bigquery: {
    fields: ['query'],
    isSql: (o) => o?.mode === 'sql' || (o?.mode === 'gui' && o?.operation === 'query'),
    placeholder: namedAt,
  },
  // Spanner's PostgreSQL dialect binds by position ($1, $2, …) in query_params order.
  spanner: {
    fields: ['sql'],
    isSql: () => true,
    placeholder: (index, o) => (o?.dialect === 'postgresql' ? `$${index + 1}` : namedAt(index)),
  },
  supabase: {
    fields: ['query'],
    isSql: (o) => !o?.operation || o.operation === 'sql_query',
    placeholder: namedColon,
  },
  // Snowflake :1, :2 … bind by 1-based position in query_params and can repeat.
  snowflake: { fields: ['query'], isSql: (o) => o?.mode !== 'gui', placeholder: (index) => `:${index + 1}` },
  athena: { fields: ['query'], isSql: () => true, placeholder: positionalMark, positional: true },
  saphana: { fields: ['query'], isSql: () => true, placeholder: positionalMark, positional: true },
  clickhouse: {
    fields: ['query'],
    isSql: (o) => o?.operation === 'sql',
    placeholder: (index, _o, value) => `{tj_param_${index}:${clickHouseType(value)}}`,
  },
  awsredshift: { fields: ['sql_query'], isSql: () => true, placeholder: namedColon },
  couchbase: {
    fields: ['query'],
    isSql: (o) => o?.operation === 'query',
    placeholder: (index) => `$tj_param_${index}`,
  },
  cosmosdb: { fields: ['query'], isSql: (o) => o?.operation === 'query_database', placeholder: namedAt },
};

@Injectable()
export class DataQueriesUtilService implements IDataQueriesUtilService {
  constructor(
    protected readonly versionRepository: VersionRepository,
    protected readonly configService: ConfigService,
    protected readonly appEnvironmentUtilService: AppEnvironmentUtilService,
    protected readonly dataSourceUtilService: DataSourcesUtilService,
    protected readonly pluginsSelectorService: PluginsServiceSelector
  ) {}
  async validateQueryActionsAgainstEnvironment(organizationId: string, appVersionId: string, errorMessage: string) {
    return dbTransactionWrap(async (manager: EntityManager) => {
      if (appVersionId) {
        const environmentsCount = await manager.count(AppEnvironment, {
          where: {
            organizationId,
          },
        });
        const currentEnvironment = await manager
          .createQueryBuilder('app_versions', 'av')
          .select('ae.*')
          .innerJoin('app_environments', 'ae', 'av.current_environment_id = ae.id')
          .where('av.id = :id', { id: appVersionId })
          .getRawOne();
        //TODO: Remove this once the currentEnvironment nul intermittent issue is complexly fixed.
        if (!currentEnvironment) {
          const appVersion = await this.versionRepository.findOne({
            where: {
              id: appVersionId,
            },
          });
          console.log('ERROR_CURRENT_ENVIRONMENT_NULL_FOR_QUERY_CREATION', appVersion);
        }
        const isPromotedVersion = environmentsCount > 1 && currentEnvironment && currentEnvironment?.priority !== 1;
        if (isPromotedVersion) {
          throw new BadRequestException(errorMessage);
        }
      }
    });
  }

  async runQuery(
    user: User,
    dataQuery: any,
    queryOptions: object,
    response: Response,
    envId?: string,
    mode?: string,
    app?: App,
    opts?: DataQueryExecutionOptions
  ): Promise<object> {
    let result;
    const queryStatus = new DataQueryStatus();
    const forwardRestCookies = this.configService.get<string>('FORWARD_RESTAPI_COOKIES') === 'true';
    let abortCtrl = null;
    // Resolved secret plaintexts, collected during resolution and scrubbed from the returned metadata.
    const collectedSecretValues: string[] = [];
    // Data source header, parameter and auth values: scrubbed from the request parts of the response only.
    const credentialValues: string[] = [];

    // Hoist these variables to function scope for access in finally block
    let dataSource: DataSource;
    let appToUse: App;
    let effectiveAppName: string | undefined;
    let effectiveIsPublic: boolean | undefined;
    let resolvedEnvironmentId: string | undefined;

    try {
      dataSource = dataQuery?.dataSource;
      // Use passed app parameter first, fallback to dataQuery.app (which may be undefined)
      appToUse = app || dataQuery?.app;
      if (!(dataSource && appToUse)) {
        throw new UnauthorizedException();
      }
      const organizationId = user ? user.organizationId : appToUse.organizationId;

      // Lazy-load appVersion: branchId drives env resolution; isPublic and appName
      // carry the branch-specific metadata for non-workflows (workflows keep these on apps.*).
      if (!dataQuery.appVersion && dataQuery.appVersionId) {
        dataQuery.appVersion = await dbTransactionWrap(async (manager: EntityManager) => {
          return manager.findOne(AppVersion, {
            where: { id: dataQuery.appVersionId },
            select: ['id', 'versionType', 'branchId', 'isPublic', 'appName'],
          });
        });
      }

      // Branch-aware: resolve branchId from appVersion when version type is 'branch'
      // default branch version type is version
      const branchId = dataQuery?.appVersion?.branchId || undefined;

      // Every type carries isPublic/appName on its own app_versions row now — use the
      // dataQuery's own version row directly.
      const metaSource: { isPublic?: boolean; appName?: string } | undefined = dataQuery?.appVersion;
      effectiveIsPublic = metaSource?.isPublic;
      effectiveAppName = metaSource?.appName;
      // Removed: appVersionId path — released (VERSION-type) versions now use is_default DSV.
      // const appVersionId = dataQuery?.appVersion?.versionType !== AppVersionType.BRANCH ? dataQuery?.appVersion?.id : undefined;

      const dataSourceOptions = await this.appEnvironmentUtilService.getOptions(
        dataSource.id,
        organizationId,
        envId,
        branchId
      );
      const environmentId = dataSourceOptions.environmentId;
      resolvedEnvironmentId = environmentId;

      dataSource.options = dataSourceOptions.options;

      let { sourceOptions, parsedQueryOptions, service } = await this.fetchServiceAndParsedParams(
        dataSource,
        dataQuery,
        queryOptions,
        organizationId,
        environmentId,
        user,
        opts,
        dataSourceOptions.id,
        collectedSecretValues
      );
      collectCredentialValues(sourceOptions, credentialValues);

      const isTooljetManagedApp = sourceOptions['oauth_type'] === 'tooljet_app';
      if (!isTooljetManagedApp) {
        sourceOptions['tj_redirect_host'] = await this.dataSourceUtilService.resolveOAuthRedirectHost(organizationId);
      }

      // Determine whether query timeout is set, to initiate abort controller
      const queryTimeoutMs =
        typeof parsedQueryOptions['query_timeout'] === 'string' && parsedQueryOptions['query_timeout'].trim() === ''
          ? NaN
          : Number(parsedQueryOptions['query_timeout']);
      // Only if query timeout is set, abortController will be created
      abortCtrl = new AbortControllerHandler(queryTimeoutMs);
      abortCtrl.start();

      queryStatus.setOptions(parsedQueryOptions);

      try {
        abortCtrl.throwIfAborted();
        // multi-auth will not work with public apps
        if (effectiveIsPublic && sourceOptions['multiple_auth_enabled']) {
          throw new QueryError(
            'Authentication required for all users should be turned off since the app is public',
            '',
            {}
          );
        }

        if (dataSource.kind === 'restapi') {
          const customXFFHeader = ['tj-x-forwarded-for'];
          if (RequestContext?.currentContext?.req) {
            customXFFHeader.push(requestIp.getClientIp(RequestContext?.currentContext?.req));
          }
          if (!sourceOptions['headers']) {
            sourceOptions['headers'] = [customXFFHeader];
          } else {
            sourceOptions['headers'].push(customXFFHeader);
          }
          if (forwardRestCookies) {
            // Extract cookies from the client request
            const cookies = RequestContext?.currentContext?.req?.headers?.cookie || '';
            if (cookies) {
              const cookieArray = cookies.split('; ');
              //Filter out tooljet sensitive tokens
              const filteredCookies = cookieArray.filter((cookie) => !cookie.startsWith('tj_auth_token='));
              const filteredCookiesString = filteredCookies.join('; ');
              if (filteredCookiesString) {
                const cookieHeader = ['Cookie', filteredCookiesString];
                sourceOptions['headers'].push(cookieHeader);
              }
            }
          }
        }

        abortCtrl.throwIfAborted();
        queryStatus.setStart();

        const promises = [];
        const queryPromise = service.run(
          sourceOptions,
          parsedQueryOptions,
          `${dataSource.id}-${dataSourceOptions.environmentId}`,
          dataSourceOptions.updatedAt,
          {
            user: { id: user?.id },
            app: {
              id: appToUse?.id,
              isPublic: effectiveIsPublic,
              ...(dataSource.kind === 'tooljetdb' && {
                organization_id: appToUse.organizationId,
                environment_id: dataSourceOptions.environmentId,
              }),
            },
          }
        );
        promises.push(queryPromise);

        if (abortCtrl.canAbort) {
          promises.push(abortCtrl.createAbortPromise());
        }
        result = await Promise.race(promises);
        abortCtrl.cleanup();
      } catch (api_error) {
        // Clear timeout set for Queries, incase of error.
        abortCtrl.cleanup();
        if (api_error.constructor.name === 'OAuthUnauthorizedClientError') {
          const currentUserToken = sourceOptions['refresh_token']
            ? sourceOptions
            : this.getCurrentUserToken(
                sourceOptions['multiple_auth_enabled'],
                sourceOptions['tokenData'],
                user?.id,
                effectiveIsPublic
              );
          if (currentUserToken && currentUserToken['refresh_token']) {
            console.log('Access token expired. Attempting refresh token flow.');
            let accessTokenDetails;
            try {
              accessTokenDetails = await service.refreshToken(
                sourceOptions,
                dataSource.id,
                user?.id,
                effectiveIsPublic
              );
            } catch (error) {
              if (error.constructor.name === 'OAuthUnauthorizedClientError') {
                // unauthorized error need to re-authenticate
                queryStatus.setSuccess('needs_oauth');
                const result = await this.dataSourceUtilService.getAuthUrl({
                  provider: dataSource.kind,
                  source_options: sourceOptions,
                  plugin_id: dataSource.pluginId,
                  organization_id: organizationId,
                  environment_id: environmentId,
                });
                return {
                  status: 'needs_oauth',
                  data: {
                    auth_url: result.url,
                  },
                };
              }
              throw new QueryError(
                `API Error: ${api_error.message}. Refresh Token Error: ${error.message}`,
                `API Error: ${api_error.description}. Refresh Token Error: ${error.description}`,
                {
                  requestObject: {
                    api: api_error.data?.requestObject,
                    refresh_token: error.data?.requestObject,
                  },
                  responseObject: {
                    api: api_error.data?.responseObject,
                    refresh_token: error.data?.responseObject,
                  },
                  responseHeaders: {
                    api: api_error.data?.responseHeaders,
                    refresh_token: error.data?.responseHeaders,
                  },
                }
              );
            }

            await this.dataSourceUtilService.updateOAuthAccessToken(
              accessTokenDetails,
              dataSource.options,
              dataSource.id,
              user?.id,
              user?.organizationId,
              environmentId
            );
            const dataSourceOptions = await this.appEnvironmentUtilService.getOptions(
              dataSource.id,
              user.organizationId,
              environmentId,
              branchId
            );
            dataSource.options = dataSourceOptions.options;

            ({ sourceOptions, parsedQueryOptions, service } = await this.fetchServiceAndParsedParams(
              dataSource,
              dataQuery,
              queryOptions,
              organizationId,
              environmentId,
              user,
              opts,
              dataSourceOptions.id,
              collectedSecretValues
            ));
            collectCredentialValues(sourceOptions, credentialValues);
            if (sourceOptions['oauth_type'] !== 'tooljet_app') {
              sourceOptions['tj_redirect_host'] =
                await this.dataSourceUtilService.resolveOAuthRedirectHost(organizationId);
            }
            queryStatus.setOptions(parsedQueryOptions);
            abortCtrl.start();

            const promises = [];
            // This branch only runs after catching an OAuth token error, which a tooljetdb data
            // source's own error paths never throw — so the spread below is a no-op here today.
            // Mirrored anyway, rather than argued away in a comment: it costs nothing and survives
            // a future plugin gaining an OAuth-shaped retry path.
            const queryPromise = service.run(
              sourceOptions,
              parsedQueryOptions,
              `${dataSource.id}-${dataSourceOptions.environmentId}`,
              dataSourceOptions.updatedAt,
              {
                user: { id: user?.id },
                app: {
                  id: appToUse?.id,
                  isPublic: effectiveIsPublic,
                  ...(dataSource.kind === 'tooljetdb' && {
                    organization_id: appToUse.organizationId,
                    environment_id: dataSourceOptions.environmentId,
                  }),
                },
              }
            );
            promises.push(queryPromise);

            if (abortCtrl.canAbort) {
              promises.push(abortCtrl.createAbortPromise());
            }
            result = await Promise.race(promises);
            abortCtrl.cleanup();
          } else if (
            dataSource.kind === 'restapi' ||
            dataSource.kind === 'openapi' ||
            dataSource.kind === 'graphql' ||
            dataSource.kind === 'googlesheets' ||
            dataSource.kind === 'slack' ||
            dataSource.kind === 'zendesk' ||
            dataSource.kind === 'googlesheetsv2' ||
            dataSource.kind === 'servicenow' ||
            dataSource.kind === 'salesforce' ||
            dataSource.kind === 'googlecalendar' ||
            dataSource.kind === 'snowflake' ||
            dataSource.kind === 'microsoft_graph' ||
            dataSource.kind === 'hubspot' ||
            dataSource.kind === 'xero' ||
            dataSource.kind === 'bigquery' ||
            dataSource.kind === 'databricks' ||
            dataSource.kind === 'asana' ||
            dataSource.kind === 'gmail' ||
            dataSource.kind === 'confluence'
          ) {
            queryStatus.setSuccess('needs_oauth');
            const result = await this.dataSourceUtilService.getAuthUrl({
              provider: dataSource.kind,
              source_options: sourceOptions,
              plugin_id: dataSource.pluginId,
              organization_id: organizationId,
              environment_id: environmentId,
            });
            return {
              status: 'needs_oauth',
              data: {
                kind: dataSource.kind,
                options: {
                  access_type: sourceOptions['access_type'],
                },
                auth_url: result.url,
              },
            };
          } else {
            throw api_error;
          }
        } else {
          throw api_error;
        }
      }
      // Final timeout check before marking query success
      abortCtrl.throwIfAborted();
      queryStatus.setSuccess();

      //TODO: support workflow execute method().
      if (forwardRestCookies && dataQuery.kind === 'restapi' && result.responseHeaders) {
        this.setCookiesBackToClient(response, result.responseHeaders);
      }

      result['metadata'] = {
        ...(result['metadata'] || {}),
        ...queryStatus.getResponseMetadata(),
      };

      if (dataSource.kind === 'restapi' || dataSource.kind === 'grpcv2') {
        const queryDefinition =
          dataSource.kind === 'restapi'
            ? (result as any)['metadata']?.['request']?.['url']
            : dataQuery.options?.['raw_message'];
        (result as any)['metadata']['queryDefinition'] = queryDefinition;
      }

      // Scrub resolved secrets from metadata before returning.
      result['metadata'] = redactRequestCredentials(
        redactSecretValues(result['metadata'], collectedSecretValues),
        credentialValues
      );
      // An end user gets the shape of the request, not the values; the editor shows credential-free values.
      if (mode !== 'edit') result['metadata'] = maskMetadataForViewer(result['metadata']);

      return result;
    } catch (queryError) {
      // Null if we threw before it was built. Unguarded, that TypeError masked the real error.
      abortCtrl?.cleanup();
      // Scrub first: the audit log and the metrics read this same error object.
      if (queryError?.metadata) {
        queryError.metadata = redactRequestCredentials(
          redactSecretValues(queryError.metadata, collectedSecretValues),
          credentialValues
        );
      }
      if (queryError?.data) {
        queryError.data = redactRequestCredentials(
          redactSecretValues(queryError.data, collectedSecretValues),
          credentialValues
        );
      }
      queryStatus.setFailure({
        message: queryError?.message,
        description: queryError?.description,
        data: queryError?.data,
        stack: queryError?.stack,
      });
      // An end user gets the shape of the failed request, not the values.
      if (mode !== 'edit') {
        if (queryError?.metadata) queryError.metadata = maskMetadataForViewer(queryError.metadata);
        if (queryError?.data) queryError.data = maskErrorDataForViewer(queryError.data);
      }
      throw queryError;
    } finally {
      abortCtrl?.cleanup();
      if (user) {
        // Get metadata from queryStatus
        const queryMetadata = queryStatus.getMetaData();

        // Add app and datasource info to metadata for OTEL metrics
        const enrichedMetadata = {
          ...queryMetadata,
          appId: appToUse?.id || 'unknown',
          appName: effectiveAppName || 'unknown',
          dataSourceType: dataSource?.kind || 'unknown',
        };

        const auditData = {
          userId: user.id,
          organizationId: user.organizationId,
          resourceId: dataQuery?.id,
          resourceName: dataQuery?.name,
          metadata: enrichedMetadata,
          resourceData: {
            dataSourceId: dataSource?.id,
            dataSourceName: dataSource?.name,
          },
        };
        RequestContext.setLocals(AUDIT_LOGS_REQUEST_CONTEXT_KEY, auditData);

        await this.emitQueryMetric(user, dataQuery, queryStatus, {
          appId: appToUse?.id,
          appName: appToUse?.name,
          dataSourceType: dataSource?.kind,
          appMode: mode,
          environmentId: resolvedEnvironmentId,
        });
      }
    }
  }

  // Direct OTEL emission — metrics flow regardless of audit log licensing.
  // Protected: the EE override of runQuery has its own finally block and calls this too.
  protected async emitQueryMetric(
    user: User,
    dataQuery: any,
    queryStatus: DataQueryStatus,
    context: {
      appId?: string;
      appName?: string;
      dataSourceType?: string;
      appMode?: string;
      environmentId?: string;
      cacheStatus?: string;
    }
  ): Promise<void> {
    // Runs inside every query's finally block. Bail before the two cached name lookups so
    // installs with OTel off pay nothing in the query path.
    if (process.env.ENABLE_OTEL !== 'true') return;

    try {
      const { status, queryError, duration, parsedQueryOptions } = queryStatus.getMetaData();
      const [organizationName, environment] = await Promise.all([
        getOrganizationNameCached(user.organizationId),
        context.environmentId ? getEnvironmentNameCached(context.environmentId) : Promise.resolve('unknown'),
      ]);

      recordQueryMetric({
        userId: user.id,
        organizationId: user.organizationId,
        organizationName,
        appId: context.appId || 'unknown',
        appName: context.appName,
        queryId: dataQuery?.id || 'unknown',
        queryName: dataQuery?.name,
        dataSourceType: context.dataSourceType || 'unknown',
        appMode: context.appMode || 'unknown',
        environment,
        status,
        duration,
        error: (queryError as { message?: string })?.message,
        queryText: parsedQueryOptions?.['query'] || '',
        queryType: parsedQueryOptions?.['mode'] || 'unknown',
        versionName: dataQuery?.appVersion?.name,
        cacheStatus: context.cacheStatus,
      });
    } catch (error) {
      // Observability must never break query execution
      console.error('[OTEL] Failed to emit query metric:', error);
    }
  }

  async listTables(
    user: User,
    dataSource: DataSource,
    environmentId: string,
    branchId?: string,
    listTablesOptions?: ListTablesDto
  ): Promise<object> {
    if (!dataSource) {
      throw new UnauthorizedException();
    }

    const organizationId = user?.organizationId;
    const dataSourceOptions = await this.appEnvironmentUtilService.getOptions(
      dataSource.id,
      organizationId,
      environmentId,
      branchId
    );

    dataSource.options = dataSourceOptions.options;

    const { sourceOptions, service } = await this.fetchServiceAndParsedParams(
      dataSource,
      {},
      {},
      organizationId,
      dataSourceOptions.environmentId,
      user,
      undefined,
      dataSourceOptions.id
    );

    return await service.listTables(
      sourceOptions,
      `${dataSource.id}-${dataSourceOptions.environmentId}`,
      dataSourceOptions.updatedAt,
      {
        schema: listTablesOptions?.schema,
        datasetId: listTablesOptions?.datasetId,
        search: listTablesOptions?.search,
        page: listTablesOptions?.page,
        limit: listTablesOptions?.limit,
      }
    );
  }

  async fetchServiceAndParsedParams(
    dataSource,
    dataQuery,
    queryOptions,
    organization_id,
    environmentId = undefined,
    user = undefined,
    opts?: DataQueryExecutionOptions,
    dataSourceOptionId = undefined,
    collectedSecretValues?: string[]
  ) {
    const sourceOptions = await this.dataSourceUtilService.parseSourceOptions(
      dataSource.options,
      organization_id,
      environmentId,
      user,
      dataSourceOptionId,
      collectedSecretValues
    );

    if (dataSource.type === DataSourceTypes.SAMPLE && sourceOptions[SAMPLE_SQL_DISABLED_KEY]) {
      throw new QueryError(
        'Sample data source is disabled',
        'ToolJet could not create a restricted database user for the sample data source. Ask your admin to give SAMPLE_PG_DB_USER (or PG_USER) permission to create roles, then restart ToolJet.',
        {}
      );
    }

    const parsedQueryOptions = await this.parseQueryOptions(
      dataQuery.options,
      queryOptions,
      organization_id,
      environmentId,
      user,
      opts,
      collectedSecretValues,
      dataSource?.kind
    );
    const service = await this.pluginsSelectorService.getService(dataSource.pluginId, dataSource.kind);

    return { service, sourceOptions, parsedQueryOptions };
  }

  protected getCurrentUserToken = (
    isMultiAuthEnabled: boolean,
    tokenData: any,
    userId: string,
    isAppPublic: boolean
  ) => {
    if (isMultiAuthEnabled) {
      if (!tokenData || !Array.isArray(tokenData)) return null;
      return !isAppPublic
        ? tokenData.find((token: any) => token.user_id === userId)
        : userId
          ? tokenData.find((token: any) => token.user_id === userId)
          : tokenData[0];
    } else {
      return tokenData;
    }
  };

  setCookiesBackToClient(response: Response, responseHeaders: any) {
    /* forward set-cookie headers */
    const setCookieHeaders = responseHeaders['set-cookie'];
    if (setCookieHeaders) {
      setCookieHeaders.forEach((cookie) => {
        const cookieParts = cookie.split(';');
        const cookieNameValue = cookieParts[0].split('=');
        const cookieOptions: CookieOptions = {};

        const keyMap: { [key: string]: keyof CookieOptions } = {
          'max-age': 'maxAge',
          expires: 'expires',
          httponly: 'httpOnly',
          secure: 'secure',
          domain: 'domain',
          path: 'path',
          encode: 'encode',
          samesite: 'sameSite',
          signed: 'signed',
        };

        cookieParts.slice(1).forEach((part) => {
          const [key, value] = part.trim().split('=');
          const normalizedKey = key.toLowerCase();

          if (key.toLowerCase() === 'expires') {
            const expiresTimestamp = new Date(value).getTime() - Date.now();
            cookieOptions.maxAge = expiresTimestamp;
          } else {
            if (keyMap[normalizedKey]) {
              const optionKey = keyMap[normalizedKey];
              cookieOptions[optionKey as any] = value || true;
            }
          }
        });

        response.cookie(cookieNameValue[0], cookieNameValue[1], cookieOptions);
      });
    }
  }

  async parseQueryOptions(
    object: any,
    options: object,
    organization_id: string,
    environmentId?: string,
    user?: User,
    opts?: DataQueryExecutionOptions,
    collectedSecretValues?: string[],
    pluginKind?: string
  ): Promise<object> {
    // If workflow bundle context is available, use the enhanced template resolution
    if (opts?.workflow?.bundleContent || opts?.workflow?.isolate || opts?.workflow?.context) {
      // Create an enhanced options object that includes bundle variables
      const enhancedOptions = { ...options };

      // Get all template variables using the bundle-aware getQueryVariables
      const templateVariables = getQueryVariables(
        object,
        enhancedOptions,
        () => {}, // addLog function - use empty for data queries
        opts.workflow.bundleContent,
        opts.workflow.isolate,
        opts.workflow.context
      );

      // Merge template variables back into options for resolution
      Object.assign(enhancedOptions, templateVariables);

      // Use the standard parseQueryOptions logic but with enhanced options
      return this.parseQueryOptionsInternal(
        object,
        enhancedOptions,
        organization_id,
        environmentId,
        user,
        collectedSecretValues,
        pluginKind
      );
    }

    // Fallback to original logic for non-bundle contexts
    return this.parseQueryOptionsInternal(
      object,
      options,
      organization_id,
      environmentId,
      user,
      collectedSecretValues,
      pluginKind
    );
  }

  private async parseQueryOptionsInternal(
    object: any,
    options: object,
    organization_id: string,
    environmentId?: string,
    user?: User,
    collectedSecretValues?: string[],
    pluginKind?: string
  ): Promise<object> {
    const stack: any[] = [{ obj: object, key: null, parent: null }];

    while (stack.length > 0) {
      const { obj, key, parent } = stack.pop();

      // Case 1: Object
      if (typeof obj === 'object' && obj !== null && !Array.isArray(obj)) {
        Object.keys(obj).forEach((k) => {
          stack.push({ obj: obj[k], key: k, parent: obj });
        });
        continue;
      }

      // Case 2: Array
      if (Array.isArray(obj)) {
        obj.forEach((element, index) => {
          stack.push({ obj: element, key: index, parent: obj });
        });
        continue;
      }

      // Case 3: String
      if (typeof obj === 'string') {
        // Preserve newlines in the query text itself.
        // A newline-flattened form is only used for whole-string map lookups.
        // Flattening the query text here would collapse a multi-line query into a single line,
        // so a leading `-- comment` would then comment out the entire query.
        let resolvedValue = obj;
        const flattenedForLookup = obj.replace(/\n/g, ' ');

        // a: Handle strings with both {{ }} and %% (%% - deprecated removed) TODO: CHECK IF ITS NEEDED
        if (typeof resolvedValue === 'string' && resolvedValue.includes('{{') && resolvedValue.includes('}}')) {
          const resolvedVar = options[flattenedForLookup];
          if (parent && key !== null) {
            parent[key] = resolvedVar;
          }
        }

        // b: Handle {{constants.}} or {{secrets.}}
        if (
          (typeof resolvedValue === 'string' && resolvedValue.includes('{{constants.')) ||
          resolvedValue.includes('{{secrets.') ||
          resolvedValue.includes('{{globals.server.')
        ) {
          const resolvingConstant = await this.dataSourceUtilService.resolveConstants(
            resolvedValue,
            organization_id,
            environmentId,
            user,
            collectedSecretValues
          );
          resolvedValue = resolvingConstant;
          if (parent && key !== null) {
            parent[key] = resolvedValue;
          }
        }

        // SQL injection prevention: inside a SQL-mode query, bind user-supplied {{}} values as
        // named parameters instead of interpolating them into the SQL text. Runs after (b) so
        // constants/secrets/globals.server are already resolved server-side and never bound
        // from client-supplied values.
        const sqlParamConfig = SQL_PARAMETERIZED_PLUGINS[pluginKind ?? ''];
        if (sqlParamConfig?.fields.includes(key) && sqlParamConfig.isSql(parent)) {
          const params: [string, any][] = Array.isArray(parent.query_params) ? [...parent.query_params] : [];
          const indexByVariable = new Map<string, number>();
          let bound = false;

          // '{{var}}' / "{{var}}" lose their quotes: a bind param inside a string literal is not bound.
          const parameterizedQuery = resolvedValue.replace(/(['"]?)(\{\{.*?\}\})\1/gs, (match, _quote, variable) => {
            const optionKey = variable.replace(/\n/g, ' ');
            if (!Object.prototype.hasOwnProperty.call(options, optionKey)) return match;
            const value = (options as any)[optionKey];
            // Positional markers (?) need one value per occurrence; named markers reuse one value.
            let index = sqlParamConfig.positional ? undefined : indexByVariable.get(variable);
            if (index === undefined) {
              index = params.length;
              params.push([`tj_param_${index}`, value]);
              indexByVariable.set(variable, index);
            }
            bound = true;
            return sqlParamConfig.placeholder(index, parent, value);
          });

          if (bound) {
            parent[key] = parameterizedQuery;
            parent.query_params = params;
            continue;
          }
        }

        // d: Simple variable replacement for single {{variable}}
        if (
          typeof resolvedValue === 'string' &&
          (resolvedValue.match(/^{{{.*}}}$/) || // Triple brace objects - accepts anything between {{{ }}}
            (resolvedValue.startsWith('{{') &&
              resolvedValue.endsWith('}}') &&
              (resolvedValue.match(/{{/g) || [])?.length === 1)) // Single variables
        ) {
          resolvedValue = options[flattenedForLookup];
          if (parent && key !== null) {
            parent[key] = resolvedValue;
          }
        }

        // c: Replace all occurrences of {{ }} variables
        else if (
          typeof resolvedValue === 'string' &&
          resolvedValue?.match(/\{\{(.*?)\}\}/gs)?.length > 0 &&
          !resolvedValue.match(/^\{\{[^}]*\}\}$/) // Only exclude if entire string is one template variable
        ) {
          const variables = resolvedValue.match(/\{\{(.*?)\}\}/gs);

          for (const variable of variables || []) {
            // Lookup keys are built from newline-flattened text (see `flattenedForLookup` above),
            // so a variable matched across multiple lines must be flattened the same way to find it.
            const lookupKey = variable.replace(/\n/g, ' ');
            let replacement = (options as any)[lookupKey];

            // Check if the replacement is an object
            if (typeof replacement === 'object' && replacement !== null) {
              // Ensure parent is a non-empty array before attempting to access its first element
              if (Array.isArray(parent) && parent.length > 0) {
                // Assign replacement value based on the first item in the parent array
                replacement = replacement[parent[0]] || replacement;
              }
            }
            // Check type of replacement and assign accordingly
            if (typeof replacement === 'string' || typeof replacement === 'number') {
              // If replacement is a string, perform the replace
              // Replacer function: a plain string would read `$&` and `$'` as patterns.
              resolvedValue = resolvedValue.replace(variable, () => String(replacement));
            } else {
              // If replacement is an object or an array, assign the whole value to resolvedValue
              resolvedValue = resolvedValue.replace(variable, () => JSON.stringify(replacement));
            }
          }
          if (parent && key !== null) {
            parent[key] = resolvedValue;
          }
        }

        // e: Handle strings with %%
        // Removed code since variables are deprecated

        // f: Replace all %% variables
        //disallow strings with spaces in between '%%' eg. '%% hghgh hg %%'
        // Removed code since variables are deprecated
      }
    }

    return object;
  }
}
