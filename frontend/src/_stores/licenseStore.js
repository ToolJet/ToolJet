import { create, zustandDevTools } from './utils';
import { licenseService, appsService } from '@/_services';
import { shallow } from 'zustand/shallow';
import { authenticationService } from '@/_services/authentication.service';

const initialState = {
  featureAccess: {},
  featuresLoaded: false,
  featureAccessWorkspaceId: null,
  featureAccessRequestId: 0,
  hasModuleAccess: true, // Default to true, will be updated after permission check
  moduleAccessLoading: false, // Track if module access check is in progress
};

export const useLicenseStore = create(
  zustandDevTools(
    (set, get) => ({
      ...initialState,
      actions: {
        fetchFeatureAccess: async () => {
          const workspaceId = authenticationService.currentSessionValue?.current_organization_id;
          const requestId = get().featureAccessRequestId + 1;
          // Keep the previous values on a refetch for the same workspace; only another workspace's licence is cleared.
          const workspaceChanged = get().featureAccessWorkspaceId !== workspaceId;
          set({
            ...(workspaceChanged && { featureAccess: {}, featuresLoaded: false }),
            featureAccessWorkspaceId: workspaceId,
            featureAccessRequestId: requestId,
          });
          const current = () =>
            get().featureAccessRequestId === requestId &&
            authenticationService.currentSessionValue?.current_organization_id === workspaceId;
          try {
            const data = await licenseService.getFeatureAccess({ workspaceId });
            if (current()) set({ featureAccess: data, featuresLoaded: true });
          } catch (error) {
            console.error('Failed to load feature access', error);
            if (current()) set({ featuresLoaded: true });
          }
        },

        checkModuleAccess: () => {
          // Check if user is an end-user; if so, do not give module access
          const currentSession = authenticationService.currentSessionValue;
          if (
            !currentSession?.user_permissions?.app_create &&
            !currentSession?.super_admin &&
            !currentSession?.admin &&
            currentSession?.role?.name !== 'builder'
          ) {
            set({ hasModuleAccess: false, moduleAccessLoading: false });
          } else {
            set({ hasModuleAccess: true, moduleAccessLoading: false });
          }
        },
      },
    }),
    { name: 'License Store' }
  )
);

export const useLicenseState = () => useLicenseStore((state) => state, shallow);
