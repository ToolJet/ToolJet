import { useEffect } from 'react';
import { useQueryClient } from '@tanstack/react-query';

import { subscribeLiveNotifications } from '@/_stores/notificationsStore';
import { useWorkspaceBranchesStore } from '@/_stores/workspaceBranchesStore';

import type { IWorkspaceBranchesStore } from '@/_stores/types/workspaceBranchesStore';

interface GitSyncNotification {
  type?: string;
  metadata?: { source?: string; action?: string };
}

// Aftermath of git-sync background jobs. Live socket arrivals only; REST backfill never reaches subscribers.
export function useGitSyncNotifications() {
  const queryClient = useQueryClient();

  const fetchBranches = useWorkspaceBranchesStore((state: IWorkspaceBranchesStore) => state.actions.fetchBranches);

  useEffect(() => {
    const unsubscribe = subscribeLiveNotifications((notification: GitSyncNotification) => {
      const meta = notification?.metadata;
      if (meta?.source !== 'git-sync' || notification?.type !== 'success') return;

      switch (meta.action) {
        // `fetchBranches` moves a deleted active branch back to default; the branch id in the query key then refetches.
        case 'git-delete-branch':
        case 'git-create-branch':
          fetchBranches();
          break;
        // Same branch id, so the key doesn't change and the lists must be invalidated explicitly.
        case 'git-pull-branch':
          queryClient.invalidateQueries({ queryKey: ['appsV2'] });
          queryClient.invalidateQueries({ queryKey: ['folders'] });
          break;
        default:
          break;
      }
    });

    // `unsubscribe` returns a boolean, which an effect cleanup can't.
    return () => {
      unsubscribe();
    };
  }, [queryClient]);
}
