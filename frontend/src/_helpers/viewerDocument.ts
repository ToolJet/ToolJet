/**
 * A public app's viewer page runs sandboxed unless a member of the app's workspace opens it. The server decides while
 * serving the page's HTML (server/src/helpers/viewer-isolation.helper.ts), so the decision belongs to the document.
 * A client-side navigation into or out of an app's viewer page would keep a document served for something else: an app
 * would run unsandboxed in a page served for the dashboard or a sign-in screen. Such a navigation reloads the page.
 */

/** The path this document was served for. Read when the entry bundle starts, before any client-side navigation. */
const DOCUMENT_PATH = window.location.pathname;

/** Pages under an app's URL that are ToolJet's own sign-in screens, not the app. Same list as the server's. */
const AUTH_PAGES = new Set(['login', 'signup', 'forgot-password', 'reset-password']);

/** The parts of a path, decoded the way the router decodes them: all of them, or none if one can't be. */
function routerSegments(path: string): string[] {
  const parts = path.split('/').filter(Boolean);
  try {
    return parts.map((part) => decodeURIComponent(part));
  } catch {
    return parts;
  }
}

/**
 * The app slug when `path` is an app's viewer page, otherwise ''. Reads the path as the router does: after the sub
 * path, in any letter case, decoded. Mirrors the server's `viewerAppSlug`.
 */
export function viewerAppSlug(path: string): string {
  const publicConfig = (window as Window & { public_config?: { SUB_PATH?: string } }).public_config;
  const base = String(publicConfig?.SUB_PATH ?? '')
    .split('/')
    .filter(Boolean);
  const parts = routerSegments(path);
  if (base.some((part, index) => parts[index]?.toLowerCase() !== part.toLowerCase())) return '';
  const [root, slug, next] = parts.slice(base.length);
  if (root?.toLowerCase() !== 'applications' || !slug || AUTH_PAGES.has(next?.toLowerCase() ?? '')) return '';
  return slug;
}

/** Whether a page at `path` needs a document of its own, other than this one. */
export function needsOwnDocument(path: string): boolean {
  return viewerAppSlug(path) !== viewerAppSlug(DOCUMENT_PATH);
}
