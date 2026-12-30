interface BranchLike {
  is_default?: boolean;
  isDefault?: boolean;
  name?: string;
}

interface OrgGitConfigLike {
  default_git_branch?: string;
  defaultGitBranch?: string;
}

// Shared by the header's git buttons and the data sources page, so both agree on which branch is the default.
export const isOnDefaultBranch = (
  currentBranch: BranchLike | null | undefined,
  orgGitConfig: OrgGitConfigLike | null | undefined
): boolean => {
  const defaultGitBranch = orgGitConfig?.default_git_branch || orgGitConfig?.defaultGitBranch || 'main';
  return (
    !currentBranch || !!currentBranch.is_default || !!currentBranch.isDefault || currentBranch.name === defaultGitBranch
  );
};
