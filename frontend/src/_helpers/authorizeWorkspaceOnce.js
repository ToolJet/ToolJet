import { authorizeWorkspace } from '@/_helpers/authorizeWorkspace';

let bootAuthorization;

/**
 * Runs the page-load session check once. The bootstrap starts it as soon as the config arrives, and the
 * app that mounts later (App or ViewerApp) asks for it again and gets the same promise instead of a second
 * request. Later explicit re-authorisations should call authorizeWorkspace directly.
 */
export const authorizeWorkspaceOnce = () => {
  bootAuthorization ??= authorizeWorkspace();
  return bootAuthorization;
};
