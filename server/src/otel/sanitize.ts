export const REDACTED = '[REDACTED]';

const CREDENTIAL_KEYS =
  /^(?:password|current_password|new_password|token|organizationToken|access_token|refresh_token|subject_token|actor_token|id_token|client_secret|code|code_verifier|code_challenge|state|ticket|bootstrap|nonce|clientSecret|csrfToken|secret|api[_-]?key|x-tooljet-llm-config|x-tooljet-attachment-token|authorization|cookie|tj_oauth_viewer|x-tooljet-delegation|x-tooljet-oauth-csrf)$/i;

// Looser than CREDENTIAL_KEYS: also catches names like smtpPassword or githubAppPrivateKey.
const CREDENTIAL_KEY_PART =
  /pass|secret|token|credential|authorization|cookie|otp|cert|(?:api|private|access|ssh)[_-]?key/i;

export const isCredentialKey = (key: string): boolean => CREDENTIAL_KEYS.test(key) || CREDENTIAL_KEY_PART.test(key);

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

// Path segments to hide. The last group covers /invitations/:token/workspaces/:organizationToken.
const TOKEN_PATH =
  /(\/(?:reset-password|invitations|organization-invitations|workflow-approvals)\/)[^/]+(?:(\/workspaces\/)[^/]+)?/;

/** URL safe to put on a span: no query string, no token in the path. */
export function sanitizeSpanUrl(url: string): string {
  return url
    .replace(/[?#].*$/s, '')
    .replace(TOKEN_PATH, (_match, prefix, workspaces) =>
      workspaces ? `${prefix}${REDACTED}${workspaces}${REDACTED}` : `${prefix}${REDACTED}`
    );
}

/** Remove authorization parameters and browser interaction handles from HTTP telemetry. */
export function sanitizeOAuthUrl(value: unknown): unknown {
  if (typeof value !== 'string' || !value) return value;
  try {
    const url = new URL(value, 'http://telemetry.invalid');
    const oauthPath = /\/(?:mcp-oauth|mcp\/consent)(?:\/|$)/.test(url.pathname);
    const oauthReturn = /(?:mcp(?:%2f|\/)consent)/i.test(url.search);
    const secretQuery = [...url.searchParams.keys()].some((key) => CREDENTIAL_KEYS.test(key));
    if (!oauthPath && !oauthReturn && !secretQuery) return value;
    const path = url.pathname.replace(/(\/mcp-oauth\/interactions\/)[^/]+/, '$1[REDACTED]');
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
