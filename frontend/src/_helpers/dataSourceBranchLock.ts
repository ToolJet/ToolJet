interface BranchLockState {
  isInitialized: boolean;
  isMultiBranchingEnabled?: boolean;
  orgGitConfig?: { is_branching_enabled?: boolean; isBranchingEnabled?: boolean } | null;
  currentBranch?: { is_default?: boolean; isDefault?: boolean } | null;
}

interface BranchLockOptions {
  /** A data source that was never pushed to git is mutable on the default branch. Omit for a data source that doesn't exist yet. */
  isUnsynced?: boolean;
}

// True when the action has to happen on a feature branch, so the user must switch branch first.
export const isDataSourceBranchLocked = (
  { isInitialized, orgGitConfig, currentBranch, isMultiBranchingEnabled }: BranchLockState,
  { isUnsynced = false }: BranchLockOptions = {}
): boolean => {
  if (!isInitialized || !orgGitConfig || isUnsynced) return false;

  // A license downgrade keeps `is_branching_enabled` true, so also require the multi-branch flag.
  const isBranchingEnabled =
    (orgGitConfig.is_branching_enabled || orgGitConfig.isBranchingEnabled) && isMultiBranchingEnabled !== false;
  const isDefault = currentBranch?.is_default || currentBranch?.isDefault;

  return Boolean(isBranchingEnabled && isDefault);
};
