/**
 * What kind of ToolJet page a path is, read the way React Router reads paths: after the sub path, in any letter case,
 * decoded. The server makes the same calls for the documents it serves (server/src/helpers/viewer-isolation.helper.ts:
 * `viewerAppSlug`, `isAppCodePage`), so change them together. Imports nothing: actionConfirmation.ts loads before the app.
 */

/** Pages where app code (RunJS, transformations, `{{ }}`) runs: the editor, released and embedded apps, workflows, modules. */
const APP_CODE_PAGES = new Set(['apps', 'applications', 'embed-apps', 'workflows', 'modules']);

/** Settings pages, where no app code runs: instance, workspace and profile settings, data sources, constants. */
const TOP_LEVEL_SETTINGS = new Set(['settings', 'profile-settings', 'workspace-settings', 'cli']);
const WORKSPACE_SETTINGS = new Set([
  'settings',
  'workspace-settings',
  'data-sources',
  'workspace-constants',
  'profile-settings',
]);

/**
 * The parts of `path` after the sub path, decoded the way the router decodes them: all of them, or none if one can't
 * be. Undefined when `path` isn't under the sub path.
 */
export function routerPathSegments(path: string): string[] | undefined {
  const publicConfig = (window as Window & { public_config?: { SUB_PATH?: string } }).public_config;
  const base = String(publicConfig?.SUB_PATH ?? '')
    .split('/')
    .filter(Boolean);
  let parts = path.split('/').filter(Boolean);
  try {
    parts = parts.map((part) => decodeURIComponent(part));
  } catch {
    // The router leaves a path it can't decode as it is
  }
  if (base.some((part, index) => parts[index]?.toLowerCase() !== part.toLowerCase())) return undefined;
  return parts.slice(base.length);
}

/** The first two parts of the path, in lower case: they tell the page's kind. */
function leadingParts(path: string): [string, string] | undefined {
  const parts = routerPathSegments(path);
  return parts && [parts[0]?.toLowerCase() ?? '', parts[1]?.toLowerCase() ?? ''];
}

export function isAppCodePage(path: string = window.location.pathname): boolean {
  const lead = leadingParts(path);
  return !!lead && (APP_CODE_PAGES.has(lead[0]) || APP_CODE_PAGES.has(lead[1]));
}

export function isSettingsPage(path: string = window.location.pathname): boolean {
  const lead = leadingParts(path);
  if (!lead || isAppCodePage(path)) return false;
  return TOP_LEVEL_SETTINGS.has(lead[0]) || WORKSPACE_SETTINGS.has(lead[1]);
}

/**
 * Whether this page is its tab's own page, not one shown inside another page. Other pages can't fake `window.top`.
 */
export function isTopLevelDocument(): boolean {
  return window.top === window;
}
