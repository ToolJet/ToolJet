import { useEffect, useState } from 'react';
import { useWorkspaceBranchesStore } from '@/_stores/workspaceBranchesStore';

export function useRemoteBranch(enabled, branchName) {
  const config = useWorkspaceBranchesStore((state) => state.orgGitConfig);
  const fetchRemoteBranches = useWorkspaceBranchesStore((state) => state.actions.fetchRemoteBranches);
  const [verifiedBranch, setVerifiedBranch] = useState(null);

  useEffect(() => {
    setVerifiedBranch(null);
    if (!enabled || !config || !branchName) return;
    let current = true;
    fetchRemoteBranches().then((branches) => {
      if (current && branches.some((branch) => branch.name === branchName)) {
        setVerifiedBranch({ config, branchName });
      }
    });
    return () => {
      current = false;
    };
  }, [enabled, config, branchName, fetchRemoteBranches]);

  return enabled && verifiedBranch?.config === config && verifiedBranch?.branchName === branchName;
}
