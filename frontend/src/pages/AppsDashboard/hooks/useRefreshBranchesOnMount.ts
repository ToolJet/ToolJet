import { useEffect } from 'react';

import { useWorkspaceBranchesStore } from '@/_stores/workspaceBranchesStore';

// The store outlives the dashboard, and the active branch may have been deleted while away.
export function useRefreshBranchesOnMount() {
  useEffect(() => {
    const { isInitialized, actions } = useWorkspaceBranchesStore.getState();

    if (isInitialized) actions.fetchBranches();
  }, []);
}
