import React, { useEffect } from 'react';
import { Navigate } from 'react-router-dom';
import { shallow } from 'zustand/shallow';
import { withEditionSpecificModule } from '@/modules/common/helpers';
import { MODULE_CONSTANTS } from '../common/constants';
import { TJLoader } from '@/_ui/TJLoader';
import { useLicenseStore } from '@/_stores/licenseStore';
import { canAccessStorage } from '@/_helpers/utils';

const StorageModule = withEditionSpecificModule('Storage', {
  moduleRequiredIn: [MODULE_CONSTANTS.MODULE_EDITIONS.EE],
  LoadingComponent: () => <TJLoader />,
});

// Storage is a licensed feature for builders and admins: only render the module once the license says it is on
// and the user's role may use it. Anyone else goes home, the same as without the license.
const Storage = (props) => {
  const { featureAccess, featuresLoaded, fetchFeatureAccess } = useLicenseStore(
    (state) => ({
      featureAccess: state.featureAccess,
      featuresLoaded: state.featuresLoaded,
      fetchFeatureAccess: state.actions.fetchFeatureAccess,
    }),
    shallow
  );
  // Layout loads the license, but Layout only mounts after this check passes: on a refresh or a direct link nothing
  // else would load it, and the page would wait forever.
  useEffect(() => {
    if (!featuresLoaded) fetchFeatureAccess();
  }, [featuresLoaded, fetchFeatureAccess]);
  if (!featuresLoaded) return <TJLoader />;
  if (!featureAccess?.storage || !canAccessStorage()) return <Navigate to="/" replace />;
  return <StorageModule {...props} />;
};

export default Storage;
