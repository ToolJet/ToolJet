import { Request, Response, NextFunction } from 'express';
import { JwtService } from '@nestjs/jwt';
import { DataSource } from 'typeorm';

/**
 * A public app's viewer page runs as a sandboxed document (null origin) unless the person opening it is signed in as a
 * member of the app's workspace. App code (RunJS, transformations, `{{ }}`) then has no access to anyone's login: the
 * browser holds the cookie for ToolJet's origin, the page has none, and the server ignores the cookie on calls from a
 * null origin (`login-cookie-origin.helper.ts`). Nobody is asked to sign in: the app runs as it does for any visitor.
 *
 * The decision is made where the page's HTML is served, so it covers every way into the app (page, version and embed
 * URLs). Anything that can't be confirmed (no cookie, a bad token, an expired session, an error) gets the sandbox.
 */

/** No `allow-same-origin`: that is what gives the page a null origin. */
export const VIEWER_SANDBOX_CSP =
  'sandbox allow-scripts allow-forms allow-modals allow-downloads allow-popups allow-popups-to-escape-sandbox ' +
  'allow-top-navigation-by-user-activation';

/** Pages under an app's URL that are ToolJet's own sign-in screens, not the app. They need the cookie. */
const AUTH_PAGES = new Set(['login', 'signup', 'forgot-password', 'reset-password']);

/** The app slug when `path` is an app's viewer page, e.g. `/applications/my-app/page-1`. */
export function viewerAppSlug(path: string, subPath = ''): string | undefined {
  const base = `/${subPath.replace(/^\/+|\/+$/g, '')}`.replace(/^\/$/, '');
  if (!path.startsWith(`${base}/applications/`)) return undefined;
  const [slug, next] = path.slice(`${base}/applications/`.length).split('/');
  if (!slug || AUTH_PAGES.has(next)) return undefined;
  try {
    return decodeURIComponent(slug);
  } catch {
    return undefined;
  }
}

export type ViewerApp = { isPublic: boolean; organizationId: string };

export type ViewerIsolationDeps = {
  findApp: (slug: string) => Promise<ViewerApp | null | undefined>;
  /** Whether the login token belongs to a live session of an active member of the workspace. */
  isMember: (loginToken: string, organizationId: string) => Promise<boolean>;
};

/** Whether the viewer page for `slug` must be sandboxed. Fails closed: an error means sandboxed. */
export async function mustIsolateViewer(
  deps: ViewerIsolationDeps,
  slug: string,
  loginToken: string | undefined
): Promise<boolean> {
  try {
    const app = await deps.findApp(slug);
    // Private apps open only for members, and unknown slugs show an error page: neither runs anyone else's code.
    if (!app?.isPublic) return false;
    if (!loginToken) return true;
    return !(await deps.isMember(loginToken, app.organizationId));
  } catch {
    return true;
  }
}

type LoginTokenPayload = { username?: string; sessionId?: string; organizationIds?: string[] };

/** Checks the token's signature, its session and the membership, the way the JWT strategy does for an API call. */
export function membershipCheck(dataSource: DataSource, secret: string): ViewerIsolationDeps['isMember'] {
  const tokens = new JwtService({ secret });
  return async (loginToken, organizationId) => {
    let payload: LoginTokenPayload;
    try {
      // Sessions expire in the database, not in the token (the JWT strategy also ignores the token's expiry).
      payload = tokens.verify<LoginTokenPayload>(loginToken, { ignoreExpiration: true, algorithms: ['HS256'] });
    } catch {
      return false;
    }
    const { username: userId, sessionId, organizationIds } = payload;
    if (!userId || !sessionId || !organizationIds?.includes(organizationId)) return false;
    const rows: unknown[] = await dataSource.query(
      `SELECT 1
         FROM user_sessions s
         JOIN users u ON u.id = s.user_id AND u.status = 'active'
         JOIN organization_users ou ON ou.user_id = u.id AND ou.organization_id = $3 AND ou.status = 'active'
        WHERE s.id = $1 AND s.user_id = $2 AND s.expiry >= now()
        LIMIT 1`,
      [sessionId, userId, organizationId]
    );
    return rows.length > 0;
  };
}

function isPageLoad(req: Request): boolean {
  if (req.method !== 'GET' && req.method !== 'HEAD') return false;
  const dest = req.headers['sec-fetch-dest'];
  if (dest) return dest === 'document' || dest === 'iframe' || dest === 'frame';
  return String(req.headers.accept ?? '').includes('text/html');
}

/** Adds `sandbox` to the page's CSP. Runs after helmet so its policy is kept. */
function sandboxPage(res: Response): void {
  const csp = String(res.getHeader('Content-Security-Policy') ?? '');
  res.setHeader('Content-Security-Policy', csp ? `${csp}; ${VIEWER_SANDBOX_CSP}` : VIEWER_SANDBOX_CSP);
}

/**
 * Express middleware for the viewer page's HTML. The answer depends on the cookie, so the page is never shared from a
 * cache. With `devEndpoint`, also answers `GET <devEndpoint>?path=...` with `{ isolate }` for the frontend dev server,
 * which serves the HTML itself in development.
 */
export function viewerIsolationMiddleware(
  deps: ViewerIsolationDeps,
  options: { subPath?: string; devEndpoint?: string } = {}
) {
  return (req: Request, res: Response, next: NextFunction) => {
    const loginToken: string | undefined = req.cookies?.tj_auth_token;
    if (options.devEndpoint && req.method === 'GET' && req.path === options.devEndpoint) {
      const slug = viewerAppSlug(String(req.query.path ?? ''), options.subPath);
      if (!slug) return res.json({ isolate: false });
      mustIsolateViewer(deps, slug, loginToken).then((isolate) => res.json({ isolate }));
      return;
    }
    const slug = isPageLoad(req) ? viewerAppSlug(req.path, options.subPath) : undefined;
    if (!slug) return next();
    res.setHeader('Cache-Control', 'private, no-cache');
    res.vary('Cookie');
    mustIsolateViewer(deps, slug, loginToken).then((isolate) => {
      if (isolate) sandboxPage(res);
      next();
    });
  };
}
