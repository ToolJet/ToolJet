import {
  App,
  OAuthUnauthorizedClientError,
  QueryError,
  QueryResult,
  QueryService,
  User,
  getCurrentToken,
} from '@tooljet-marketplace/common';
import crypto from 'crypto';
import FormData from 'form-data';
import got, { Method, OptionsOfBufferResponseBody, Response } from 'got';
import {
  FieldTypes,
  FileObject,
  HttpError,
  QueryOptions,
  SourceOptions,
  TokenData,
  TokenResponse,
  ZohoBody,
} from './types';

// Zoho keeps each region's accounts on separate domains. A client ID only works in the region it was created in.
const DOMAINS: Record<string, string> = {
  us: 'zoho.com',
  eu: 'zoho.eu',
  in: 'zoho.in',
  jp: 'zoho.jp',
  au: 'zoho.com.au',
  ca: 'zohocloud.ca',
  sa: 'zoho.sa',
  uk: 'zoho.uk',
  sg: 'zoho.sg',
  ae: 'zoho.ae',
};

const DEFAULT_SCOPES = 'ZohoSign.documents.ALL,ZohoSign.templates.ALL';
const METHODS = ['get', 'post', 'put'];

// retry: 0 keeps got from re-sending a write, such as sending a document twice.
const HTTP_DEFAULTS = { timeout: 60_000, retry: 0 } as const;
const REQUEST_TIMEOUT = Number(process.env.ZOHOSIGN_TIMEOUT_MS) || HTTP_DEFAULTS.timeout;

const INVALID_SCOPE = 9040;

// Key that holds the fields inside the "data" JSON. Signer groups put them in "data" directly.
const DATA_KEYS: Record<string, string> = {
  requests: 'requests',
  templates: 'templates',
  folders: 'folders',
  requesttypes: 'request_types',
};

// These endpoints take ordinary form fields instead of "data".
const FORM_ENDPOINTS = ['delete', 'extend'];
const FORM_FIELDS = ['is_quicksend'];

const LIST_ENDPOINTS = ['/v1/requests', '/v1/templates', '/v1/signgroups'];
const PAGE_FIELDS = ['row_count', 'start_index', 'sort_column', 'sort_order', 'search_columns'];

type Context = { user?: User; app?: App };
type Fields = Record<string, unknown>;

const isFilled = (value: unknown) => value !== undefined && value !== null && value !== '';

const pickFilled = (fields: Fields = {}): Fields =>
  Object.fromEntries(Object.entries(fields).filter(([, value]) => isFilled(value)));

const toText = (value: unknown) => (typeof value === 'object' ? JSON.stringify(value) : String(value));

function isFileObject(value: unknown): value is FileObject {
  return typeof value === 'object' && value !== null && typeof (value as FileObject).base64Data === 'string';
}

// The connect and save endpoints return only an error's message, so the reason has to be part of it.
function withReasonInMessage(error: unknown): unknown {
  if (!(error instanceof QueryError)) return error;
  return new QueryError(`${error.message}: ${error.description}`, error.description, error.data);
}

export default class ZohoSign implements QueryService {
  async run(
    sourceOptions: SourceOptions,
    queryOptions: QueryOptions,
    _dataSourceId?: string,
    _dataSourceUpdatedAt?: string,
    context?: Context
  ): Promise<QueryResult> {
    const method = String(queryOptions.operation ?? '').toLowerCase();
    const path = queryOptions.path;
    if (!path || !METHODS.includes(method)) {
      throw new QueryError('Query could not be completed', 'Select an operation to run.', { operation: method, path });
    }

    const token = this.currentToken(sourceOptions, context?.user?.id, context?.app?.isPublic)?.access_token;
    if (!token) return { status: 'needs_oauth', data: { auth_url: this.authUrl(sourceOptions) } };
    return { status: 'ok', data: await this.request(sourceOptions, queryOptions, method, path, token) };
  }

  authUrl(sourceOptions: SourceOptions): string {
    try {
      const params: Record<string, string> = {
        response_type: 'code',
        client_id: this.requiredOption(sourceOptions, 'client_id', 'Client ID'),
        // Zoho separates scopes with commas.
        scope: (this.option(sourceOptions, 'scopes') || DEFAULT_SCOPES)
          .split(/[\s,]+/)
          .filter(Boolean)
          .join(','),
        redirect_uri: this.redirectUri(sourceOptions),
        // Both are needed to get a refresh token on every login, not only on the first one.
        access_type: 'offline',
        prompt: 'consent',
        state: crypto.randomUUID(),
      };
      const query = Object.entries(params).map(([key, value]) => `${key}=${encodeURIComponent(value)}`);
      return `https://accounts.${this.domain(sourceOptions)}/oauth/v2/auth?${query.join('&')}`;
    } catch (error) {
      throw withReasonInMessage(error);
    }
  }

  async accessDetailsFrom(
    authCode: string,
    sourceOptions: unknown,
    resetSecureData = false
  ): Promise<Array<[string, string]>> {
    if (resetSecureData) {
      return [
        ['access_token', ''],
        ['refresh_token', ''],
      ];
    }
    try {
      const result = await this.requestToken(sourceOptions, {
        grant_type: 'authorization_code',
        code: authCode,
        redirect_uri: this.redirectUri(sourceOptions),
      });
      return [
        ['access_token', result.access_token],
        ['refresh_token', result.refresh_token ?? ''],
      ];
    } catch (error) {
      throw withReasonInMessage(error);
    }
  }

  async refreshToken(sourceOptions: SourceOptions, _dataSourceId?: string, userId?: string, isAppPublic?: boolean) {
    const refreshToken = this.currentToken(sourceOptions, userId, isAppPublic)?.refresh_token;
    if (!refreshToken) {
      throw new OAuthUnauthorizedClientError('Query could not be completed', 'Reconnect to Zoho Sign.', {});
    }
    try {
      const result = await this.requestToken(sourceOptions, {
        grant_type: 'refresh_token',
        refresh_token: refreshToken,
      });
      return { access_token: result.access_token, refresh_token: result.refresh_token || refreshToken };
    } catch (error) {
      // A revoked refresh token needs a new login. Other failures (bad secret, outage) do not.
      if (error instanceof QueryError && error.data.error === 'invalid_code') {
        throw new OAuthUnauthorizedClientError('Could not refresh access token', error.description, error.data);
      }
      throw error;
    }
  }

  private async requestToken(sourceOptions: unknown, form: Record<string, string>): Promise<TokenResponse> {
    const credentials = {
      client_id: this.requiredOption(sourceOptions, 'client_id', 'Client ID'),
      client_secret: this.requiredOption(sourceOptions, 'client_secret', 'Client secret'),
    };
    const failure = 'Could not get a Zoho Sign access token';
    let body: TokenResponse;
    try {
      const response = await got.post<TokenResponse>(`https://accounts.${this.domain(sourceOptions)}/oauth/v2/token`, {
        ...HTTP_DEFAULTS,
        form: { ...credentials, ...form },
        responseType: 'json',
      });
      body = response.body;
    } catch (error) {
      const { statusCode, body: errorBody } = (error as HttpError).response ?? {};
      body = (errorBody ?? {}) as TokenResponse;
      if (!body.error) throw new QueryError(failure, (error as Error).message, { statusCode });
    }
    // Zoho reports most failed logins with status 200 and an error field.
    if (!body?.access_token) {
      const error = body?.error;
      const reason = [error, body?.error_description].filter(Boolean).join(': ');
      const hint =
        error === 'invalid_client'
          ? ' Check the client ID, and that the data center is the one it was created in.'
          : '';
      throw new QueryError(failure, `${reason || 'Zoho did not return an access token.'}${hint}`, { error });
    }
    return body;
  }

  private async request(
    sourceOptions: SourceOptions,
    queryOptions: QueryOptions,
    method: string,
    path: string,
    token: string
  ): Promise<object> {
    const params = queryOptions.params ?? {};
    const url = `https://sign.${this.domain(sourceOptions)}/api${this.fillPath(path, params.path)}`;
    const content = Object.values(queryOptions.selectedOperation?.requestBody?.content ?? {})[0];
    const body = method === 'get' ? {} : this.buildBody(path, pickFilled(params.request), content?.schema?.properties);
    const options: OptionsOfBufferResponseBody = {
      ...HTTP_DEFAULTS,
      timeout: REQUEST_TIMEOUT,
      ...body,
      method: method as Method,
      headers: { Authorization: `Zoho-oauthtoken ${token}`, ...body.headers },
      searchParams: this.searchParams(method, path, pickFilled(params.query)),
      responseType: 'buffer',
    };

    let response: Response<Buffer>;
    try {
      response = await got(url, options);
    } catch (error) {
      throw this.toQueryError(error as HttpError);
    }
    return this.parseResponse(response);
  }

  private fillPath(path: string, values: Fields = {}): string {
    return path.replace(/{([^{}]+)}/g, (_match, name: string) => {
      const value = String(values[name] ?? '').trim();
      // "." and ".." would be collapsed by URL parsing and reach a different endpoint.
      if (!value || value === '.' || value === '..') {
        throw new QueryError('Query could not be completed', `Enter a value for the path parameter "${name}".`, {});
      }
      return encodeURIComponent(value);
    });
  }

  private searchParams(method: string, path: string, query: Fields): URLSearchParams {
    const params = new URLSearchParams();
    const isList = method === 'get' && LIST_ENDPOINTS.includes(path);
    const page: Fields = {};
    for (const [key, value] of Object.entries(query)) {
      if (isList && PAGE_FIELDS.includes(key)) {
        page[key] = key === 'search_columns' ? this.parseJson(key, value) : value;
      } else {
        params.append(key, toText(value));
      }
    }
    if (Object.keys(page).length) params.append('data', JSON.stringify({ page_context: page }));
    return params;
  }

  private buildBody(
    path: string,
    fields: Fields,
    types: FieldTypes = {}
  ): Pick<OptionsOfBufferResponseBody, 'body' | 'form' | 'headers'> {
    const segments = path.split('/');
    const { file, ...rest } = fields;
    const form: Record<string, string> = {};
    const data: Fields = {};
    for (const [key, value] of Object.entries(rest)) {
      if (FORM_FIELDS.includes(key) || FORM_ENDPOINTS.includes(segments[segments.length - 1]))
        form[key] = toText(value);
      else data[key] = this.parseField(key, value, types[key]?.type);
    }
    if (Object.keys(data).length || file) {
      const dataKey = DATA_KEYS[segments[2]];
      form.data = JSON.stringify(dataKey ? { [dataKey]: data } : data);
    }
    if (!file) return Object.keys(form).length ? { form } : {};

    const multipart = new FormData();
    for (const { buffer, type, name } of this.readFiles(file)) {
      multipart.append('file', buffer, { filename: name, contentType: type });
    }
    for (const [key, value] of Object.entries(form)) multipart.append(key, value);
    return { body: multipart.getBuffer(), headers: multipart.getHeaders() };
  }

  // Objects and arrays typed into the form arrive as JSON text.
  private parseField(key: string, value: unknown, type?: string): unknown {
    if (type) return type === 'object' || type === 'array' ? this.parseJson(key, value) : value;
    const looksLikeJson = typeof value === 'string' && /^(\{[\s\S]*\}|\[[\s\S]*\])$/.test(value.trim());
    if (!looksLikeJson) return value;
    try {
      return JSON.parse(value as string);
    } catch {
      return value;
    }
  }

  private parseJson(key: string, value: unknown): unknown {
    if (typeof value !== 'string') return value;
    try {
      return JSON.parse(value);
    } catch (error) {
      throw new QueryError('Query could not be completed', `"${key}" is not valid JSON: ${(error as Error).message}`, {
        field: key,
      });
    }
  }

  // File Picker exposes its files as an array, and Zoho accepts several files in one document.
  private readFiles(value: unknown) {
    const files = Array.isArray(value) ? value : [value];
    return files.map((file: unknown) => {
      const isObject = isFileObject(file);
      const text = isObject ? file.base64Data : file;
      const base64 = typeof text === 'string' ? text.replace(/^data:[^,]*,/, '').replace(/\s+/g, '') : '';
      // Buffer.from skips characters that are not base64, which would send a corrupted file.
      if (!base64 || /[^A-Za-z0-9+/=_-]/.test(base64)) {
        throw new QueryError(
          'Query could not be completed',
          'The file must be a File Picker file object or a base64 string.',
          { field: 'file' }
        );
      }
      return {
        buffer: Buffer.from(base64, 'base64'),
        type: (isObject && file.type) || 'application/pdf',
        // Zoho rejects files without a known extension, so a bare base64 string is named as a PDF.
        name: ((isObject && file.name) || 'document.pdf').replace(/[\r\n"\\]/g, '_'),
      };
    });
  }

  private parseResponse(response: Response<Buffer>): object {
    const { body, headers } = response;
    if (!body?.length) return {};
    const type = (headers['content-type'] ?? '').split(';')[0].trim();

    if (type.includes('json')) {
      const json = JSON.parse(body.toString('utf8')) as ZohoBody;
      if (json.status === 'failure') throw this.failure(json, response.statusCode);
      return json;
    }

    const disposition = headers['content-disposition'] ?? '';
    const name = disposition.match(/filename="?([^";]+)"?/i)?.[1];
    return { name, type, base64Data: body.toString('base64') };
  }

  private failure(body: ZohoBody, statusCode?: number): QueryError | OAuthUnauthorizedClientError {
    const reason = [body.message, body.error_param && `(${body.error_param})`].filter(Boolean).join(' ');
    const hint =
      Number(body.code) === INVALID_SCOPE
        ? '. Add the missing scope to the data source, then connect again. Signer groups need ZohoSign.account scopes (READ, CREATE or UPDATE).'
        : '';
    const description = `${body.code ? `${body.code}: ` : ''}${reason}${hint}`;
    const data = { statusCode, response: body };
    if (statusCode === 401) return new OAuthUnauthorizedClientError('Zoho Sign session expired', description, data);
    return new QueryError('Query could not be completed', description, data);
  }

  private toQueryError(error: HttpError): QueryError | OAuthUnauthorizedClientError {
    const text = String(error.response?.body ?? '');
    let body: ZohoBody = {};
    try {
      body = JSON.parse(text) ?? {};
    } catch {
      // Not JSON, for example an outage page. The HTTP error describes it better.
    }
    return this.failure({ ...body, message: body.message || error.message }, error.response?.statusCode);
  }

  // Options arrive as { key: value }, { key: { value } } or [{ key, value }], depending on the caller.
  private rawOption(sourceOptions: unknown, key: string): unknown {
    if (Array.isArray(sourceOptions)) return sourceOptions.find((item) => item?.key === key)?.value;
    const value = (sourceOptions as SourceOptions | undefined)?.[key];
    if (value && typeof value === 'object' && !Array.isArray(value) && 'value' in value) {
      return (value as { value: unknown }).value;
    }
    return value;
  }

  private option(sourceOptions: unknown, key: string): string {
    const value = this.rawOption(sourceOptions, key);
    return value === undefined || value === null ? '' : String(value).trim();
  }

  private requiredOption(sourceOptions: unknown, key: string, label: string): string {
    const value = this.option(sourceOptions, key);
    if (!value) throw new QueryError('Invalid configuration', `${label} is required.`, { field: key });
    return value;
  }

  private domain(sourceOptions: unknown): string {
    return DOMAINS[this.option(sourceOptions, 'data_center')] ?? DOMAINS.us;
  }

  private redirectUri(sourceOptions: unknown): string {
    const host = this.option(sourceOptions, 'tj_redirect_host') || process.env.TOOLJET_HOST;
    return `${host}${process.env.SUB_PATH || '/'}oauth2/authorize`;
  }

  private currentToken(sourceOptions: SourceOptions, userId?: string, isAppPublic?: boolean): TokenData | undefined {
    const tokenData = this.rawOption(sourceOptions, 'tokenData') as TokenData | TokenData[] | undefined;
    if (this.rawOption(sourceOptions, 'multiple_auth_enabled')) {
      return getCurrentToken(true, tokenData, userId, isAppPublic) ?? undefined;
    }
    const accessToken = this.option(sourceOptions, 'access_token');
    if (accessToken) {
      return { access_token: accessToken, refresh_token: this.option(sourceOptions, 'refresh_token') };
    }
    return Array.isArray(tokenData) ? tokenData[0] : tokenData;
  }
}
