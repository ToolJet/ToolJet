import { useLicenseStore } from '@/_stores/licenseStore';

import type { TAppType } from '../helper';
import type { ILicenseStore } from '@/_stores/types/licenseStore';

// Modules need a plan that includes them; the module list stays visible but read-only without it.
export function useIsModulesLocked(appType: TAppType): boolean {
  const isModulesFeatureEnabled = useLicenseStore(
    (state: ILicenseStore) => state.featureAccess?.modulesEnabled ?? false
  );

  return appType === 'module' && !isModulesFeatureEnabled;
}
