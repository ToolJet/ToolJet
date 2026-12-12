import {
  QueryError,
  QueryService,
  OAuthUnauthorizedClientError,
  getCurrentToken,
  User,
  App,
} from '@tooljet-marketplace/common';
import { SourceOptions, QueryResult } from './types';
import got from 'got';
import crypto from 'crypto';
const FormData = require('form-data');

const SANDBOX_URL = 'https://sandbox-quickbooks.api.intuit.com';
const TOKEN_URL = 'https://oauth.platform.intuit.com/oauth2/v1/tokens/bearer';

// File Picker components resolve to { name, type, base64Data } — used to tell a real
// uploaded file apart from a plain string/object body param.
function isFileObject(value: unknown): value is { name?: string; type?: string; base64Data?: string } {
  if (typeof value !== 'object' || value === null) return false;
  const keys = Object.keys(value);
  return keys.includes('name') && keys.includes('type') && keys.includes('base64Data');
}

export default class QuickBooks implements QueryService {
  authUrl(source_options: SourceOptions): string {
    const host = source_options?.tj_redirect_host?.value || process.env.TOOLJET_HOST;
    const subpath = process.env.SUB_PATH;
    const fullUrl = `${host}${subpath ? subpath : '/'}`;

    const clientId = source_options?.client_id?.value;

    if (!clientId) {
      throw new QueryError('Invalid configuration', 'Missing OAuth credentials: "client_id" not provided.', {
        code: 'MISSING_OAUTH_CREDENTIALS',
      });
    }

    const scope = encodeURIComponent(source_options?.scopes?.value || '');
    const redirectUri = `${fullUrl}oauth2/authorize`;
    const state = crypto.randomUUID();

    return (
      `https://appcenter.intuit.com/connect/oauth2?response_type=code&client_id=${clientId}` +
      `&redirect_uri=${redirectUri}&scope=${scope}&state=${state}&access_type=offline`
    );
  }

  private getBasicAuthHeader(clientId: string, clientSecret: string): string {
    return `Basic ${Buffer.from(`${clientId}:${clientSecret}`).toString('base64')}`;
  }

  async accessDetailsFrom(authCode: string, source_options: any, resetSecureData = false): Promise<object> {
    if (resetSecureData) {
      return [
        ['access_token', ''],
        ['refresh_token', ''],
      ];
    }

    const getOption = (key: string) =>
      Array.isArray(source_options)
        ? source_options.find((item: any) => item.key === key)?.value
        : source_options?.[key];

    const clientId = getOption('client_id');
    const clientSecret = getOption('client_secret');
    const redirectHost = getOption('tj_redirect_host') || process.env.TOOLJET_HOST;
    const redirectUri = `${redirectHost}${process.env.SUB_PATH || '/'}oauth2/authorize`;

    console.log('[QuickBooks] Token exchange — redirectUri:', redirectUri);

    const data = new URLSearchParams({
      code: authCode,
      grant_type: 'authorization_code',
      redirect_uri: redirectUri,
    });

    try {
      const response = await got(TOKEN_URL, {
        method: 'post',
        headers: {
          Authorization: this.getBasicAuthHeader(clientId, clientSecret),
          'Content-Type': 'application/x-www-form-urlencoded',
        },
        body: data.toString(),
        responseType: 'json',
      });

      const tokenResponse = response.body as { access_token: string; refresh_token: string };
      console.log('[QuickBooks] Token exchange successful, access_token present:', !!tokenResponse.access_token);

      return [
        ['access_token', tokenResponse.access_token],
        ['refresh_token', tokenResponse.refresh_token],
      ];
    } catch (error: any) {
      const parsed = error?.response?.body || error;
      const errorMessage =
        typeof parsed === 'object'
          ? parsed?.error || JSON.stringify(parsed)
          : error?.message || 'Token exchange failed';
      console.error('[QuickBooks] Token exchange failed:', errorMessage, 'status:', error?.response?.statusCode);
      throw new QueryError('Failed to retrieve access tokens', errorMessage, {
        status: error?.response?.statusCode,
        response: parsed,
      });
    }
  }

  async refreshToken(sourceOptions: any, dataSourceId?: string, userId?: string, isAppPublic?: boolean) {
    const isMultiAuthEnabled = sourceOptions['multiple_auth_enabled'];
    const currentToken = isMultiAuthEnabled
      ? getCurrentToken(true, sourceOptions['tokenData'], userId, isAppPublic)
      : null;
    const refreshTokenValue = isMultiAuthEnabled ? currentToken?.['refresh_token'] : sourceOptions['refresh_token'];

    if (!refreshTokenValue) {
      throw new QueryError('Query could not be completed', 'Missing refresh_token', { code: 'MISSING_REFRESH_TOKEN' });
    }

    const clientId = sourceOptions.client_id;
    const clientSecret = sourceOptions.client_secret;

    const data = new URLSearchParams({
      grant_type: 'refresh_token',
      refresh_token: refreshTokenValue,
    });

    try {
      const response = await got(TOKEN_URL, {
        method: 'post',
        headers: {
          Authorization: this.getBasicAuthHeader(clientId, clientSecret),
          'Content-Type': 'application/x-www-form-urlencoded',
        },
        body: data.toString(),
        responseType: 'json',
      });

      const result = response.body as { access_token?: string; refresh_token?: string };

      if (result.access_token) {
        return {
          access_token: result.access_token,
          refresh_token: result.refresh_token || refreshTokenValue, // preserve existing if not reissued
        };
      }

      throw new QueryError('QuickBooksTokenError', 'Access token not found in response', { response: result });
    } catch (error: any) {
      if (error instanceof QueryError) throw error;
      const parsed = error?.response?.body || error;
      const errorMessage =
        typeof parsed === 'object'
          ? parsed?.error_description || parsed?.error || JSON.stringify(parsed)
          : error?.message;
      console.error('[QuickBooks] Token refresh failed:', errorMessage);
      throw new QueryError('QuickBooksTokenRefreshError', errorMessage, {
        status: error?.response?.statusCode,
        response: parsed,
      });
    }
  }

  async run(
    sourceOptions: any,
    queryOptions: any,
    dataSourceId: string,
    dataSourceUpdatedAt?: string,
    context?: { user?: User; app?: App }
  ): Promise<QueryResult> {
    const isMultiAuthEnabled = sourceOptions['multiple_auth_enabled'];
    const accessToken = isMultiAuthEnabled
      ? getCurrentToken(true, sourceOptions['tokenData'], context?.user?.id, context?.app?.isPublic)?.['access_token']
      : sourceOptions['access_token'];
    const companyId = sourceOptions['company_id'];

    if (!accessToken) {
      throw new QueryError('Authentication required', 'No access token found. Please connect to QuickBooks first.', {
        code: 'MISSING_ACCESS_TOKEN',
      });
    }

    if (!companyId) {
      throw new QueryError(
        'Invalid configuration',
        'Missing QuickBooks Company ID. Please add it in the datasource configuration.',
        { code: 'MISSING_COMPANY_ID' }
      );
    }

    if (!companyId) {
      throw new QueryError(
        'Invalid configuration',
        'Missing QuickBooks Company ID. Please add it in the datasource configuration.',
        { code: 'MISSING_COMPANY_ID' }
      );
    }

    const operation = queryOptions?.operation?.toLowerCase?.();
    const path = queryOptions['path'];
    // companyid always comes from the datasource connection, never from the query itself —
    // this overrides any companyid a query might still set in params.path.
    const pathParams = { ...(queryOptions['params']?.['path'] || {}), companyid: companyId };
    const queryParams = queryOptions['params']?.['query'] || {};
    const bodyParams = queryOptions['params']?.['request'] || {};

    // Build URL — always use sandbox for development apps
    let url = `${SANDBOX_URL}${path}`;
    for (const param in pathParams) {
      url = url.split(`{${param}}`).join(encodeURIComponent(pathParams[param]));
    }

    // A crafted path could move the request, and its credentials, to another host.
    let sameHost = false;
    try {
      sameHost = new URL(url).origin === new URL(SANDBOX_URL).origin;
    } catch {
      // unparseable URL: refused below
    }
    if (!sameHost) {
      throw new QueryError('Query could not be completed', 'The request path leads outside the API host', {});
    }

    console.log('[QuickBooks] Request:', operation?.toUpperCase(), url);

    const requestOptions: any = {
      method: operation,
      headers: {
        Authorization: `Bearer ${accessToken}`,
        Accept: 'application/json',
      },
    };

    // Add query params
    if (queryParams && Object.keys(queryParams).length > 0) {
      const searchParams = new URLSearchParams();
      Object.entries(queryParams).forEach(([key, value]) => {
        if (value !== undefined && value !== null && value !== '') {
          searchParams.append(key, String(value));
        }
      });
      if (searchParams.toString()) {
        requestOptions.searchParams = searchParams;
      }
    }

    // Add body for non-GET/DELETE operations
    if (operation && !['get', 'delete'].includes(operation) && bodyParams && Object.keys(bodyParams).length > 0) {
      const bodyKeys = Object.keys(bodyParams);
      // When the spec defines body as type:string, the UI stores user input under a single "body" key.
      // Parse that string as JSON so the QB API receives a proper object.
      if (bodyKeys.length === 1 && bodyKeys[0] === 'body' && typeof bodyParams['body'] === 'string') {
        try {
          requestOptions.json = JSON.parse(bodyParams['body']);
        } catch {
          requestOptions.body = bodyParams['body'];
          requestOptions.headers['Content-Type'] = 'application/json';
        }
      } else {
        requestOptions.json = bodyParams;
      }
      // QuickBooks /query endpoint expects a raw SQL string with Content-Type: application/text
      // (Intuit's API rejects the standard text/plain MIME type here).
      if (path?.endsWith('/query')) {
        const queryString = bodyParams['body'] ?? Object.values(bodyParams)[0];
        requestOptions.body = String(queryString);
        requestOptions.headers['Content-Type'] = 'application/text';
      } else if (path?.endsWith('/upload')) {
        // QuickBooks' upload endpoint requires a real multipart/form-data body: the
        // Attachable metadata (file_metadata_0) paired with the file bytes (file_content_0).
        // Letting `form-data` set Content-Type (with boundary) instead of forcing JSON is
        // what fixes the 415 "Cannot consume content type" error on this endpoint.
        const form = new FormData();
        for (const [key, value] of Object.entries(bodyParams)) {
          if (isFileObject(value)) {
            const fileValue = value as { name?: string; type?: string; base64Data?: string };
            const fileBuffer = Buffer.from(fileValue.base64Data || '', 'base64');
            form.append(key, fileBuffer, {
              filename: fileValue.name || 'file',
              contentType: fileValue.type || 'application/octet-stream',
              knownLength: fileBuffer.length,
            });
          } else if (key.startsWith('file_metadata') && typeof value === 'string') {
            form.append(key, value, { contentType: 'application/json' });
          } else if (value != null) {
            form.append(key, typeof value === 'string' ? value : JSON.stringify(value));
          }
        }
        requestOptions.body = form;
        requestOptions.headers = { ...requestOptions.headers, ...form.getHeaders() };
      } else {
        const parsedBody: Record<string, any> = {};
        for (const [key, value] of Object.entries(bodyParams)) {
          if (typeof value === 'string') {
            const trimmed = value.trim();
            if (
              (trimmed.startsWith('{') && trimmed.endsWith('}')) ||
              (trimmed.startsWith('[') && trimmed.endsWith(']'))
            ) {
              try {
                parsedBody[key] = JSON.parse(trimmed);
                continue;
              } catch {
                // not valid JSON, fall through
              }
            }
          }
          parsedBody[key] = value;
        }
      }
    }

    try {
      const response = await got(url, requestOptions);
      const result = response.body ? JSON.parse(response.body) : 'Query Success';
      return { status: 'ok', data: result };
    } catch (error: any) {
      const statusCode = error?.response?.statusCode;

      console.error(
        '[QuickBooks] API error:',
        statusCode,
        error?.response?.body?.substring?.(0, 500) || error?.message
      );

      if (statusCode === 401 || statusCode === 403) {
        throw new OAuthUnauthorizedClientError('OAuth token expired or invalid', error.message, error);
      }

      let parsed;
      try {
        parsed = error?.response?.body ? JSON.parse(error.response.body) : error;
      } catch {
        parsed = error?.response?.body || error;
      }

      const errorMessage =
        parsed?.Fault?.Error?.[0]?.Detail ||
        parsed?.Fault?.Error?.[0]?.Message ||
        parsed?.message ||
        error?.message ||
        'QuickBooks API request failed';

      throw new QueryError('Query execution failed', errorMessage, {
        statusCode,
        fault: parsed?.Fault,
        code: error?.code,
      });
    }
  }
}
