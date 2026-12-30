export const REDACTED = '[REDACTED]';

// Compared without case, _ or -, so client_secret, clientSecret and x-client-secret are one entry.
const CREDENTIAL_KEYS =
  /^(?:code|codechallenge|state|ticket|bootstrap|nonce|xtooljetllmconfig|tjoauthviewer|jwt|cert)$/;
const CREDENTIAL_KEY_PART =
  /password|passphrase|pass$|pwd|secret|token|credential|authorization|cookie|otp$|delegation|codeverifier|signature|certificate|connectionstring|sessionid|csrf|(?:api|private|access|ssh)key/;

export function isCredentialKey(key: string): boolean {
  const name = key.toLowerCase().replace(/[_-]/g, '');
  return CREDENTIAL_KEYS.test(name) || CREDENTIAL_KEY_PART.test(name);
}

/** LLM settings requests can contain manually entered provider credentials, including in invalid inputs. */
export function isLlmKeyRequest(url: unknown): boolean {
  return typeof url === 'string' && /\/ai\/(?:test-key|update-key)\/?(?:[?#]|$)/i.test(url);
}

/** Keep credentials out of trace attributes. */
export function sanitizeTraceObject(value: any): any {
  if (Array.isArray(value)) {
    // REST query headers and params are [name, value] pairs.
    const [name] = value;
    if (value.length === 2 && typeof name === 'string' && isCredentialKey(name)) return [name, REDACTED];
    return value.map(sanitizeTraceObject);
  }
  if (!value || typeof value !== 'object') return value;
  // Data source options are { key, value, encrypted } items: the secret sits under the key "value".
  const valueIsSecret = value.encrypted === true || (typeof value.key === 'string' && isCredentialKey(value.key));
  return Object.fromEntries(
    Object.entries(value)
      .filter(([, item]) => typeof item !== 'function')
      .map(([key, item]) => [
        key,
        isCredentialKey(key) || (key === 'value' && valueIsSecret) ? '[REDACTED]' : sanitizeTraceObject(item),
      ])
  );
}

// Path segments to hide. The last group covers /invitations/:token/workspaces/:organizationToken.
const TOKEN_PATH =
  /(\/(?:reset-password|invitations|organization-invitations|workflow-approvals)\/)[^/?#]+(?:(\/workspaces\/)[^/?#]+)?/i;

const hideTokenInPath = (url: string): string =>
  url.replace(TOKEN_PATH, (_match, prefix, workspaces) =>
    workspaces ? `${prefix}${REDACTED}${workspaces}${REDACTED}` : `${prefix}${REDACTED}`
  );

/** URL without its query string or our own link tokens. Other services' path tokens stay. */
export const sanitizeSpanUrl = (url: string): string => hideTokenInPath(url.replace(/[?#].*$/s, ''));

/** Remove authorization parameters, link tokens and browser interaction handles from HTTP telemetry. */
export function sanitizeOAuthUrl(value: unknown): unknown {
  if (typeof value !== 'string' || !value) return value;
  try {
    const url = new URL(value, 'http://telemetry.invalid');
    const oauthPath = /\/(?:mcp-oauth|mcp\/consent)(?:\/|$)/.test(url.pathname);
    const oauthReturn = /(?:mcp(?:%2f|\/)consent)/i.test(url.search);
    const secretQuery = [...url.searchParams.keys()].some(isCredentialKey);
    if (!oauthPath && !oauthReturn && !secretQuery) return hideTokenInPath(value);
    const path = hideTokenInPath(url.pathname).replace(/(\/mcp-oauth\/interactions\/)[^/]+/, '$1[REDACTED]');
    return value.startsWith('/') ? path : `${url.origin}${path}`;
  } catch {
    return '[REDACTED URL]';
  }
}

export function sanitizeOAuthRequest(request: any): any {
  const url = sanitizeOAuthUrl(request.url);
  const oauth = typeof request.url === 'string' && request.url.includes('/mcp-oauth/');
  return {
    ...request,
    url,
    ...(request.query ? { query: oauth ? '[REDACTED]' : sanitizeTraceObject(request.query) } : {}),
    ...(request.params && oauth ? { params: '[REDACTED]' } : {}),
    ...(request.body ? { body: isLlmKeyRequest(request.url) ? '[REDACTED]' : sanitizeTraceObject(request.body) } : {}),
    ...(request.headers
      ? { headers: { ...sanitizeTraceObject(request.headers), referer: sanitizeOAuthUrl(request.headers.referer) } }
      : {}),
  };
}
