import { getTokenForClientCredentialsGrant, QueryError } from '@tooljet-plugins/common';
import { SourceOptions } from './types';

/** What librdkafka's oauthbearer_token_refresh_cb must return. `lifetime` is the expiry, in ms since the epoch. */
export type OAuthBearerToken = {
  tokenValue: string;
  lifetime: number;
  principal: string;
  extensions: Record<string, string>;
};

/** Returns the token endpoint's JSON response. The default validates the URL against SSRF rules first. */
export type TokenFetcher = (sourceOptions: SourceOptions) => Promise<unknown>;

// A cached token is served for the first half of its lifetime, which covers the clients of one run connecting together.
// librdkafka asks again at 80%, so that refresh fetches a new token and a refused one still leaves 20% to retry in.
const REUSE_SHARE = 0.5;
const DEFAULT_TOKEN_TIMEOUT_MS = 10_000;
// Used when the response has no expires_in, which RFC 6749 allows.
const DEFAULT_LIFETIME_S = 3600;
// RFC 7628 extension names; librdkafka reserves "auth".
const EXTENSION_NAME = /^[A-Za-z]+$/;
const EXTENSION_VALUE = /^[\x20-\x7E]+$/;

/** How long a token request may take: KAFKA_OAUTH_TOKEN_TIMEOUT_MS, a positive number of ms, or 10 s. */
export function tokenTimeoutMs(env: Record<string, string | undefined> = process.env): number {
  const value = Number(env.KAFKA_OAUTH_TOKEN_TIMEOUT_MS);
  return Number.isFinite(value) && value > 0 ? value : DEFAULT_TOKEN_TIMEOUT_MS;
}

const tokenError = (message: string, description: string) =>
  new QueryError(message, description, { code: 'AUTHORIZATION_FAILED', retryable: false });

function extensionsOf(sourceOptions: SourceOptions): Record<string, string> {
  const extensions: Record<string, string> = {};
  for (const [name, value] of sourceOptions.oauth_extensions || []) {
    if (!name && !value) continue;
    if (!EXTENSION_NAME.test(name || '') || name === 'auth' || !EXTENSION_VALUE.test(value || '')) {
      throw tokenError('Invalid SASL extension', `"${name}": use letters only for the name (not "auth") and a value`);
    }
    extensions[name] = value;
  }
  return extensions;
}

// The principal is only used by librdkafka itself (brokers read the token), so a JWT's subject or the OAuth client ID
// is enough. The token is not verified here.
function principalOf(accessToken: string, clientId: string | undefined): string {
  try {
    const payload = JSON.parse(Buffer.from(accessToken.split('.')[1] || '', 'base64url').toString('utf8'));
    if (typeof payload?.sub === 'string' && payload.sub) return payload.sub;
  } catch {
    // not a JWT
  }
  return clientId || 'tooljet';
}

/**
 * Returns a function that gives a current token, fetching one with the client credentials grant when none is cached
 * or the cached one is past the first half of its lifetime. Concurrent callers share one request; a failed request is not cached.
 * Every failure is a non-retryable QueryError with code AUTHORIZATION_FAILED.
 */
export function createTokenSource(
  sourceOptions: SourceOptions,
  fetchToken: TokenFetcher = getTokenForClientCredentialsGrant,
  now: () => number = Date.now,
  timeoutMs: number = tokenTimeoutMs()
): () => Promise<OAuthBearerToken> {
  let cached: OAuthBearerToken | undefined;
  let refreshAt = 0;
  let pending: Promise<OAuthBearerToken> | undefined;

  const fetchNew = async (): Promise<OAuthBearerToken> => {
    const extensions = extensionsOf(sourceOptions);
    let response: any;
    let timer: NodeJS.Timeout | undefined;
    // A request that never answers would hold `pending`, and with it every later refresh, forever.
    const timeout = new Promise<never>((_, reject) => {
      timer = setTimeout(
        () => reject(new Error(`The token endpoint did not answer within ${timeoutMs} ms`)),
        timeoutMs
      );
    });
    try {
      response = await Promise.race([fetchToken(sourceOptions), timeout]);
    } catch (error) {
      throw tokenError('Could not get an OAuth token', error?.message || String(error));
    } finally {
      clearTimeout(timer);
    }
    const accessToken = response?.access_token;
    if (typeof accessToken !== 'string' || !accessToken) {
      throw tokenError('Could not get an OAuth token', 'The token response has no access_token');
    }
    const expiresIn = Number(response.expires_in);
    const lifetimeS = Number.isFinite(expiresIn) && expiresIn > 0 ? expiresIn : DEFAULT_LIFETIME_S;
    return {
      tokenValue: accessToken,
      lifetime: now() + lifetimeS * 1000,
      principal: principalOf(accessToken, sourceOptions.client_id),
      extensions,
    };
  };

  return () => {
    if (cached && now() < refreshAt) return Promise.resolve(cached);
    if (!pending) {
      const fetchedAt = now();
      pending = fetchNew()
        .then((token) => {
          refreshAt = fetchedAt + (token.lifetime - fetchedAt) * REUSE_SHARE;
          return (cached = token);
        })
        .finally(() => (pending = undefined));
    }
    return pending;
  };
}
