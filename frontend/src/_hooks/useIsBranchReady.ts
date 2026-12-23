import { isEmpty } from 'lodash';

import { getBranchNameFromUrl } from '@/_helpers/active-branch';
import { shouldInitializeBranchStore } from '@/_helpers/gitSyncLicense';
import { authenticationService } from '@/_services/authentication.service';
import { useLicenseStore } from '@/_stores/licenseStore';
import { useWorkspaceBranchesStore } from '@/_stores/workspaceBranchesStore';

import type { ILicenseStore } from '@/_stores/types/licenseStore';
import type { IWorkspaceBranchesStore } from '@/_stores/types/workspaceBranchesStore';

// Gate for branch-scoped queries: a request sent before the branch resolves would load the default branch.
export function useIsBranchReady(): boolean {
  const isInitialized = useWorkspaceBranchesStore((state: IWorkspaceBranchesStore) => state.isInitialized);
  const featureAccess = useLicenseStore((state: ILicenseStore) => state.featureAccess);

  // Without ?branch= there is no branch context to wait for.
  if (!getBranchNameFromUrl()) return true;

  // An empty featureAccess means Layout hasn't yet decided whether it will initialize the store, so keep waiting.
  const willBranchInitialize =
    isEmpty(featureAccess) || shouldInitializeBranchStore(featureAccess, authenticationService.currentSessionValue);

  return !willBranchInitialize || isInitialized;
}
