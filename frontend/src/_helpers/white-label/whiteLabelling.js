import { useWhiteLabellingStore } from '@/_stores/whiteLabellingStore';
import { decodeEntities } from '@/_helpers/utils';

// White-label options mapping
export const whiteLabellingOptions = {
  WHITE_LABEL_TEXT: 'white_label_text',
  WHITE_LABEL_LOGO: 'white_label_logo',
  WHITE_LABEL_FAVICON: 'white_label_favicon',
};
export const defaultWhiteLabellingSettings = {
  WHITE_LABEL_LOGO: 'assets/images/tj-logo.svg',
  WHITE_LABEL_TEXT: 'ToolJet',
  WHITE_LABEL_FAVICON: 'assets/images/logo.svg',
};

export function retrieveWhiteLabelFavicon() {
  const { whiteLabelFavicon } = useWhiteLabellingStore.getState();
  return whiteLabelFavicon;
}

export function retrieveWhiteLabelText() {
  const { whiteLabelText } = useWhiteLabellingStore.getState();
  return whiteLabelText;
}

export function retrieveWhiteLabelLogo() {
  const { whiteLabelLogo } = useWhiteLabellingStore.getState();
  return whiteLabelLogo;
}

export function retrieveWhiteLabelBanner() {
  const { whiteLabelBanner } = useWhiteLabellingStore.getState();
  return whiteLabelBanner;
}

// Set favicon and title dynamically
export async function setFaviconAndTitle(location) {
  // TODO:Uncomment-if-needed
  // await fetchWhiteLabelDetails(organizationId);
  if (!location || !location.pathname) {
    document.title = 'Loading';
    return;
  }
  const { whiteLabelFavicon, whiteLabelText } = useWhiteLabellingStore.getState();
  // Set favicon
  let links = document.querySelectorAll("link[rel='icon']");
  if (links.length === 0) {
    const link = document.createElement('link');
    link.rel = 'icon';
    link.type = 'image/svg+xml';
    document.getElementsByTagName('head')[0].appendChild(link);
    links = [link];
  }
  links.forEach((link) => {
    link.href = whiteLabelFavicon && whiteLabelFavicon;
  });

  // Set page title based on route
  // The usage analytics app view (/usage-analytics/apps/:id) is a dashboard page, not the editor.
  const isEditorOrViewer =
    !location.pathname.includes('/usage-analytics/') &&
    ['/apps/', '/applications/'].some((path) => location?.pathname.includes(path));
  if (isEditorOrViewer) return;

  const pageTitles = {
    'instance-settings': 'Settings',
    'workspace-settings': 'Workspace settings',
    integrations: 'Marketplace',
    workflows: 'Workflows',
    'data-sources': 'Data sources',
    'audit-logs': 'Audit logs',
    'usage-analytics': 'Analytics',
    'account-settings': 'Profile settings',
    settings: 'Settings',
    'profile-settings': 'Profile settings',
    login: '',
    signUp: '',
    error: '',
    signup: '',
    'organization-invitations': '',
    invitation: '',
    'forgot-password': '',
    'reset-password': '',
    'workspace-constants': 'Workspace constants',
    setup: '',
    home: 'Home',
    '/': 'Dashboard',
    modules: 'Modules',
  };

  const pageTitleKey = Object.keys(pageTitles)
    .sort((a, b) => b.length - a.length) // Sort by length descending
    .find((path) => location?.pathname.includes(path));
  const pageTitle = pageTitles[pageTitleKey] || '';

  document.title = pageTitle ? `${decodeEntities(pageTitle)} | ${whiteLabelText}` : `${decodeEntities(whiteLabelText)}`;
}

export async function fetchAndSetWindowTitle(pageDetails, organizationId = null) {
  const state = useWhiteLabellingStore.getState();
  if (!state.isWhiteLabelDetailsFetched && state.loadingWhiteLabelDetails) {
    await fetchWhiteLabelDetails(organizationId);
  }
  const whiteLabelText = state.whiteLabelText;
  let pageTitleKey = pageDetails?.page || '';
  let pageTitle = '';
  let mode = pageDetails?.mode || '';
  let isPreview = !pageDetails?.isReleased || false;
  const license = pageDetails?.licenseStatus;
  let appName = pageDetails?.appName;
  if (appName === undefined || appName === null) {
    appName = 'Loading...';
  }
  switch (pageTitleKey) {
    case pageTitles.VIEWER: {
      const titlePrefix = pageDetails?.preview ? 'Preview - ' : '';
      pageTitle = `${titlePrefix}${appName || 'My App'}`;
      break;
    }
    case pageTitles.EDITOR:
    case pageTitles.WORKFLOW_EDITOR: {
      if (mode == 'edit') {
        pageTitle = `${appName}`;
      } else {
        // eslint-disable-next-line no-constant-binary-expression
        pageTitle = `Preview - ${appName}` || 'My App';
      }
      break;
    }
    default: {
      pageTitle = pageTitleKey;
      break;
    }
  }
  if (!isPreview && mode === 'view') {
    document.title = `${appName} ${license ? '' : '| ToolJet'}`;
    return;
  }
  document.title = !(pageDetails?.preview === false) ? `${pageTitle} | ${whiteLabelText}` : `${pageTitle}`;
}

// Fetch and update white label settings
export async function fetchWhiteLabelDetails(organizationId = null) {
  const { isWhiteLabelDetailsFetched, actions, activeOrganizationId } = useWhiteLabellingStore.getState();
  // Check if data should be fetched
  const shouldFetch =
    !isWhiteLabelDetailsFetched || !activeOrganizationId || (organizationId && activeOrganizationId !== organizationId);

  if (shouldFetch) {
    try {
      await actions.fetchWhiteLabelDetails(organizationId);
      applyWhiteLabelling();
    } catch (error) {
      console.error('Error fetching white label settings:', error);
    }
  }
}

// Reset white label settings to default
export async function resetToDefaultWhiteLabels() {
  const { actions } = useWhiteLabellingStore.getState();
  actions.resetWhiteLabellingStoreBackToInitialState();
  applyWhiteLabelling();
}

// Check if current settings match the default values
export function checkWhiteLabelsDefaultState() {
  const whiteLabelText = retrieveWhiteLabelText();
  const whiteLabelFavicon = retrieveWhiteLabelFavicon();
  const whiteLabelLogo = retrieveWhiteLabelLogo();
  return (
    (!whiteLabelText || whiteLabelText === defaultWhiteLabellingSettings.WHITE_LABEL_TEXT) &&
    (!whiteLabelLogo || whiteLabelLogo === defaultWhiteLabellingSettings.WHITE_LABEL_LOGO) &&
    (!whiteLabelFavicon || whiteLabelFavicon === defaultWhiteLabellingSettings.WHITE_LABEL_FAVICON)
  );
}

export const pageTitles = {
  INSTANCE_SETTINGS: 'Settings',
  WORKSPACE_SETTINGS: 'Workspace settings',
  INTEGRATIONS: 'Marketplace',
  WORKFLOWS: 'Workflows',
  DATABASE: 'Database',
  DATA_SOURCES: 'Data sources',
  AUDIT_LOGS: 'Audit logs',
  ACCOUNT_SETTINGS: 'Profile settings',
  SETTINGS: 'Profile settings',
  EDITOR: 'Editor',
  WORKFLOW_EDITOR: 'workflowEditor',
  VIEWER: 'Viewer',
  DASHBOARD: 'Dashboard',
  WORKSPACE_CONSTANTS: 'Workspace constants',
};

// Apply the white label settings from the store
function applyWhiteLabelling() {
  const { whiteLabelText, whiteLabelFavicon } = useWhiteLabellingStore.getState();

  document.title = whiteLabelText;

  let links = document.querySelectorAll("link[rel='icon']");
  if (links.length === 0) {
    const link = document.createElement('link');
    link.rel = 'icon';
    link.type = 'image/svg+xml';
    document.getElementsByTagName('head')[0].appendChild(link);
    links = [link];
  }
  links.forEach((link) => {
    link.href = whiteLabelFavicon;
  });
}
