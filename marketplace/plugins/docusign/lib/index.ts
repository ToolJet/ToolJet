import {
  App,
  ConnectionTestResult,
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
  Account,
  Environment,
  FileObject,
  HttpError,
  OperationSpec,
  QueryOptions,
  RequestBody,
  SourceOptions,
  TokenData,
  TokenResponse,
} from './types';

const AUTH_HOSTS: Record<Environment, string> = {
  demo: 'account-d.docusign.com',
  production: 'account.docusign.com',
};

const JWT_SCOPES = 'signature impersonation';
const JWT_GRANT = 'urn:ietf:params:oauth:grant-type:jwt-bearer';
const METHODS = ['get', 'post', 'put', 'patch', 'delete'];
const MAX_CACHE_ENTRIES = 500;
const ACCOUNTS_TTL_MS = 60 * 60 * 1000;

// retry: 0 keeps got from re-sending a write, such as sending an envelope twice.
const HTTP_DEFAULTS = { timeout: 60_000, retry: 0 } as const;

type Context = { user?: User; app?: App };
type CacheEntry<T> = { value: T; expiresAt: number };

// Keys are hashes, so no credential is held as a map key.
const jwtTokens = new Map<string, CacheEntry<string>>();
const accountsByToken = new Map<string, CacheEntry<Account[]>>();

const hash = (...parts: string[]) => crypto.createHash('sha256').update(parts.join('\n')).digest('hex');

function readCache<T>(cache: Map<string, CacheEntry<T>>, key: string): T | undefined {
  const entry = cache.get(key);
  if (entry && entry.expiresAt > Date.now()) return entry.value;
  cache.delete(key);
  return undefined;
}

function writeCache<T>(cache: Map<string, CacheEntry<T>>, key: string, value: T, ttlMs: number) {
  if (cache.size >= MAX_CACHE_ENTRIES) cache.delete(cache.keys().next().value);
  cache.set(key, { value, expiresAt: Date.now() + ttlMs });
}

function isFileObject(value: unknown): value is FileObject {
  return typeof value === 'object' && value !== null && typeof (value as FileObject).base64Data === 'string';
}

// The connect and save endpoints return only an error's message, so the reason has to be part of it.
function withReasonInMessage(error: unknown): unknown {
  if (!(error instanceof QueryError)) return error;
  return new QueryError(`${error.message}: ${error.description}`, error.description, error.data);
}

export default class DocuSign implements QueryService {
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

    if (this.isJwt(sourceOptions)) {
      const token = await this.getJwtToken(sourceOptions);
      try {
        return await this.request(sourceOptions, queryOptions, method, path, token);
      } catch (error) {
        if (!(error instanceof OAuthUnauthorizedClientError)) throw error;
      }
      // The cached token was revoked early: get a new one and try once more.
      jwtTokens.delete(this.jwtCacheKey(sourceOptions));
      const freshToken = await this.getJwtToken(sourceOptions);
      try {
        return await this.request(sourceOptions, queryOptions, method, path, freshToken);
      } catch (error) {
        if (!(error instanceof OAuthUnauthorizedClientError)) throw error;
        throw new QueryError('Query could not be completed', error.description, error.data);
      }
    }

    const token = this.currentToken(sourceOptions, context?.user?.id, context?.app?.isPublic)?.access_token;
    if (!token) return { status: 'needs_oauth', data: { auth_url: this.authUrl(sourceOptions) } };
    return this.request(sourceOptions, queryOptions, method, path, token);
  }

  async testConnection(sourceOptions: SourceOptions): Promise<ConnectionTestResult> {
    const isJwt = this.isJwt(sourceOptions);
    const token = isJwt ? await this.getJwtToken(sourceOptions) : this.currentToken(sourceOptions)?.access_token;
    if (!token) {
      throw new QueryError('Connection could not be established', 'Connect to DocuSign before testing.', {});
    }
    try {
      const account = await this.resolveAccount(sourceOptions, token);
      return { status: 'ok', message: `Connected to ${account.account_name || account.account_id}` };
    } catch (error) {
      if (error instanceof OAuthUnauthorizedClientError) {
        throw new QueryError('Connection could not be established', error.description, error.data);
      }
      throw error;
    }
  }

  authUrl(sourceOptions: SourceOptions): string {
    const scopes = this.option(sourceOptions, 'scopes') || 'signature extended';
    try {
      return this.consentUrl(sourceOptions, scopes, crypto.randomUUID());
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
    let result: TokenResponse;
    try {
      result = await this.requestUserToken(sourceOptions, { grant_type: 'authorization_code', code: authCode });
    } catch (error) {
      throw withReasonInMessage(error);
    }
    return [
      ['access_token', result.access_token],
      ['refresh_token', result.refresh_token ?? ''],
    ];
  }

  async refreshToken(sourceOptions: SourceOptions, _dataSourceId?: string, userId?: string, isAppPublic?: boolean) {
    const refreshToken = this.currentToken(sourceOptions, userId, isAppPublic)?.refresh_token;
    if (!refreshToken) {
      throw new OAuthUnauthorizedClientError('Query could not be completed', 'Reconnect to DocuSign.', {});
    }
    try {
      const result = await this.requestUserToken(sourceOptions, {
        grant_type: 'refresh_token',
        refresh_token: refreshToken,
      });
      return { access_token: result.access_token, refresh_token: result.refresh_token || refreshToken };
    } catch (error) {
      // An expired or revoked refresh token needs a new login. Other failures (bad secret, outage) do not.
      if (error instanceof QueryError && error.data.error === 'invalid_grant') {
        throw new OAuthUnauthorizedClientError('Could not refresh access token', error.description, error.data);
      }
      throw error;
    }
  }

  private async requestUserToken(sourceOptions: unknown, form: Record<string, string>): Promise<TokenResponse> {
    const clientId = this.requiredOption(sourceOptions, 'client_id', 'Client ID');
    const clientSecret = this.requiredOption(sourceOptions, 'client_secret', 'Client secret');
    return this.requestToken(sourceOptions, form, {
      Authorization: `Basic ${Buffer.from(`${clientId}:${clientSecret}`).toString('base64')}`,
    });
  }

  private async requestToken(
    sourceOptions: unknown,
    form: Record<string, string>,
    headers: Record<string, string> = {}
  ): Promise<TokenResponse> {
    let body: TokenResponse;
    try {
      const response = await got.post<TokenResponse>(`https://${this.authHost(sourceOptions)}/oauth/token`, {
        ...HTTP_DEFAULTS,
        form,
        headers,
        responseType: 'json',
      });
      body = response.body;
    } catch (error) {
      const { statusCode, body: errorBody } = this.parseError(error as HttpError);
      const reason = errorBody.error_description || errorBody.error || (error as Error).message;
      throw new QueryError('Could not get a DocuSign access token', reason, { statusCode, error: errorBody.error });
    }
    if (!body?.access_token) {
      throw new QueryError('Could not get a DocuSign access token', 'DocuSign did not return an access token.', {});
    }
    return body;
  }

  private consentUrl(sourceOptions: unknown, scopes: string, state?: string): string {
    const host = this.option(sourceOptions, 'tj_redirect_host') || process.env.TOOLJET_HOST;
    const params: Record<string, string> = {
      response_type: 'code',
      scope: scopes.trim(),
      client_id: this.requiredOption(sourceOptions, 'client_id', 'Client ID'),
      redirect_uri: `${host}${process.env.SUB_PATH || '/'}oauth2/authorize`,
      ...(state && { state }),
    };
    const query = Object.entries(params).map(([key, value]) => `${key}=${encodeURIComponent(value)}`);
    return `https://${this.authHost(sourceOptions)}/oauth/auth?${query.join('&')}`;
  }

  private jwtCacheKey(sourceOptions: SourceOptions): string {
    const keys = ['environment', 'client_id', 'user_id', 'private_key'];
    return hash(...keys.map((key) => this.option(sourceOptions, key)));
  }

  private async getJwtToken(sourceOptions: SourceOptions): Promise<string> {
    const cacheKey = this.jwtCacheKey(sourceOptions);
    const cached = readCache(jwtTokens, cacheKey);
    if (cached) return cached;

    const assertion = this.signJwt(sourceOptions);
    let token: TokenResponse;
    try {
      token = await this.requestToken(sourceOptions, { grant_type: JWT_GRANT, assertion });
    } catch (error) {
      if (error instanceof QueryError && error.data.error === 'consent_required') {
        const url = this.consentUrl(sourceOptions, JWT_SCOPES);
        throw new QueryError(
          'DocuSign consent required',
          `The DocuSign user must grant consent once. Sign in as that user and open: ${url}`,
          { ...error.data, consent_url: url }
        );
      }
      throw error;
    }
    // Renew five minutes before DocuSign expires the token.
    writeCache(jwtTokens, cacheKey, token.access_token, ((token.expires_in ?? 3600) - 300) * 1000);
    return token.access_token;
  }

  private signJwt(sourceOptions: SourceOptions): string {
    const now = Math.floor(Date.now() / 1000);
    const encode = (value: object) => Buffer.from(JSON.stringify(value)).toString('base64url');
    const claims = {
      iss: this.requiredOption(sourceOptions, 'client_id', 'Integration key'),
      sub: this.requiredOption(sourceOptions, 'user_id', 'User ID'),
      aud: this.authHost(sourceOptions),
      iat: now,
      exp: now + 3600,
      scope: JWT_SCOPES,
    };
    const unsigned = `${encode({ alg: 'RS256', typ: 'JWT' })}.${encode(claims)}`;
    const key = this.normalizePem(this.requiredOption(sourceOptions, 'private_key', 'RSA private key'));
    try {
      return `${unsigned}.${crypto.sign('RSA-SHA256', Buffer.from(unsigned), key).toString('base64url')}`;
    } catch {
      throw new QueryError(
        'Invalid configuration',
        'The RSA private key could not be read. Paste the whole key, including the BEGIN and END lines.',
        {}
      );
    }
  }

  // Keys pasted on one line, or stored with literal "\n", lose the line breaks that PEM needs.
  private normalizePem(key: string): string {
    const match = key.replace(/\\n/g, '\n').match(/-----BEGIN ([A-Z ]+)-----([\s\S]+?)-----END \1-----/);
    if (!match) return key;
    const lines = match[2].replace(/\s+/g, '').match(/.{1,64}/g) ?? [];
    return `-----BEGIN ${match[1]}-----\n${lines.join('\n')}\n-----END ${match[1]}-----\n`;
  }

  // Each account lives on its own DocuSign host (na3, eu, demo...), which only userinfo reports.
  private async resolveAccount(sourceOptions: SourceOptions, token: string): Promise<Account> {
    const cacheKey = hash(this.authHost(sourceOptions), token);
    let accounts = readCache(accountsByToken, cacheKey);
    if (!accounts) {
      try {
        const response = await got<{ accounts?: Account[] }>(`https://${this.authHost(sourceOptions)}/oauth/userinfo`, {
          ...HTTP_DEFAULTS,
          headers: { Authorization: `Bearer ${token}` },
          responseType: 'json',
        });
        accounts = response.body.accounts ?? [];
      } catch (error) {
        throw this.toQueryError(error as HttpError);
      }
      writeCache(accountsByToken, cacheKey, accounts, ACCOUNTS_TTL_MS);
    }

    const accountId = this.option(sourceOptions, 'account_id').trim().toLowerCase();
    const account = accountId
      ? accounts.find((item) => item.account_id.toLowerCase() === accountId)
      : accounts.find((item) => item.is_default) ?? accounts[0];
    if (!account) {
      const available = accounts.map((item) => `${item.account_name} (${item.account_id})`).join(', ') || 'none';
      throw new QueryError(
        'Invalid configuration',
        `This DocuSign user has no account with that API Account ID. Available accounts: ${available}`,
        {}
      );
    }
    return account;
  }

  private async request(
    sourceOptions: SourceOptions,
    queryOptions: QueryOptions,
    method: string,
    path: string,
    token: string
  ): Promise<QueryResult> {
    const { path: pathParams = {}, query = {}, request = {} } = queryOptions.params ?? {};
    const spec = queryOptions.selectedOperation;
    const account = await this.resolveAccount(sourceOptions, token);

    // The account always comes from the connection, never from the query.
    const url = `${account.base_uri}/restapi${this.fillPath(path, { ...pathParams, accountId: account.account_id })}`;
    const body = method === 'get' ? {} : this.buildBody(request, spec);
    const options: OptionsOfBufferResponseBody = {
      ...HTTP_DEFAULTS,
      ...body,
      method: method as Method,
      headers: { Authorization: `Bearer ${token}`, Accept: this.acceptHeader(spec), ...body.headers },
      searchParams: this.searchParams(query),
      responseType: 'buffer',
    };

    try {
      return { status: 'ok', data: this.parseResponse(await got(url, options)) };
    } catch (error) {
      throw this.toQueryError(error as HttpError);
    }
  }

  private fillPath(path: string, values: Record<string, unknown>): string {
    return path.replace(/{([^{}]+)}/g, (_match, name: string) => {
      const value = String(values[name] ?? '').trim();
      // "." and ".." would be collapsed by URL parsing and reach a different endpoint.
      if (!value || value === '.' || value === '..') {
        throw new QueryError('Query could not be completed', `Enter a value for the path parameter "${name}".`, {});
      }
      return encodeURIComponent(value);
    });
  }

  private searchParams(query: Record<string, unknown>): URLSearchParams {
    const params = new URLSearchParams();
    for (const [key, value] of Object.entries(query)) {
      if (value === undefined || value === null || value === '') continue;
      params.append(key, Array.isArray(value) ? value.join(',') : String(value));
    }
    return params;
  }

  // File endpoints list their own content type in the spec; everything else answers in JSON.
  private acceptHeader(spec?: OperationSpec): string {
    const type = Object.keys(spec?.responses?.['200']?.content ?? {})[0] ?? 'application/json';
    // The fallback is needed for documentId "archive", which returns a ZIP from an endpoint declared as PDF.
    return `${type}, */*;q=0.8`;
  }

  private buildBody(request: RequestBody, spec?: OperationSpec): Pick<OptionsOfBufferResponseBody, 'body' | 'headers'> {
    const entries = Object.entries(request).filter(([, value]) => value !== undefined && value !== '');
    if (entries.length === 0) return {};
    const [contentType, media] = Object.entries(spec?.requestBody?.content ?? {})[0] ?? [];

    // The form uses a single "body" field when the endpoint takes a raw file.
    if (entries.length === 1 && entries[0][0] === 'body') {
      const file = this.readFile(entries[0][1], contentType);
      return {
        body: file.buffer,
        headers: { 'Content-Type': file.type, 'Content-Disposition': `file; filename="${file.name}"` },
      };
    }

    if ('file.xml' in request) {
      const file = this.readFile(request['file.xml'], 'text/xml');
      const form = new FormData();
      form.append('file.xml', file.buffer, { filename: file.name, contentType: file.type });
      return { body: form.getBuffer(), headers: form.getHeaders() };
    }

    const properties = media?.schema?.properties;
    const json = Object.fromEntries(
      entries.map(([key, value]) => [key, this.parseField(key, value, properties?.[key]?.type)])
    );
    return { body: JSON.stringify(json), headers: { 'Content-Type': 'application/json' } };
  }

  // Objects and arrays typed into the form arrive as JSON text.
  private parseField(key: string, value: unknown, type?: string): unknown {
    if (typeof value !== 'string') return value;
    const text = value.trim();
    const isStructured = type ? type === 'object' || type === 'array' : /^(\{[\s\S]*\}|\[[\s\S]*\])$/.test(text);
    if (!isStructured) return value;
    try {
      return JSON.parse(text);
    } catch (error) {
      if (!type) return value;
      throw new QueryError('Query could not be completed', `"${key}" is not valid JSON: ${(error as Error).message}`, {
        field: key,
      });
    }
  }

  private readFile(value: unknown, defaultType = 'application/octet-stream') {
    // File Picker exposes its files as an array.
    const file = Array.isArray(value) ? value[0] : value;
    const isObject = isFileObject(file);
    const text = isObject ? file.base64Data : file;
    const base64 = typeof text === 'string' ? text.replace(/^data:[^,]*,/, '').replace(/\s+/g, '') : '';
    // Buffer.from skips characters that are not base64, which would send a corrupted file.
    if (!base64 || /[^A-Za-z0-9+/=_-]/.test(base64)) {
      throw new QueryError(
        'Query could not be completed',
        'The file must be a File Picker file object or a base64 string.',
        {}
      );
    }
    return {
      buffer: Buffer.from(base64, 'base64'),
      type: (isObject && file.type) || defaultType,
      // Header values must be plain ASCII without quotes or line breaks.
      name: ((isObject && file.name) || 'file').replace(/[^\x20-\x7e]|["\\]/g, '_'),
    };
  }

  private parseResponse(response: Response<Buffer>): object {
    const { body, headers } = response;
    if (!body?.length) return {};
    const type = (headers['content-type'] ?? '').split(';')[0].trim();

    if (type.includes('json')) return JSON.parse(body.toString('utf8'));
    if (type.startsWith('text/') || type.endsWith('xml')) return { content: body.toString('utf8') };

    const name = headers['content-disposition']?.match(/filename="?([^";]+)"?/i)?.[1];
    const isBase64 = String(headers['content-transfer-encoding'] ?? '').toLowerCase() === 'base64';
    return { name, type, base64Data: isBase64 ? body.toString('utf8') : body.toString('base64') };
  }

  private parseError(error: HttpError): { statusCode?: number; body: Record<string, string> } {
    const raw = error.response?.body;
    const statusCode = error.response?.statusCode;
    if (raw && typeof raw === 'object' && !Buffer.isBuffer(raw)) {
      return { statusCode, body: raw as Record<string, string> };
    }
    try {
      return { statusCode, body: JSON.parse(String(raw ?? '{}')) ?? {} };
    } catch {
      return { statusCode, body: { message: String(raw).slice(0, 1000) } };
    }
  }

  private toQueryError(error: HttpError): QueryError | OAuthUnauthorizedClientError {
    const { statusCode, body } = this.parseError(error);
    const message = body.message || body.error_description || error.message;
    const description = body.errorCode ? `${body.errorCode}: ${message}` : message;
    const data = { statusCode, code: error.code, response: body };
    if (statusCode === 401) return new OAuthUnauthorizedClientError('DocuSign session expired', description, data);
    return new QueryError('Query could not be completed', description, data);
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
    return value === undefined || value === null ? '' : String(value);
  }

  private requiredOption(sourceOptions: unknown, key: string, label: string): string {
    const value = this.option(sourceOptions, key).trim();
    if (!value) throw new QueryError('Invalid configuration', `${label} is required.`, { field: key });
    return value;
  }

  private isJwt(sourceOptions: SourceOptions): boolean {
    return this.option(sourceOptions, 'auth_type') === 'jwt';
  }

  private authHost(sourceOptions: unknown): string {
    return this.option(sourceOptions, 'environment') === 'production' ? AUTH_HOSTS.production : AUTH_HOSTS.demo;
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
