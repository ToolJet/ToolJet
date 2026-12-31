const CREDENTIAL_KEYS =
  /^(?:password|current_password|new_password|token|access_token|refresh_token|subject_token|actor_token|id_token|client_secret|code|code_verifier|code_challenge|state|ticket|bootstrap|nonce|clientSecret|csrfToken|secret|secretAccessKey|secret_access_key|sig|api[_-]?key|x-tooljet-llm-config|x-tooljet-attachment-token|authorization|cookie|tj_oauth_viewer|x-tooljet-delegation|x-tooljet-oauth-csrf)$/i;

/** LLM settings requests can contain manually entered provider credentials, including in invalid inputs. */
export function isLlmKeyRequest(url: unknown): boolean {
  return typeof url === 'string' && /\/ai\/(?:test-key|update-key)\/?(?:[?#]|$)/i.test(url);
}

/** Keep credentials out of trace attributes. */
export function sanitizeTraceObject(value: any): any {
  if (Array.isArray(value)) return value.map(sanitizeTraceObject);
  if (!value || typeof value !== 'object') return value;
  // Data source options are { key, value, encrypted } items: the secret sits under the key "value".
  const valueIsSecret = value.encrypted === true || (typeof value.key === 'string' && CREDENTIAL_KEYS.test(value.key));
  return Object.fromEntries(
    Object.entries(value)
      .filter(([, item]) => typeof item !== 'function')
      .map(([key, item]) => [
        key,
        CREDENTIAL_KEYS.test(key) || (key === 'value' && valueIsSecret) ? '[REDACTED]' : sanitizeTraceObject(item),
      ])
  );
}

/** A public file link carries its credential in the path: `/api/storage/public/<token>`. */
const STORAGE_PUBLIC_LINK = /(\/storage\/public\/)[^/?#]+/i;

/** Remove authorization parameters and browser interaction handles from HTTP telemetry. */
export function sanitizeOAuthUrl(value: unknown): unknown {
  if (typeof value !== 'string' || !value) return value;
  try {
    const url = new URL(value, 'http://telemetry.invalid');
    const oauthPath = /\/(?:mcp-oauth|mcp\/consent)(?:\/|$)/.test(url.pathname);
    const oauthReturn = /(?:mcp(?:%2f|\/)consent)/i.test(url.search);
    const secretQuery = [...url.searchParams.keys()].some((key) => CREDENTIAL_KEYS.test(key));
    const storageLink = STORAGE_PUBLIC_LINK.test(url.pathname);
    if (!oauthPath && !oauthReturn && !secretQuery && !storageLink) return value;
    const path = url.pathname
      .replace(/(\/mcp-oauth\/interactions\/)[^/]+/, '$1[REDACTED]')
      .replace(STORAGE_PUBLIC_LINK, '$1[REDACTED]');
    return value.startsWith('/') ? path : `${url.origin}${path}`;
  } catch {
    return '[REDACTED URL]';
  }
}

const STORAGE_TABLES = /\bstorage_(?:public_files|connections|settings)\b/i;

/**
 * Storage requests are not traced, but a database span can still start outside a request span. Queries on the storage
 * tables bind link tokens and keys, so their parameter values stay out of it.
 */
export const queryBindsCredentials = (text: unknown): boolean => typeof text === 'string' && STORAGE_TABLES.test(text);

export function sanitizeOAuthRequest(request: any): any {
  const url = sanitizeOAuthUrl(request.url);
  const oauth = typeof request.url === 'string' && request.url.includes('/mcp-oauth/');
  const secretParams = oauth || (typeof request.url === 'string' && STORAGE_PUBLIC_LINK.test(request.url));
  return {
    ...request,
    url,
    ...(request.query ? { query: oauth ? '[REDACTED]' : sanitizeTraceObject(request.query) } : {}),
    ...(request.params && secretParams ? { params: '[REDACTED]' } : {}),
    ...(request.body ? { body: isLlmKeyRequest(request.url) ? '[REDACTED]' : sanitizeTraceObject(request.body) } : {}),
    ...(request.headers
      ? { headers: { ...sanitizeTraceObject(request.headers), referer: sanitizeOAuthUrl(request.headers.referer) } }
      : {}),
  };
}

function sanitizeQueryString(query: unknown): unknown {
  if (typeof query === 'string') {
    const params = new URLSearchParams(query);
    for (const key of [...params.keys()]) if (CREDENTIAL_KEYS.test(key)) params.set(key, '[REDACTED]');
    return params.toString();
  }
  if (Array.isArray(query)) {
    return query.map((pair) =>
      Array.isArray(pair) && CREDENTIAL_KEYS.test(String(pair[0])) ? [pair[0], '[REDACTED]'] : pair
    );
  }
  return sanitizeTraceObject(query);
}

/** Sentry `beforeSend`: an error event carries the request URL, query, referer and up to 10 KB of the raw body. */
type SentryRequest = { url?: string; query_string?: unknown; data?: unknown; headers?: { [key: string]: string } };

// A storage request body can hold the bucket's secret access key. A query run's body can hold a file an app uploads
// to Storage, and the URL doesn't say which data source the query uses, so every query run loses its body.
const STORAGE_REQUEST = /\/api\/(storage\/|data-queries\/.*\/run(?:[/?#]|$))/i;

export function sanitizeSentryEvent<T extends object>(event: T): T {
  const request = (event as { request?: SentryRequest })?.request;
  if (!request) return event;
  const withoutBody = { ...request };
  delete withoutBody.data;
  return {
    ...event,
    request: {
      ...(typeof request.url === 'string' && STORAGE_REQUEST.test(request.url) ? withoutBody : request),
      url: sanitizeOAuthUrl(request.url) as string,
      ...('query_string' in request ? { query_string: sanitizeQueryString(request.query_string) } : {}),
      ...(request.headers?.referer
        ? { headers: { ...request.headers, referer: sanitizeOAuthUrl(request.headers.referer) as string } }
        : {}),
    },
  };
}
