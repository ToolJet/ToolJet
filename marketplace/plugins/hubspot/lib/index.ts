import {
  QueryError,
  QueryResult,
  QueryService,
  User,
  App,
  OAuthUnauthorizedClientError,
  getCurrentToken,
  validateAndSetRequestOptionsBasedOnAuthType,
} from '@tooljet-marketplace/common';
import { SourceOptions, ConvertedFormat, AuthSourceDetails } from './types';
import got, { Headers, OptionsOfTextResponseBody } from 'got';

const HUBSPOT_TOKEN_URL = 'https://api.hubapi.com/oauth/v1/token';

// HubSpot error bodies are JSON, but gateways can answer with plain text
const parseBody = (body: unknown): unknown => {
  if (typeof body !== 'string') return body;
  try {
    return JSON.parse(body);
  } catch {
    return body;
  }
};

export default class Hubspot implements QueryService {
  async run(
    sourceOptions: any,
    queryOptions: any,
    dataSourceId: string,
    dataSourceUpdatedAt: string,
    context?: { user?: User; app?: App }
  ): Promise<QueryResult> {
    let result = {};
    if (sourceOptions['oauth_type'] === 'tooljet_app') {
      sourceOptions['client_id'] = process.env.HUBSPOT_CLIENT_ID;
      sourceOptions['client_secret'] = process.env.HUBSPOT_CLIENT_SECRET;
    }
    const operation = queryOptions.operation;
    const accessToken = sourceOptions['access_token'];
    const baseUrl = 'https://api.hubapi.com';
    const path = queryOptions['path'];
    let url = `${baseUrl}${path}`;
    const pathParams = queryOptions['params']['path'];
    const queryParams = queryOptions['params']['query'];
    const bodyParams = queryOptions['params']['request'];

    for (const param of Object.keys(pathParams)) {
      url = url.replace(`{${param}}`, pathParams[param]);
    }

    let requestOptions;
    if (sourceOptions['multiple_auth_enabled']) {
      const customHeaders = { 'tj-x-forwarded-for': '::1' };
      const authSourceDetails: AuthSourceDetails = {
        baseUrl: 'https://api.hubapi.com',
        authUrl: 'https://app.hubspot.com/oauth/authorize',
        scope: sourceOptions.scopes,
        accessTokenUrl: 'https://api.hubapi.com/oauth/v1/token',
        accessTokenCustomHeaders: [['Content-Type', 'application/x-www-form-urlencoded']],
      };
      const newSourcOptions = this.constructSourceOptions(sourceOptions, authSourceDetails);
      const authValidatedRequestOptions = this.convertQueryOptions(queryOptions, customHeaders);
      const _requestOptions = await validateAndSetRequestOptionsBasedOnAuthType(
        newSourcOptions,
        context,
        authValidatedRequestOptions as any,
        { kind: 'hubspot' }
      );
      if (_requestOptions.status === 'needs_oauth') return _requestOptions;
      requestOptions = _requestOptions.data as OptionsOfTextResponseBody;
    } else {
      // No token means the connection never completed; the server answers this error with a reconnect prompt
      if (!accessToken) {
        throw new OAuthUnauthorizedClientError(
          'Query could not be completed',
          'HubSpot is not connected. Connect to HubSpot again.',
          {}
        );
      }
      requestOptions =
        operation === 'get' || operation === 'delete'
          ? {
              method: operation,
              headers: this.authHeader(accessToken),
              searchParams: queryParams,
            }
          : {
              method: operation,
              headers: this.authHeader(accessToken),
              json: bodyParams,
              searchParams: queryParams,
            };
    }
    try {
      const response = await got(url, requestOptions);
      if (response && response.body) {
        try {
          result = JSON.parse(response.body);
        } catch (parseError) {
          result = response.body;
        }
      } else {
        result = 'Query Success';
      }
    } catch (error) {
      const errorMessage = error.response?.statusMessage ?? error.message ?? 'Query could not be completed';
      const errorResponse = {
        statusCode: error.response?.statusCode,
        statusMessage: error.response?.statusMessage,
        body: parseBody(error.response?.body),
      };
      // 401 = expired or revoked token; this error type makes the server refresh it or ask to reconnect
      if (error.response?.statusCode === 401) {
        throw new OAuthUnauthorizedClientError('Query could not be completed', errorMessage, errorResponse);
      }
      throw new QueryError('Query could not be completed', errorMessage, errorResponse);
    }
    return {
      status: 'ok',
      data: result,
    };
  }

  // Called by the server after run() throws OAuthUnauthorizedClientError; it saves the new tokens and retries
  async refreshToken(
    sourceOptions: any,
    dataSourceId?: string,
    userId?: string,
    isAppPublic?: boolean
  ): Promise<{ access_token: string; refresh_token: string }> {
    const refreshToken: string | undefined = sourceOptions['multiple_auth_enabled']
      ? getCurrentToken(true, sourceOptions['tokenData'], userId, isAppPublic)?.refresh_token
      : sourceOptions['refresh_token'] ?? sourceOptions['tokenData']?.refresh_token;

    if (!refreshToken) {
      throw new OAuthUnauthorizedClientError(
        'Query could not be completed',
        'HubSpot refresh token not found. Connect to HubSpot again.',
        {}
      );
    }

    // Fixed token URL: client credentials must never go to the editable access_token_url option
    const { clientId, clientSecret } = this.getOAuthCredentials(sourceOptions);
    const form = new URLSearchParams({
      grant_type: 'refresh_token',
      client_id: clientId,
      client_secret: clientSecret,
      refresh_token: refreshToken,
    });

    let result: { access_token?: string; refresh_token?: string };
    try {
      const response = await got(HUBSPOT_TOKEN_URL, {
        method: 'post',
        body: form.toString(),
        headers: { 'Content-Type': 'application/x-www-form-urlencoded', Accept: 'application/json' },
      });
      result = parseBody(response.body) as typeof result;
    } catch (error) {
      const statusCode = error.response?.statusCode;
      const errorDetails = { statusCode, body: parseBody(error.response?.body) };
      // 4xx = refresh token revoked or invalid; the server turns this into a reconnect prompt
      if (statusCode >= 400 && statusCode < 500) {
        throw new OAuthUnauthorizedClientError('Could not refresh HubSpot access token', error.message, errorDetails);
      }
      throw new QueryError('Could not refresh HubSpot access token', error.message, errorDetails);
    }

    if (!result?.access_token) {
      throw new QueryError('Could not refresh HubSpot access token', 'HubSpot did not return an access token', {});
    }
    return { access_token: result.access_token, refresh_token: result.refresh_token ?? refreshToken };
  }
  authHeader(token: string): Headers {
    return {
      Authorization: `Bearer ${token}`,
      'Content-Type': 'application/json',
    };
  }

  authUrl(source_options: SourceOptions): string {
    const { clientId, clientSecret, scopes, redirectUri } = this.getOAuthCredentials(source_options);
    const oauth_type = source_options.oauth_type.value;

    if (!clientId) {
      throw new Error(
        `HubSpot OAuth "clientId" ${oauth_type === 'tooljet_app' ? 'environment variable' : 'config'} is missing`
      );
    }

    if (!clientSecret) {
      throw new Error(
        `HubSpot OAuth "clientSecret" ${oauth_type === 'tooljet_app' ? 'environment variable' : 'config'} is missing`
      );
    }

    if (!scopes) {
      throw new Error(`HubSpot OAuth "scope" config is missing`);
    }

    const baseUrl = 'https://app.hubspot.com/oauth/authorize';

    const params = new URLSearchParams({
      response_type: 'code',
      client_id: clientId,
      redirect_uri: redirectUri,
      scope: scopes,
    });

    const authUrl = `${baseUrl}?${params.toString()}`;
    return authUrl;
  }

  async accessDetailsFrom(authCode: string, source_options: any, resetSecureData = false): Promise<object> {
    if (resetSecureData) {
      return [
        ['access_token', ''],
        ['refresh_token', ''],
      ];
    }
    const { clientId, clientSecret, redirectUri } = this.getOAuthCredentials(source_options);

    const accessTokenUrl = 'https://api.hubapi.com/oauth/v1/token';
    const grantType = 'authorization_code';

    const data = new URLSearchParams({
      grant_type: grantType,
      client_id: clientId,
      client_secret: clientSecret,
      redirect_uri: redirectUri,
      code: authCode,
    });

    const authDetails = [];

    try {
      const response = await got(accessTokenUrl, {
        method: 'post',
        body: data.toString(),
        headers: {
          'Content-Type': 'application/x-www-form-urlencoded',
          Accept: 'application/json',
        },
      });

      const result = JSON.parse(response.body);

      if (response.statusCode !== 200) {
        throw Error('could not connect to HubSpot');
      }

      if (result['access_token']) {
        authDetails.push(['access_token', result['access_token']]);
      }

      if (result['refresh_token']) {
        authDetails.push(['refresh_token', result['refresh_token']]);
      }
    } catch (error) {
      console.log(error.response?.body || error.message);
      throw Error('could not connect to HubSpot');
    }
    return authDetails;
  }

  private normalizeSourceOptions(source_options: any): Record<string, any> {
    if (!Array.isArray(source_options)) {
      return source_options;
    }

    const normalized = {};
    source_options.forEach((item) => {
      normalized[item.key] = item.value;
    });
    return normalized;
  }

  private getOptionValue(option: any): any {
    if (option?.value !== undefined) {
      return option.value;
    }
    return option;
  }

  getOAuthCredentials(source_options: any) {
    const options = this.normalizeSourceOptions(source_options);
    const oauthType = this.getOptionValue(options.oauth_type);
    let clientId = this.getOptionValue(options.client_id);
    let clientSecret = this.getOptionValue(options.client_secret);
    const tenantId = this.getOptionValue(options.tenant_id);
    const accessTokenUrl = this.getOptionValue(options.access_token_url);
    const scopes = this.getOptionValue(options.scopes);

    let host = process.env.TOOLJET_HOST;
    if (oauthType === 'tooljet_app') {
      clientId = process.env.HUBSPOT_CLIENT_ID;
      clientSecret = process.env.HUBSPOT_CLIENT_SECRET;
    } else {
      host = this.getOptionValue(options.tj_redirect_host) || process.env.TOOLJET_HOST;
    }

    const subpath = process.env.SUB_PATH;
    const fullUrl = `${host}${subpath ? subpath : '/'}`;
    const redirectUri = `${fullUrl}oauth2/authorize`;

    return { clientId, clientSecret, tenantId, accessTokenUrl, scopes, redirectUri };
  }

  constructSourceOptions = (sourceOptions, props: AuthSourceDetails) => {
    const baseUrl = props.baseUrl;
    const authUrl = props.authUrl;
    const scope = props.scope;
    const accessTokenUrl = props.accessTokenUrl;
    const headerPrefix = props.headerPrefix ? props.headerPrefix : 'Bearer ';
    const accessTokenCustomHeaders = props.accessTokenCustomHeaders ? props.accessTokenCustomHeaders : [['', '']];
    const addSourceOptions = {
      url: baseUrl,
      auth_url: authUrl,
      add_token_to: 'header',
      header_prefix: headerPrefix,
      access_token_url: accessTokenUrl,
      audience: '',
      username: '',
      password: '',
      bearer_token: '',
      client_auth: 'header',
      headers: [
        ['', ''],
        ['tj-x-forwarded-for', '::1'],
      ],
      custom_query_params: [['', '']],
      custom_auth_params: [['', '']],
      access_token_custom_headers: accessTokenCustomHeaders,
      ssl_certificate: 'none',
      retry_network_errors: true,

      scopes: this.encodeOAuthScope(scope),
    };
    const newSourcOptions = {
      ...sourceOptions,
      ...addSourceOptions,
    };
    return newSourcOptions;
  };

  encodeOAuthScope = (scope: string): string => {
    return encodeURIComponent(scope);
  };

  convertQueryOptions = (queryOptions: any, customHeaders?: Record<string, string>): any => {
    // Extract operation and params
    const { operation, params } = queryOptions;

    // Start building the result
    const result: ConvertedFormat = {
      method: operation.toLowerCase(),
      headers: customHeaders || {},
    };

    // Convert query params to URLSearchParams if they exist
    if (params.query && Object.keys(params.query).length > 0) {
      const urlParams = new URLSearchParams();

      Object.entries(params.query).forEach(([key, value]) => {
        if (value !== undefined && value !== null) {
          // Check if value is an array or object (matching Function 1's approach)
          if (Array.isArray(value) || Object.prototype.toString.call(value) === '[object Object]') {
            // Stringify arrays and objects
            const stringifiedValue = JSON.stringify(value);
            urlParams.append(key, stringifiedValue);
          } else {
            // For primitive values, just convert to string
            urlParams.append(key, String(value));
          }
        }
      });

      result.searchParams = urlParams;
    }

    if (!['get', 'delete'].includes(result.method) && params.request) {
      result.json = params.request;
    }

    return result;
  };
}
