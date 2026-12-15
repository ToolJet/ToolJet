import { licenseService } from '@/_services';
import _ from 'lodash';
import { isQueryCacheLicensed } from '@/AppBuilder/_utils/queryResponseCache';

const initialState = {
  license: {},
  // Tracks whether the license/feature-access fetch has settled (resolved or rejected).
  // useAppData gates loadLibrariesAndRun on this flag to avoid reading featureAccess
  // before it arrives — without the gate, JS libraries were silently skipped on public
  // and released apps because featureAccess?.appJsLibraries was still undefined when
  // isComponentLayoutReady fired.
  isLicenseFetched: false,
};

export const createLicenseSlice = (set, get) => ({
  ...initialState,
  updateFeatureAccess: async () => {
    const workspaceId = get().appStore.modules.canvas?.app?.organizationId;
    const requestId = (get().licenseAccessRequestId ?? 0) + 1;
    // Read before the reset below: queries.<name>.refresh() hints follow the queryResponseCache license.
    const wasCacheLicensed = isQueryCacheLicensed(get());
    const workspaceChanged = get().licenseWorkspaceId !== workspaceId;
    set((state) => {
      // Keep the previous licence on a refetch for the same workspace; only another workspace's is cleared.
      if (workspaceChanged) state.license = {};
      state.isLicenseFetched = false;
      state.licenseAccessRequestId = requestId;
      state.licenseWorkspaceId = workspaceId;
    });
    const current = () =>
      get().licenseAccessRequestId === requestId && get().appStore.modules.canvas?.app?.organizationId === workspaceId;
    // A dropped stale response must not leave loadLibrariesAndRun blocked, but while a newer request is in flight
    // that request owns the flag.
    const markFetched = () => {
      if (get().licenseAccessRequestId !== requestId) return;
      set((state) => {
        state.isLicenseFetched = true;
      });
    };
    try {
      const data = await licenseService.getFeatureAccess({ workspaceId });
      if (!current()) return markFetched();
      set((state) => {
        state.license = { featureAccess: data };
        state.isLicenseFetched = true;
      });
      // Suggestions already built for the editor (always the 'canvas' module) must follow a license gained or lost in
      // the same session.
      if (get()._suggestionsInitialized && isQueryCacheLicensed(get()) !== wasCacheLicensed) {
        get().rebuildQueryHints('canvas');
      }
    } catch {
      // For public/unauthenticated apps the license API may be inaccessible.
      // Still mark as fetched so loadLibrariesAndRun is not blocked indefinitely.
      markFetched();
    }
  },
  isLicenseValid: () => {
    const featureAccess = get().license.featureAccess;
    const licenseStatus = featureAccess?.licenseStatus;
    if (licenseStatus) {
      if (licenseStatus?.isExpired) return false;
      return licenseStatus?.isLicenseValid && !licenseStatus?.isExpired;
    }
    return false;
  },
  isFeatureAccessible: (featureName) => {
    return get().license.featureAccess?.[featureName] ?? false;
  },
});
