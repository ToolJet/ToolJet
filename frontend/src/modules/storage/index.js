import React, { useEffect, useState } from 'react';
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

const Storage = (props) => {
  const { featureAccess, featuresLoaded, fetchFeatureAccess } = useLicenseStore(
    (state) => ({
      featureAccess: state.featureAccess,
      featuresLoaded: state.featuresLoaded,
      fetchFeatureAccess: state.actions.fetchFeatureAccess,
    }),
    shallow
  );
  const [loadFailed, setLoadFailed] = useState(false);
  // Layout loads the licence only after this gate; load it here for direct links.
  useEffect(() => {
    if (featuresLoaded) return;
    // A failed load still marks the features loaded (empty), so the check below sends the user home. A load another
    // request superseded marks nothing; that one is caught here.
    Promise.resolve(fetchFeatureAccess()).then(() => {
      if (!useLicenseStore.getState().featuresLoaded) setLoadFailed(true);
    });
  }, [featuresLoaded, fetchFeatureAccess]);
  if (loadFailed) return <Navigate to="/" replace />;
  if (!featuresLoaded) return <TJLoader />;
  if (!featureAccess?.storage || !canAccessStorage()) return <Navigate to="/" replace />;
  return <StorageModule {...props} />;
};

export default Storage;
