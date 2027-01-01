const urrl = require('url');
import { readFileSync } from 'fs';
import * as tls from 'tls';
import {
  QueryError,
  QueryResult,
  QueryService,
  cleanSensitiveData,
  redactHeaders,
  User,
  App,
  OAuthUnauthorizedClientError,
  getRefreshedToken,
  isEmpty,
  validateAndSetRequestOptionsBasedOnAuthType,
  sanitizeHeaders,
  sanitizeCookies,
  cookiesToString,
  sanitizeSearchParams,
  getAuthUrl,
  validateUrlForSSRF,
  getSSRFProtectionOptions,
  queryErrorMessage,
  cancelOnAbort,
  limitResponseSize,
} from '@tooljet-plugins/common';
const FormData = require('form-data');
const JSON5 = require('json5');
import got, { HTTPError, OptionsOfTextResponseBody, TimeoutError } from 'got';
import { SourceOptions } from './types';
import { SignatureV4 } from '@smithy/signature-v4';
import { Sha256 } from '@aws-crypto/sha256-js';

// Default 120 secs, matching the default statement timeout of the SQL data sources
const DEFAULT_REQUEST_TIMEOUT_MS = 120000;

function toNonNegativeNumber(value: unknown): number | undefined {
  if (value === undefined || value === null || (typeof value === 'string' && value.trim() === '')) return undefined;
  const number = Number(value);
  return Number.isFinite(number) && number >= 0 ? number : undefined;
}

// Resolution order: the query's own timeout, then the data source's request timeout, then the default.
// A value of 0 disables the timeout.
export function resolveRequestTimeout(sourceOptions: any, queryOptions: any): number | undefined {
  const timeout =
    toNonNegativeNumber(queryOptions?.query_timeout) ??
    toNonNegativeNumber(sourceOptions?.request_timeout) ??
    DEFAULT_REQUEST_TIMEOUT_MS;
  return timeout > 0 ? timeout : undefined;
}

function isFileObject(value: unknown): value is Record<string, string> {
  if (typeof value !== 'object' || value === null) return false;
  const objectKeys = Object.keys(value);

  // Check keys common to both old and new file object formats.
  // 'base64Data' is specific enough to avoid false positives on regular objects.
  return (
    objectKeys.includes('name') && // filename e.g. example.zip
    objectKeys.includes('type') && // MIME type e.g. application/zip
    objectKeys.includes('base64Data') // file content encoded as base64
  );
}

interface RestAPIResult extends QueryResult {
  metadata?: Array<object> | object;
}

export default class RestapiQueryService implements QueryService {
  async run(
    sourceOptions: any,
    queryOptions: any,
    dataSourceId: string,
    dataSourceUpdatedAt: string,
    context?: { user?: User; app?: App; signal?: AbortSignal; maxResponseBytes?: number }
  ): Promise<RestAPIResult> {
    const hasDataSource = dataSourceId !== undefined;
    const url = this.constructUrl(sourceOptions, queryOptions, hasDataSource);

    // SSRF Protection: Validate URL before making request
    await validateUrlForSSRF(url);

    const _requestOptions = await this.constructValidatedRequestOptions(
      context,
      sourceOptions,
      queryOptions,
      hasDataSource,
      url
    );

    if (_requestOptions.status === 'needs_oauth') return _requestOptions;
    const requestOptions = _requestOptions.data as OptionsOfTextResponseBody;

    // Apply SSRF protection options (custom DNS lookup + redirect validation)
    // Pass requestOptions to properly merge hooks and other options
    const finalOptions = getSSRFProtectionOptions(undefined, requestOptions);

    try {
      const response = await limitResponseSize(
        cancelOnAbort(got(url, finalOptions), context?.signal),
        context?.maxResponseBytes
      );
      const { result, requestObject, responseObject } = this.handleResponse(response);

      return {
        status: 'ok',
        data: result,
        metadata: {
          request: requestObject,
          response: responseObject,
        },
      };
    } catch (error) {
      throw this.handleError(error, sourceOptions);
    }
  }

  private async constructValidatedRequestOptions(
    context: { user?: User; app?: App },
    sourceOptions: any,
    queryOptions: any,
    hasDataSource: boolean,
    url: string
  ) {
    const headers = sanitizeHeaders(sourceOptions, queryOptions, hasDataSource);
    const method = queryOptions['method'];
    const searchParams = this.buildSearchParams(sourceOptions, queryOptions, hasDataSource, url);
    const requestTimeout = resolveRequestTimeout(sourceOptions, queryOptions);
    const _requestOptions: OptionsOfTextResponseBody = {
      method,
      ...this.fetchHttpsCertsForCustomCA(sourceOptions),
      headers,
      searchParams,
      ...(queryOptions['retry_network_errors'] === true ? {} : { retry: 0 }),
      ...(requestTimeout && { timeout: { request: requestTimeout } }),
    };
    this.addCookiesToRequest(sourceOptions, queryOptions, hasDataSource, _requestOptions);

    const body = this.constructRequestBody(sourceOptions, queryOptions, hasDataSource);
    this.addBodyToRequest(_requestOptions, body);
    let authValidatedRequestOptions;

    if (sourceOptions['auth_type'] === 'aws_v4') {
      authValidatedRequestOptions = await this.handleAwsSigV4Authentication(sourceOptions, _requestOptions, { url });
      return authValidatedRequestOptions;
    }

    authValidatedRequestOptions = await validateAndSetRequestOptionsBasedOnAuthType(
      sourceOptions,
      context,
      _requestOptions
    );
    return authValidatedRequestOptions;
  }

  constructRequestBody(
    sourceOptions: any,
    queryOptions: any,
    hasDataSource: boolean
  ): undefined | string | Record<string, unknown> {
    if (queryOptions.method === 'get') return undefined;
    if (queryOptions['body_toggle']) {
      // FIXME: Remove json_body usage with data migration
      // For backward compatibility, check if JSON body was previously used
      queryOptions['raw_body'] ||= queryOptions['json_body'];
      return queryOptions['raw_body'];
    }

    const _body = (queryOptions.body || []).filter((o) => {
      return o.some((e) => !isEmpty(e));
    });
    // Body params of the source will be overridden by body params of the query
    if (!hasDataSource) return Object.fromEntries(_body);

    const bodyParams = _body.concat(sourceOptions.body || []);
    return Object.fromEntries(bodyParams);
  }

  isJson(str: string) {
    try {
      JSON.parse(str);
    } catch (e) {
      return false;
    }
    return true;
  }

  private maybeParseJson(body: string): any {
    try {
      return JSON5.parse(body);
    } catch {
      return body;
    }
  }

  private constructUrl(sourceOptions: any, queryOptions: any, hasDataSource: boolean): string {
    return hasDataSource ? `${sourceOptions.url || ''}${queryOptions.url || ''}` : queryOptions.url;
  }

  private buildSearchParams(
    sourceOptions: any,
    queryOptions: any,
    hasDataSource: boolean,
    url: string
  ): URLSearchParams {
    const searchParams = new URLSearchParams();

    // Add URL parameters from source options
    for (const param of sourceOptions.url_parameters || []) {
      const [key, value] = param;
      if (key && value) {
        searchParams.append(key, value);
      }
    }

    const paramsFromUrl = urrl.parse(url, true).query;

    // Append parameters to preserve duplicates
    for (const [key, value] of Object.entries(paramsFromUrl)) {
      if (Array.isArray(value)) {
        value.forEach((val) => searchParams.append(key, val));
      } else {
        searchParams.append(key, String(value));
      }
    }

    // Sanitize and append search parameters
    // eslint-disable-next-line prefer-const
    for (let [key, value] of sanitizeSearchParams(sourceOptions, queryOptions, hasDataSource)) {
      if (Array.isArray(value) || Object.prototype.toString.call(value) === '[object Object]') {
        // If the value is an array or object, stringify it
        value = JSON.stringify(value);
        searchParams.append(key, value);
        continue;
      }
      searchParams.append(key, String(value));
    }

    return searchParams;
  }

  private addCookiesToRequest(
    sourceOptions: any,
    queryOptions: any,
    hasDataSource: boolean,
    requestOptions: OptionsOfTextResponseBody
  ) {
    const sanitizedCookies = sanitizeCookies(sourceOptions, queryOptions, hasDataSource);
    const cookieString = cookiesToString(sanitizedCookies);
    if (cookieString) {
      requestOptions.headers['Cookie'] = cookieString;
    }
  }

  private addBodyToRequest(requestOptions: OptionsOfTextResponseBody, body: any) {
    const headers = requestOptions.headers as Record<string, string>;
    const contentType = this.getContentType(headers);

    switch (contentType) {
      case 'application/json':
        requestOptions.json = this.maybeParseJson(body);
        break;
      case 'application/x-www-form-urlencoded':
        this.setFormUrlencodedBody(requestOptions, body);
        break;
      case 'multipart/form-data':
        this.setMultipartFormDataBody(requestOptions, body);
        break;
      default:
        requestOptions.body = body;
        break;
    }
  }

  private getContentType(headers: Record<string, string>): string {
    const contentTypeKey = Object.keys(headers).find((key) => key.toLowerCase() === 'content-type');
    return contentTypeKey ? headers[contentTypeKey].toLowerCase() : 'application/json';
  }

  private setFormUrlencodedBody(requestOptions: OptionsOfTextResponseBody, body: any) {
    typeof body === 'object' ? (requestOptions.form = body) : (requestOptions.body = body);
  }

  private setMultipartFormDataBody(requestOptions: OptionsOfTextResponseBody, body: any) {
    if (!body) return;

    const form = new FormData();
    Object.entries(body).forEach(([key, value]: [string, Record<string, string>]) => {
      if (isFileObject(value)) {
        const fileBuffer = Buffer.from(value.base64Data || '', 'base64');
        form.append(key, fileBuffer, {
          filename: value?.name || '',
          contentType: value?.type || '',
          knownLength: fileBuffer.length,
        });
      } else if (value != null) {
        // Stringify Arrays and Objects before appending to form
        if (Array.isArray(value) || Object.prototype.toString.call(value) === '[object Object]') {
          form.append(key, JSON.stringify(value));
        } else {
          form.append(key, value);
        }
      }
    });
    requestOptions.body = form;
    requestOptions.headers = { ...requestOptions.headers, ...form.getHeaders() };
  }

  private handleResponse(response: any) {
    const result = this.getResponse(response);
    const requestUrl = response?.request?.options?.url?.origin + response?.request?.options?.url?.pathname;
    const requestObject = {
      requestUrl,
      url: response.requestUrl,
      method: response.request.options.method,
      headers: redactHeaders(response.request.options.headers),
      params: urrl.parse(response.request.requestUrl, true).query,
    };

    const responseObject = {
      statusCode: response.statusCode,
      headers: redactHeaders(response.headers),
    };

    return { result, requestObject, responseObject };
  }

  private handleError(error: any, sourceOptions: any): Error {
    console.error(
      `Error while calling REST API endpoint. Status code: ${error?.response?.statusCode}, Message: ${error?.response?.body}`
    );

    if (error instanceof TimeoutError) {
      throw new QueryError(
        'Query timed out',
        `${error.message}. Increase the query's timeout or the data source's request timeout if this endpoint needs more time.`,
        {}
      );
    }

    let result = {};
    let metadata = {};
    if (error instanceof HTTPError) {
      const requestUrl = error?.request?.options?.url?.origin + error?.request?.options?.url?.pathname;
      const requestHeaders = cleanSensitiveData(error?.request?.options?.headers, ['authorization']);
      const requestObject = {
        requestUrl: requestUrl,
        requestHeaders: requestHeaders,
        requestParams: urrl.parse(error.request.requestUrl, true).query,
      };

      const responseObject = {
        statusCode: error.response.statusCode,
        responseBody: error.response.body,
        headers: redactHeaders(error.response.headers),
      };
      metadata = {
        request: requestObject,
        response: responseObject,
      };

      // TODO: Need to remove the request/response related information in result in next MAJOR release.
      // This is now shared in `metadata` key. Keeping this here for backward compatibility.

      result = {
        requestObject: requestObject,
        responseObject: responseObject,
        responseHeaders: error.response.headers,
      };
    }

    if (sourceOptions['auth_type'] === 'oauth2' && error?.response?.statusCode === 401) {
      throw new OAuthUnauthorizedClientError('Unauthorized status from API server', error.message, result);
    }
    throw new QueryError(queryErrorMessage(error), error.message, result, metadata);
  }

  fetchHttpsCertsForCustomCA(sourceOptions: any) {
    let httpsParams: any = {};
    switch (sourceOptions.ssl_certificate) {
      case 'ca_certificate':
        httpsParams = {
          https: {
            certificateAuthority: [sourceOptions.ca_cert],
          },
        };
        break;
      case 'client_certificate':
        httpsParams = {
          https: {
            certificateAuthority: [sourceOptions.ca_cert],
            key: [sourceOptions.client_key],
            certificate: [sourceOptions.client_cert],
          },
        };
        break;
      case 'none':
        httpsParams = {
          https: {
            rejectUnauthorized: false,
          },
        };
        break;
      default:
        break;
    }

    if (process.env.NODE_EXTRA_CA_CERTS) {
      'https' in httpsParams
        ? (httpsParams.https.certificateAuthority = (httpsParams.https?.certificateAuthority || []).concat([
            ...tls.rootCertificates,
            readFileSync(process.env.NODE_EXTRA_CA_CERTS),
          ]))
        : (httpsParams = {
            https: {
              certificateAuthority: [...tls.rootCertificates, readFileSync(process.env.NODE_EXTRA_CA_CERTS)].join('\n'),
            },
          });
    }

    return httpsParams;
  }

  async handleAwsSigV4Authentication(
    sourceOptions: any,
    requestOptions: any,
    additionalOptions?: any
  ): Promise<QueryResult> {
    let credentials;

    if (sourceOptions['use_credential_provider_chain']) {
      const { defaultProvider } = await import('@aws-sdk/credential-provider-node');
      credentials = defaultProvider();
    } else {
      credentials = {
        accessKeyId: sourceOptions['aws_access_key_id'],
        secretAccessKey: sourceOptions['aws_secret_access_key'],
      };
    }

    const url = new URL(additionalOptions.url);

    const signer = new SignatureV4({
      credentials,
      region: sourceOptions['aws_region'],
      service: sourceOptions['aws_service'],
      sha256: Sha256,
    });
    const getBodyForSigning = (requestOptions: any): string | undefined => {
      if (requestOptions.body) return requestOptions.body;
      if (requestOptions.json) return JSON.stringify(requestOptions.json);
      if (requestOptions.form) return new URLSearchParams(requestOptions.form).toString();
      return undefined;
    };

    const signedRequest = await signer.sign({
      method: requestOptions.method.toUpperCase(),
      hostname: url.hostname,
      protocol: url.protocol,
      path: url.pathname,
      headers: {
        ...requestOptions.headers,
        host: url.hostname,
      },
      body: getBodyForSigning(requestOptions),
    });

    return {
      status: 'ok',
      data: {
        ...requestOptions,
        headers: signedRequest.headers,
      },
    };
  }

  private getResponse(response) {
    const contentType: string = response.headers?.['content-type'] ?? '';
    try {
      if (this.isJson(response.body)) {
        return JSON.parse(response.body);
      }
      if (response.rawBody && this.isBinary(contentType)) {
        return Buffer.from(response.rawBody, 'binary').toString('base64');
      }
    } catch (error) {
      console.error('Error while parsing response', error);
    }
    return response.body;
  }

  private isBinary(contentType: string) {
    const binaryPrefixes = ['application/', 'image/'];
    const binaryApplicationTypes = ['application/pdf', 'application/zip'];

    for (const binaryPrefix of binaryPrefixes) {
      if (contentType?.startsWith(binaryPrefix)) {
        if (binaryPrefix === 'application/') return binaryApplicationTypes.includes(contentType);
        return true;
      }
    }
    return false;
  }

  authUrl(sourceOptions: SourceOptions): string {
    return getAuthUrl(sourceOptions);
  }

  async refreshToken(sourceOptions: any, error: any, userId: string, isAppPublic: boolean) {
    return getRefreshedToken(sourceOptions, error, userId, isAppPublic);
  }
}
