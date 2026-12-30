/* You can add all paths and routes related utils here */
import { stripTrailingSlash, getWorkspaceId } from '@/_helpers/utils';
import { ERROR_TYPES } from './constants';
import { authenticationService } from '@/_services/authentication.service';
import queryString from 'query-string';
import _ from 'lodash';
import { eraseCookie, getCookie } from '.';
import { fetchEdition } from '@/modules/common/helpers/utils';
import { appendBranchName } from '@/_helpers/active-branch';

export const routes = {
  dashboard: '/',
  editor: '/apps/:slug/:pageHandle',
  preview: '/applications/:slug/versions/:versionId/:pageHandle',
  launch: '/applications/:slug/:pageHandle',
  workspace_settings: '/workspace-settings/users',
  workspace_settings_builder: '/workspace-settings/themes',
  workspace_settings_groups: '/workspace-settings/groups',
  settings: '/settings',
  database: '/database',
  integrations: '/integrations/marketplace',
  data_sources: '/data-sources',
  audit_logs: '/audit-logs',
  usage_analytics: '/usage-analytics',
  usage_analytics_app: '/usage-analytics/apps/:appId',
  usage_analytics_workflow: '/usage-analytics/workflows/:workflowId',
  home: '/home',
  workflows: '/workflows',
  workspace_constants: '/workspace-constants',
  profile_settings: '/profile-settings',
  modules: '/modules',
  subscription: '/settings/subscription',
  license: '/settings/license',
};

export const getPrivateRoute = (page, params = {}) => {
  let url = routes[page];
  // Fail safe on an unknown page key: returning early beats throwing here — a throw
  // during render (e.g. from a header/menu) bubbles to the app-level error boundary and
  // can trigger an infinite remount loop instead of a graceful fallback.
  if (url == null) {
    console.error(`[getPrivateRoute] Unknown route key "${page}" — falling back to dashboard`);
    url = routes.dashboard;
  }
  const urlParams = url.split('/').map((path) => {
    if (path.startsWith(':')) {
      return params[path.substring(1)];
    }
    return path;
  });
  url = urlParams.join('/');

  const workspaceId =
    getWorkspaceIdOrSlugFromURL() ||
    authenticationService.currentSessionValue?.current_organization_slug ||
    authenticationService.currentSessionValue?.current_organization_id;
  return `/${workspaceId}${url.replace(/\/$/, '')}`;
};

export const replaceEditorURL = (slug, pageHandle) => {
  const subpath = getSubpath();
  const base = subpath
    ? `${subpath}${getPrivateRoute('editor', { slug, pageHandle })}`
    : getPrivateRoute('editor', { slug, pageHandle });
  // Preserve the existing query string (notably `?branch=<name>`, plus version/env) — this is a
  // slug swap (old sub-slug -> new slug after hydration), not a navigation, so the branch context
  // must survive. Dropping it made later getBranchNameFromUrl() reads fall back to the default branch.
  const path = `${base}${window.location.search || ''}`;
  window.history.replaceState(null, null, path);
};

export function getQueryParams(query) {
  const search = window.location.search.substring(1); // Remove the '?' at the beginning
  const paramsArray = search.split('&');
  const queryParams = {};

  for (const param of paramsArray) {
    const [key, value] = param.split('=');
    if (key) queryParams[key] = decodeURIComponent(value);
  }

  return query ? queryParams[query] : queryParams;
}

export const pathnameToArray = () => window.location.pathname.split('/').filter((path) => path != '');

export const getPathname = (path, excludeSlug = false) => {
  const pathname = excludeSlug ? excludeWorkspaceIdFromURL(window.location.pathname) : window.location.pathname;
  return getSubpath() ? (path || pathname).replace(getSubpath(), '') : path || pathname;
};

export const getHostURL = () => {
  const base = isCustomDomain() ? window.location.origin : window.public_config?.TOOLJET_HOST;
  return `${stripTrailingSlash(base)}${getSubpath() ?? ''}`;
};

/** Always returns the base TOOLJET_HOST URL (never the custom domain).
 *  Use this when generating links that should point to the platform host,
 *  e.g. workspace link previews for newly created workspaces. */
export const getBaseHostURL = () => {
  const base = window.public_config?.TOOLJET_HOST || window.location.origin;
  return `${stripTrailingSlash(base)}${getSubpath() ?? ''}`;
};

export const dashboardUrl = (data, redirectTo, relativePath) => {
  const { current_organization_slug, current_organization_id } = authenticationService.currentSessionValue;
  const id_slug = data
    ? data?.current_organization_slug || data?.current_organization_id
    : current_organization_slug || current_organization_id || '';
  return getSubpath()
    ? `${getSubpath()}/${id_slug}${relativePath ? relativePath : ''}${redirectTo || ''}`
    : `/${id_slug}${relativePath ? relativePath : ''}${redirectTo || ''}`;
};

export const redirectToDashboard = (data, redirectTo, relativePath = null) => {
  // Carry the active branch (e.g. from the editor) back to the dashboard so reload keeps it.
  // No-op outside a branch context (login/onboarding have no `branch` in the URL).
  window.location = appendBranchName(dashboardUrl(data, redirectTo, relativePath)); //Get URL from DashBoardUrl
};

export const redirectToSwitchOrArchivedAppPage = (data) => {
  let message = data?.message ?? '';
  const isApplicationsPath = getPathname(null, true).startsWith('/applications/');
  if (message && message == ERROR_TYPES.WORKSPACE_ARCHIVED) {
    const subpath = getSubpath();
    let path = subpath ? `${subpath}/switch-workspace` : `/switch-workspace`;
    if (isApplicationsPath) {
      path = 'app-url-archived';
    } else {
      path += '-archived';
    }
    window.location = path;
  }
};

export const appendWorkspaceId = (slug, path, replaceId = false) => {
  const subpath = getSubpath();
  path = getPathname(path);

  let newPath = path;
  if (path === '/:workspaceId' || path.split('/').length === 2 || path.includes('settings')) {
    newPath = `/${slug}`;
  } else {
    const paths = path.split('/').filter((path) => path !== '');
    if (replaceId) {
      paths[0] = slug;
    } else {
      paths.unshift(slug);
    }
    newPath = `/${paths.join('/')}`;
  }
  return subpath ? `${subpath}${newPath}` : newPath;
};

export const getWorkspaceIdOrSlugFromURL = () => {
  const pathnameArray = pathnameToArray();
  const subpath = window?.public_config?.SUB_PATH;
  const subpathArray = subpath ? subpath.split('/').filter((path) => path != '') : [];
  const existedPaths = [
    'forgot-password',
    'password-expired',
    'switch-workspace',
    'switch-workspace-archived',
    'reset-password',
    'invitations',
    'organization-invitations',
    'sso',
    'setup',
    'confirm',
    ':workspaceId',
    'confirm-invite',
    'oauth2',
    'cli',
    'applications',
    'embed-apps',
    'integrations',
    'settings',
    'licence',
    'error',
  ];

  const workspaceId = subpath ? pathnameArray[subpathArray.length] : pathnameArray[0];
  if (['login', 'ldap'].includes(workspaceId)) {
    if (pathnameArray[pathnameArray.length - 1] === 'super-admin') {
      return '';
    }
    return subpath ? pathnameArray[subpathArray.length + 1] : pathnameArray[1];
  }

  return !existedPaths.includes(workspaceId) ? workspaceId : '';
};

export const excludeWorkspaceIdFromURL = (pathname) => {
  const subPath = getSubpath();
  const tempPathname = subPath ? pathname.replace(subPath, '') : pathname;
  if (
    ![
      '/instance-settings',
      '/integrations',
      '/applications/',
      '/switch-workspace',
      '/switch-workspace-archived',
      '/organization-invitations/',
    ].find((path) => tempPathname.startsWith(path))
  ) {
    pathname = tempPathname;
    const paths = pathname?.split('/').filter((path) => path !== '');
    paths.shift();
    const newPath = paths.join('/');
    return newPath ? `/${newPath}` : '/home'; //Redirect to Home Page
  }
  return pathname;
};

export const getSubpath = () =>
  window?.public_config?.SUB_PATH ? stripTrailingSlash(window?.public_config?.SUB_PATH) : null;

export const returnWorkspaceIdIfNeed = (path) => {
  if (path) {
    const paths = [
      '/applications/',
      '/embed-apps/',
      '/integrations',
      '/instance-settings',
      '/organization-invitations/',
      '/invitations/',
    ];
    return !paths.find((subpath) => path.includes(subpath)) ? `/${getWorkspaceId()}` : '';
  }
  return `/${getWorkspaceId()}`;
};
// This route belongs to the installation, not to a workspace. Only a server-issued
// interaction identifier is accepted; arbitrary URLs and extra query fields are not.
export const isMcpOAuthConsentPath = (path) => /^\/mcp\/consent\?request=[A-Za-z0-9_-]{43}$/.test(path || '');

export const getRedirectURL = (path, isUserLoggingIn = false) => {
  if (isMcpOAuthConsentPath(path)) return path;
  let redirectLoc = '/';
  const instanceLevelRoutes = [
    '/all-users',
    '/all-workspaces',
    '/manage-instance-settings',
    '/white-labelling',
    '/instance-login',
    '/smtp',
    '/llm-key',
    '/ai-credits-usage',
    '/license',
    '/security',
    '/migrations',
  ];
  if (isUserLoggingIn && !path) {
    const role = authenticationService?.currentSessionValue?.role?.name;
    const isEndUser = role === 'end-user';
    const isCommunityEdition = fetchEdition() === 'ce';

    if (isEndUser || isCommunityEdition) {
      path = '/'; // End-users and CE Edon't have access to Home route
    }
  }

  if (path) {
    if (instanceLevelRoutes.includes(path)) {
      redirectLoc = `/settings${path}`;
    } else {
      redirectLoc = `${returnWorkspaceIdIfNeed(path)}${path !== '/' ? path : ''}`;
    }
  } else {
    const redirectTo = getRedirectTo();
    const { from } = redirectTo ? { from: { pathname: redirectTo } } : { from: { pathname: '/' } };
    if (isMcpOAuthConsentPath(from.pathname)) return from.pathname;
    if (from.pathname !== '/confirm')
      from.pathname = `${returnWorkspaceIdIfNeed(from.pathname)}${from.pathname !== '/' ? from.pathname : ''}`;
    redirectLoc = from.pathname;
  }

  return redirectLoc;
};

export const getRedirectTo = (paramObj) => {
  const params = paramObj || new URL(window.location.href).searchParams;
  // Login controls such as oauth_reauthenticate must not enter the SSO return
  // cookie or be appended to the consent request after password/SSO login.
  const oauthReturn = params.get('redirectTo');
  if (isMcpOAuthConsentPath(oauthReturn)) return oauthReturn;
  let combined = Array.from(params.entries())
    .map((param) => param.join('='))
    .join('&');
  console.log(combined, 'combined');
  return params.get('redirectTo') ? combined.replace('redirectTo=', '') : '/home'; //default redirect to
};

export const getPreviewQueryParams = () => {
  const queryParams = getQueryParams();
  return {
    ...(queryParams['version'] && { version: queryParams.version }),
    ...(queryParams['env'] && { env: queryParams.env }),
    // Renders a stored snapshot of the version, read-only.
    ...(queryParams['snapshot'] && { snapshot: queryParams.snapshot }),
  };
};

export const getRedirectToWithParams = (shouldAddCustomParams = false) => {
  const pathname = getPathname(null, true);
  let query = pathname.includes('/applications/') ? constructQueryParamsInOrder(shouldAddCustomParams) : '';
  return `${pathname}${query}`;
};

export const redirectToErrorPage = (errType, queryParams) => {
  const query = !_.isEmpty(queryParams) ? queryString.stringify(queryParams) : '';
  window.location = `${getHostURL()}/error/${errType}${!_.isEmpty(query) ? `?${query}` : ''}`;
};

/* TODO-reuse: Somewhere in the code we used same logic to construct preview params */
const constructQueryParamsInOrder = (shouldAddCustomParams = false) => {
  const { version, ...rest } = getQueryParams();
  const queryStr = shouldAddCustomParams && !_.isEmpty(rest) ? queryString.stringify(rest) : '';
  const previewParams = `${version ? `?version=${version}` : ''}`;
  return `${previewParams}${queryStr ? `${previewParams ? '&' : '?'}${queryStr}` : ''}`;
};

export const eraseRedirectUrl = () => {
  const redirectPath = getCookie('redirectPath');
  redirectPath && eraseCookie('redirectPath');
  return redirectPath;
};

/** Detects whether the app is loaded on a custom domain by comparing
 *  window.location.hostname against TOOLJET_HOST. Returns false if
 *  TOOLJET_HOST is not configured or malformed. */
export const isCustomDomain = () => {
  const tooljetHost = window?.public_config?.TOOLJET_HOST;
  if (!tooljetHost) return false;
  try {
    const tooljetHostname = new URL(tooljetHost).hostname;
    return window.location.hostname !== tooljetHostname;
  } catch (e) {
    console.error('[isCustomDomain] TOOLJET_HOST is not a valid URL:', tooljetHost, e);
    return false;
  }
};

/** Redirect to the main TOOLJET_HOST, preserving the current path and query string. Returns true if redirected. */
export const redirectToMainHost = () => {
  const tooljetHost = window?.public_config?.TOOLJET_HOST;
  if (tooljetHost) {
    window.location.href = `${stripTrailingSlash(tooljetHost)}${window.location.pathname}${window.location.search}`;
    return true;
  }
  console.error('[redirectToMainHost] TOOLJET_HOST is not configured — cannot redirect to main host');
  return false;
};

/** Returns the HTTPS URL for an organization's custom domain, or null if the
 *  org has no custom domain or their license has expired. */
export const getTargetDomainURL = (organization) => {
  const customDomain = organization?.custom_domain;
  if (!customDomain) return null;
  if (organization?.license_type?.is_expired) return null;
  // Strip any accidental protocol prefix stored in the DB
  const hostname = customDomain.replace(/^https?:\/\//, '').replace(/\/+$/, '');
  return `https://${hostname}`;
};
