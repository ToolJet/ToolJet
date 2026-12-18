import { getSubpath } from '@/_helpers/routes';
import { isString } from 'lodash';
import config from 'config';

const processErrorMessage = (error) => {
  if (isString(error)) {
    return error;
  }
  return error?.error || 'Something went wrong. Please try again.';
};

function clearPageHistory() {
  const subpath = getSubpath() || '';
  history.replaceState(null, null, `${subpath}/`);
}

const fetchEdition = () => {
  return config.TOOLJET_EDITION?.toLowerCase() || 'ce';
};

const isWorkflowsFeatureEnabled = () => {
  const edition = fetchEdition();
  return edition === 'ee';
};

// Modules are an EE/Cloud feature and are for people who can build apps; end users never see them.
// Plan gating (`featureAccess.modulesEnabled`) is separate: locked users still see Modules, with a plan tag.
const canAccessModules = (session) => {
  if (fetchEdition() === 'ce') return false;

  return !!(
    session?.user_permissions?.app_create ||
    session?.super_admin ||
    session?.admin ||
    session?.role?.name === 'builder'
  );
};

export { processErrorMessage, clearPageHistory, fetchEdition, isWorkflowsFeatureEnabled, canAccessModules };
