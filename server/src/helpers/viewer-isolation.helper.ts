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

/** The parts of a path, decoded the way the frontend router decodes them: all of them, or none if one can't be. */
function routerSegments(path: string): string[] {
  const parts = path.split('/').filter(Boolean);
  try {
    return parts.map((part) => decodeURIComponent(part));
  } catch {
    return parts;
  }
}

/** The parts of `path` after the sub path, read as the frontend router reads them. Undefined outside the sub path. */
function routerPath(path: string, subPath = ''): string[] | undefined {
  const base = subPath.split('/').filter(Boolean);
  const parts = routerSegments(path);
  if (base.some((part, index) => parts[index]?.toLowerCase() !== part.toLowerCase())) return undefined;
  return parts.slice(base.length);
}

/**
 * The app slug when `path` is an app's viewer page, e.g. `/applications/my-app/page-1`. Reads the path as the frontend
 * router does, which ignores letter case and decodes the link: `/Applications/my-app` and `/%61pplications/my-app` open
 * the app too, so they must get the same decision.
 */
export function viewerAppSlug(path: string, subPath = ''): string | undefined {
  const [root, slug, next] = routerPath(path, subPath) ?? [];
  if (root?.toLowerCase() !== 'applications' || !slug || AUTH_PAGES.has(next?.toLowerCase() ?? '')) return undefined;
  return slug;
}

/** Pages where app code runs: the editor, released and embedded apps, workflows, modules. */
const APP_CODE_PAGES = new Set(['apps', 'applications', 'embed-apps', 'workflows', 'modules']);

/**
 * Whether `path` is a page where app code runs, read as the frontend router reads it. Mirrors the frontend's
 * `isAppCodePage` (frontend/src/_helpers/pageKinds.ts): a tab that showed such a page never holds the settings
 * pages' confirmed window, and these pages keep helmet's opener policy.
 */
export function isAppCodePage(path: string, subPath = ''): boolean {
  const [first, second] = (routerPath(path, subPath) ?? []).map((part) => part.toLowerCase());
  return APP_CODE_PAGES.has(first) || APP_CODE_PAGES.has(second);
}

/**
 * The opener policy of ToolJet's own pages, except where app code runs. Not helmet's `same-origin`: two pages that
 * both send it stay connected, so app code (which runs on ToolJet's address) could keep hold of a settings page it
 * opened. `noopener-allow-popups` cuts even a same-origin opener off, and the page can still open popups. A browser
 * that doesn't know it treats it as no policy; the app page's own `same-origin` still cuts the two apart.
 */
export const TOOLJET_PAGE_OPENER_POLICY = 'noopener-allow-popups';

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

/** Adds `sandbox` to the page's CSP. Runs after helmet so its policy is kept. */
function sandboxPage(res: Response): void {
  const csp = String(res.getHeader('Content-Security-Policy') ?? '');
  res.setHeader('Content-Security-Policy', csp ? `${csp}; ${VIEWER_SANDBOX_CSP}` : VIEWER_SANDBOX_CSP);
}

/**
 * Express middleware for the viewer page's HTML. Every read of an app's link gets the decision, whatever the browser
 * loads it as: a tab, a frame, or another site's `<object>` or `<embed>`. The link serves nothing but the page.
 * The answer depends on the cookie, so the page is never shared from a cache. With `devEndpoint`, also answers
 * `GET <devEndpoint>?path=...` with `{ isolate, openerPolicy }` for the frontend dev server, which serves the HTML
 * itself in development (`openerPolicy`: what `toolJetPageOpenerPolicy` sends for the page, or null).
 */
export function viewerIsolationMiddleware(
  deps: ViewerIsolationDeps,
  options: { subPath?: string; devEndpoint?: string } = {}
) {
  return (req: Request, res: Response, next: NextFunction) => {
    const loginToken: string | undefined = req.cookies?.tj_auth_token;
    if (options.devEndpoint && req.method === 'GET' && req.path === options.devEndpoint) {
      const path = String(req.query.path ?? '');
      const openerPolicy = isAppCodePage(path, options.subPath) ? null : TOOLJET_PAGE_OPENER_POLICY;
      const slug = viewerAppSlug(path, options.subPath);
      if (!slug) return res.json({ isolate: false, openerPolicy });
      mustIsolateViewer(deps, slug, loginToken).then((isolate) => res.json({ isolate, openerPolicy }));
      return;
    }
    const isRead = req.method === 'GET' || req.method === 'HEAD';
    const slug = isRead ? viewerAppSlug(req.path, options.subPath) : undefined;
    if (!slug) return next();
    res.setHeader('Cache-Control', 'private, no-cache');
    res.vary('Cookie');
    mustIsolateViewer(deps, slug, loginToken).then((isolate) => {
      if (isolate) sandboxPage(res);
      next();
    });
  };
}

/**
 * Express middleware: lets the sandboxed page load ToolJet's own scripts, styles and fonts. The page has a null origin,
 * and helmet's `Cross-Origin-Resource-Policy: same-origin` would stop those loads. These files are public (anyone can
 * download them), so any origin may load them. Responses under `apiPrefix` keep helmet's policy, in any letter case,
 * since the API's routes match in any case.
 */
export function publicFilesForSandboxedPages(apiPrefix: string) {
  const prefix = apiPrefix.toLowerCase();
  return (req: Request, res: Response, next: NextFunction) => {
    if (!req.path.toLowerCase().startsWith(prefix)) res.setHeader('Cross-Origin-Resource-Policy', 'cross-origin');
    next();
  };
}

/**
 * Express middleware: cuts every ToolJet page off from whatever opened it (TOOLJET_PAGE_OPENER_POLICY), except pages
 * where app code runs. Those keep helmet's policy, because the editor works with windows it opens, and a tab that
 * showed one never holds the settings pages' confirmed window (frontend `actionConfirmation.ts`). Paths are read as
 * the router reads them, and the API's responses, in any letter case, keep helmet's policy. Register after helmet.
 */
export function toolJetPageOpenerPolicy(options: { subPath?: string; apiPrefix: string }) {
  const apiPrefix = options.apiPrefix.toLowerCase();
  return (req: Request, res: Response, next: NextFunction) => {
    const isRead = req.method === 'GET' || req.method === 'HEAD';
    if (isRead && !req.path.toLowerCase().startsWith(apiPrefix) && !isAppCodePage(req.path, options.subPath)) {
      res.setHeader('Cross-Origin-Opener-Policy', TOOLJET_PAGE_OPENER_POLICY);
    }
    next();
  };
}
