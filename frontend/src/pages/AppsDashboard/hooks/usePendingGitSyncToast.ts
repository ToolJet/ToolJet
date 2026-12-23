import { useEffect } from 'react';
import { toast } from 'react-hot-toast';

// Shows the git-sync error stashed in sessionStorage before the page navigated here, once.
export function usePendingGitSyncToast() {
  useEffect(() => {
    let timeoutId: number;

    const gitSyncToast = sessionStorage.getItem('git_sync_toast');

    if (gitSyncToast) {
      sessionStorage.removeItem('git_sync_toast');
      timeoutId = window.setTimeout(() => toast.error(gitSyncToast), 500);
    }

    return () => {
      clearTimeout(timeoutId);
    };
  }, []);
}
