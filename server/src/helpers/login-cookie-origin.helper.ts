import { Request, Response, NextFunction } from 'express';

/**
 * Decides whether a request may use the login cookie, from the headers the browser sets and page code can't change.
 *
 * App code (RunJS, transformations, `{{ }}`) in a sandboxed page has a null origin, and a page on another site has its
 * own origin. When the cookie is `SameSite=None` (private embed, custom domains), the browser sends it with their calls
 * anyway. Such calls are handled as signed out instead of rejected: public apps keep working, everything else gets 401.
 *
 * Only `Sec-Fetch-Site` and `Origin` are trusted. `Referer` holds the document URL even for a sandboxed page on a
 * ToolJet URL, so it is read only for `same-site` requests, which an opaque origin never makes.
 */

/** The cookies that log a browser in. Other cookies (SSO state, preferences) are left alone. */
export const LOGIN_COOKIES = ['tj_auth_token', 'tj_oauth_viewer'] as const;

export type LoginCookieHeaders = {
  method: string;
  secFetchSite?: string;
  secFetchMode?: string;
  secFetchDest?: string;
  origin?: string;
  referer?: string;
};

/** keep: may use the cookie. drop: handled as signed out. Otherwise: keep only if this origin is allowed. */
export type LoginCookieVerdict = { use: 'keep' } | { use: 'drop' } | { use: 'if-allowed'; origin: string };

const keep: LoginCookieVerdict = { use: 'keep' };
const drop: LoginCookieVerdict = { use: 'drop' };

function originOf(url: string | undefined): string | undefined {
  if (!url) return undefined;
  try {
    const { origin } = new URL(url);
    return origin === 'null' ? undefined : origin;
  } catch {
    return undefined;
  }
}

/** A tab opening a ToolJet link (a bookmark, an email, an SSO redirect). A form POST is a navigation too, so GET only. */
function isTabOpeningLink({ method, secFetchMode, secFetchDest }: LoginCookieHeaders): boolean {
  return method === 'GET' && secFetchMode === 'navigate' && secFetchDest === 'document';
}

export function loginCookieVerdict(headers: LoginCookieHeaders): LoginCookieVerdict {
  const { secFetchSite, origin } = headers;
  if (secFetchSite === 'same-origin' || secFetchSite === 'none') return keep;
  if (isTabOpeningLink(headers)) return keep;
  if (origin === 'null') return drop;
  if (origin) return { use: 'if-allowed', origin };
  // A browser request from another origin without an Origin header: <img>, <script>, <link> and the like.
  if (secFetchSite === 'same-site') {
    const refererOrigin = originOf(headers.referer);
    return refererOrigin ? { use: 'if-allowed', origin: refererOrigin } : drop;
  }
  if (secFetchSite) return drop;
  // No fetch metadata and no Origin: a client that isn't a browser (cURL, scripts, server to server).
  return keep;
}

function header(req: Request, name: string): string | undefined {
  const value = req.headers[name];
  return Array.isArray(value) ? value[0] : value;
}

function headersOf(req: Request): LoginCookieHeaders {
  return {
    method: req.method,
    secFetchSite: header(req, 'sec-fetch-site'),
    secFetchMode: header(req, 'sec-fetch-mode'),
    secFetchDest: header(req, 'sec-fetch-dest'),
    origin: header(req, 'origin'),
    referer: header(req, 'referer'),
  };
}

/** The Cookie header without the login cookies, so code that reads or forwards the raw header can't see them. */
export function withoutLoginCookies(cookieHeader: string): string {
  return cookieHeader
    .split(';')
    .filter((pair) => !LOGIN_COOKIES.some((name) => pair.trim().startsWith(`${name}=`)))
    .join(';')
    .trim();
}

function forgetLoginCookies(req: Request): void {
  for (const name of LOGIN_COOKIES) delete req.cookies?.[name];
  const cookieHeader = header(req, 'cookie');
  if (cookieHeader !== undefined) req.headers.cookie = withoutLoginCookies(cookieHeader);
}

function hasLoginCookie(req: Request): boolean {
  return LOGIN_COOKIES.some((name) => req.cookies?.[name] !== undefined);
}

/**
 * Express middleware: removes the login cookies from requests that may not use them. Must run after cookie-parser.
 * `isAllowedOrigin` is the CORS allow list: an origin the browser may call ToolJet from with credentials.
 */
export function loginCookieOriginMiddleware(isAllowedOrigin: (origin: string) => Promise<boolean>) {
  return (req: Request, _res: Response, next: NextFunction) => {
    if (!hasLoginCookie(req)) return next();
    const verdict = loginCookieVerdict(headersOf(req));
    const dropCookies = () => {
      forgetLoginCookies(req);
      next();
    };
    if (verdict.use === 'keep') return next();
    if (verdict.use === 'drop') return dropCookies();
    isAllowedOrigin(verdict.origin)
      .then((allowed) => (allowed ? next() : dropCookies()))
      .catch(() => dropCookies());
  };
}
