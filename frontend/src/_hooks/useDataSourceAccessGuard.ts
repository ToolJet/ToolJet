import { useEffect } from 'react';
import { useNavigate } from 'react-router-dom';
import toast from 'react-hot-toast';

import { useLicenseStore } from '@/_stores/licenseStore';
import type { ILicenseStore } from '@/_stores/types/licenseStore';
import { getWorkspaceId } from '@/_helpers/utils';
import { fetchEdition } from '@/modules/common/helpers/utils';

const NO_ACCESS_MESSAGE = "You don't have access to GDS, contact your workspace admin to add data sources";

/**
 * Sends users without data source access to the workspace home and exposes the license feature access.
 * The redirect waits for the license store (loaded by `Layout`) so a slow license call doesn't race it.
 */
export function useDataSourceAccessGuard(hasAccess: boolean) {
  const navigate = useNavigate();
  const featureAccess = useLicenseStore((state: ILicenseStore) => state.featureAccess);
  const featuresLoaded = useLicenseStore((state: ILicenseStore) => state.featuresLoaded);

  useEffect(() => {
    if (!featuresLoaded || hasAccess) return;
    toast.error(NO_ACCESS_MESSAGE);
    navigate(`/${getWorkspaceId()}${fetchEdition() === 'ce' ? '/' : '/home'}`);
  }, [featuresLoaded, hasAccess, navigate]);

  return { featureAccess, featuresLoaded };
}
