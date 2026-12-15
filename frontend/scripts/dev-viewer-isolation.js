/**
 * Dev server middleware: serves a public app's viewer page sandboxed, and gives each page the opener policy the server
 * gives it in production (server/src/helpers/viewer-isolation.helper.ts). In development the dev server serves the
 * HTML, so it asks the API server, forwarding the browser's cookie. If the API server can't answer, a page that may be
 * an app's is sandboxed. Off unless TOOLJET_DEV_SANDBOXED_VIEWER=true (see allowSandboxedPages): production builds
 * always do both.
 */
const VIEWER_SANDBOX_CSP =
  'sandbox allow-scripts allow-forms allow-modals allow-downloads allow-popups allow-popups-to-escape-sandbox ' +
  'allow-top-navigation-by-user-activation';

/**
 * The sandboxed page has a null origin and loads the bundle cross-site. The dev server refuses cross-site script loads
 * and marks other files `Cross-Origin-Resource-Policy: same-origin`, so that other websites can't read the bundle. A
 * null-origin page carries no identity (not even a Referer), so letting ours through lets any site's sandboxed iframe
 * through too, and the dev bundle holds private code. Hence opt-in: TOOLJET_DEV_SANDBOXED_VIEWER=true.
 */
function allowSandboxedPages(req, res) {
  // fetch() of a static file (translations): the API server's CORS answers `Origin: null` the same way in production.
  if (req.headers.origin === 'null') res.setHeader('Access-Control-Allow-Origin', 'null');
  if (req.headers['sec-fetch-site'] !== 'cross-site' || req.headers['sec-fetch-mode'] !== 'no-cors') return;
  req.headers['sec-fetch-site'] = 'same-origin';
  const setHeader = res.setHeader.bind(res);
  res.setHeader = (name, value) =>
    setHeader(name, String(name).toLowerCase() === 'cross-origin-resource-policy' ? 'cross-origin' : value);
}

/**
 * Whether the API server should decide for this path: it might be an app's page, in any letter case or encoding, as
 * the router reads it. The API server makes the exact call (viewerAppSlug), so this only skips the dev bundle's files.
 */
function mayBeAppPage(path) {
  let decoded = path;
  try {
    decoded = decodeURIComponent(path);
  } catch {
    // The router leaves a path it can't decode as it is
  }
  return /\/applications\//i.test(decoded);
}

function viewerIsolationDevMiddleware(apiBase) {
  return {
    name: 'viewer-isolation',
    middleware: (req, res, next) => {
      if (process.env.TOOLJET_DEV_SANDBOXED_VIEWER !== 'true') return next();
      allowSandboxedPages(req, res);
      // Every read of an app's link, whatever the browser loads it as: a tab, a frame, an <object> or an <embed>
      if (req.method !== 'GET' && req.method !== 'HEAD') return next();
      const path = new URL(req.url, 'http://dev-server').pathname;
      const appPage = mayBeAppPage(path);
      // The opener policy counts only for a tab's own page
      const tabPage = req.headers['sec-fetch-dest'] === 'document';
      if (!appPage && !tabPage) return next();
      fetch(`${apiBase}/api/viewer-isolation?path=${encodeURIComponent(path)}`, {
        headers: { cookie: req.headers.cookie || '' },
      })
        .then((response) => (response.ok ? response.json() : { isolate: appPage }))
        .catch(() => ({ isolate: appPage }))
        .then(({ isolate, openerPolicy }) => {
          if (appPage) res.setHeader('Cache-Control', 'private, no-cache');
          if (isolate) res.setHeader('Content-Security-Policy', VIEWER_SANDBOX_CSP);
          // null: the page keeps helmet's policy, which production sends on every page
          if (tabPage && openerPolicy !== undefined) {
            res.setHeader('Cross-Origin-Opener-Policy', openerPolicy ?? 'same-origin');
          }
          next();
        });
    },
  };
}

module.exports = { viewerIsolationDevMiddleware };
