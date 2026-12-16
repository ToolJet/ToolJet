import {
  QueryResult,
  User,
  App,
  OAuthUnauthorizedClientError,
  QueryError,
  QueryService,
  getRefreshedToken,
  validateAndSetRequestOptionsBasedOnAuthType,
  getAuthUrl,
  validateUrlForSSRF,
  getSSRFProtectionOptions,
  queryErrorMessage,
  keysChangedByAuth,
  redactRequestDiagnostics,
} from '@tooljet-plugins/common';
import { SourceOptions, QueryOptions, RestAPIResult } from './types';
import got, { HTTPError, OptionsOfTextResponseBody } from 'got';
import urrl from 'url';

export default class Openapi implements QueryService {
  private resolvePathParams(params: any, path: string) {
    let newString = path;
    Object.entries(params).map(([key, value]) => {
      newString = newString.replace(`{${key}}`, value as any);
    });
    return newString;
  }

  private sanitizeObject(params: any) {
    Object.keys(params).forEach((key) => (params[key] === '' ? delete params[key] : {}));
    return params;
  }

  private parseValue = (value) => {
    if (typeof value !== 'string') return value;
    try {
      return JSON.parse(value);
    } catch (e) {
      return value;
    }
  };

  private parseRequest = (obj) => {
    if (!obj) return obj;
    return Object.keys(obj).reduce((acc, key) => {
      acc[key] = this.parseValue(obj[key]);
      return acc;
    }, {});
  };

  async run(
    sourceOptions: SourceOptions,
    queryOptions: QueryOptions,
    dataSourceId: string,
    dataSourceUpdatedAt: string,
    context?: { user?: User; app?: App }
  ): Promise<RestAPIResult> {
    const { host, path, operation, params } = queryOptions;
    const { request, query, header, path: pathParams } = params;
    const resolvedHost = sourceOptions.host || host;
    const url = new URL(resolvedHost + this.resolvePathParams(pathParams, path));

    // SSRF Protection: Validate URL before making request
    await validateUrlForSSRF(url.toString());

    const parsedRequest = request ? this.parseRequest(request) : undefined;
    const json =
      operation !== 'get' && parsedRequest && Object.keys(parsedRequest).length > 0
        ? this.sanitizeObject(parsedRequest)
        : undefined;

    const _requestOptions: OptionsOfTextResponseBody = {
      method: operation,
      headers: header,
      searchParams: {
        ...query,
      },
    };

    if (json && Object.keys(json).length > 0) {
      _requestOptions.json = json;
    }

    // Snapshot before auth: the API-key handler writes into these objects in place.
    const headersBeforeAuth = { ...header };
    const queryBeforeAuth = { ...query };

    const authValidatedRequestOptions: QueryResult = await validateAndSetRequestOptionsBasedOnAuthType(
      sourceOptions,
      context,
      _requestOptions,
      { url }
    );
    const { status, data } = authValidatedRequestOptions;
    if (status === 'needs_oauth') return authValidatedRequestOptions;

    const requestOptions = data as OptionsOfTextResponseBody;

    // Apply SSRF protection options (custom DNS lookup + redirect validation)
    // Pass requestOptions to properly merge hooks and other options
    const finalOptions = getSSRFProtectionOptions(undefined, requestOptions);

    // The credentials were just added to the request; the diagnostics returned below must not echo them.
    const changedByAuth = {
      headers: keysChangedByAuth(headersBeforeAuth, requestOptions.headers as Record<string, unknown>),
      query: keysChangedByAuth(queryBeforeAuth, requestOptions.searchParams as Record<string, unknown>),
    };
    const safeRequest = (request: { requestUrl: URL | string; options: { headers: Record<string, unknown> } }) =>
      redactRequestDiagnostics({ url: request.requestUrl.toString(), headers: request.options.headers }, changedByAuth);

    let result = {};
    let requestObject = {};
    let responseObject = {};
    let responseHeaders = {};

    try {
      const response = await got(url, finalOptions);
      const contentType = response.headers['content-type'];

      result = contentType && contentType.includes('application/json') ? JSON.parse(response.body) : response.body;

      const request = safeRequest(response.request);
      requestObject = {
        requestUrl: request.url,
        method: response.request.options.method,
        headers: request.headers,
        params: urrl.parse(request.url, true).query,
      };

      responseObject = {
        body: response.body,
        statusCode: response.statusCode,
      };

      responseHeaders = response.headers;
    } catch (error) {
      // Not the error itself: it holds the request options, credentials included.
      console.error(`Error while calling OpenAPI endpoint. status code: ${error?.response?.statusCode}`);

      if (error instanceof HTTPError) {
        const request = safeRequest(error.request);
        result = {
          requestObject: {
            requestUrl: request.url,
            requestHeaders: request.headers,
            requestParams: urrl.parse(request.url, true).query,
          },
          responseObject: {
            statusCode: error.response.statusCode,
            responseBody: error.response.body,
          },
          responseHeaders: error.response.headers,
        };
      }
      if (sourceOptions['auth_type'] === 'oauth2' && error?.response?.statusCode == 401) {
        throw new OAuthUnauthorizedClientError('Unauthorized status from API server', error.message, result);
      }
      throw new QueryError(queryErrorMessage(error), error.message, result);
    }

    return {
      status: 'ok',
      data: result,
      request: requestObject,
      response: responseObject,
      responseHeaders,
    };
  }

  authUrl(sourceOptions: SourceOptions): string {
    return getAuthUrl(sourceOptions);
  }

  async refreshToken(sourceOptions: any, error: any, userId: string, isAppPublic: boolean) {
    return getRefreshedToken(sourceOptions, error, userId, isAppPublic);
  }

  async listTables(
    sourceOptions: SourceOptions,
    dataSourceId: string,
    dataSourceUpdatedAt: string
  ): Promise<QueryResult> {
    try {
      const spec = sourceOptions.spec;
      const paths = spec?.paths || {};

      const endpoints = Object.entries(paths).flatMap(([path, methods]: [string, any]) =>
        Object.keys(methods)
          .filter((m) => ['get', 'post', 'put', 'patch', 'delete', 'head', 'options'].includes(m))
          .map((method) => ({
            path,
            method: method.toUpperCase(),
            summary: methods[method]?.summary || '',
            operationId: methods[method]?.operationId || '',
          }))
      );

      return { status: 'ok', data: endpoints };
    } catch (err) {
      throw new QueryError('Could not fetch endpoints', err.message, {});
    }
  }
}
