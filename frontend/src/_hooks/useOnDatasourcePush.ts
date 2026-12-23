import { useEffect, useRef } from 'react';

import { useWorkspaceBranchesStore } from '@/_stores/workspaceBranchesStore';

// The store type doesn't declare this field yet (set by `pushWorkspace` with the 'datasource' scope).
interface DatasourcePushState {
  lastDatasourcePushAt: number | null;
}

// A push flips each data source's synced state, so pages showing them must refetch; skips pushes made before mount.
export function useOnDatasourcePush(onPush: () => void): void {
  const lastDatasourcePushAt = useWorkspaceBranchesStore((state: DatasourcePushState) => state.lastDatasourcePushAt);

  const prevPushAtRef = useRef(lastDatasourcePushAt);
  const onPushRef = useRef(onPush);
  onPushRef.current = onPush;

  useEffect(() => {
    if (lastDatasourcePushAt && prevPushAtRef.current !== lastDatasourcePushAt) {
      prevPushAtRef.current = lastDatasourcePushAt;
      onPushRef.current();
    }
  }, [lastDatasourcePushAt]);
}
