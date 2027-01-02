import React, { useEffect } from 'react';
import { useLocation } from 'react-router-dom';

import { cn } from '@/lib/utils';
import { commitFromBranch } from '@/_helpers/gitCommitInfo';
import { WorkspaceBranchDropdown } from '@/_ui/WorkspaceBranchDropdown';
import { WorkspaceGitCTA } from '@/_ui/WorkspaceGitCTA';
import { GitCommitStatusTag } from '@/_ui/GitCommitStatusTag';
import { Separator } from '@/components/ui/Rocket/Separator/Separator';
import { useWorkspaceBranchesStore } from '@/_stores/workspaceBranchesStore';
import { authenticationService } from '@/_services/authentication.service';
import { isGitSyncLicenseInvalid } from '@/_helpers/gitSyncLicense';
import { useLicenseStore } from '@/_stores/licenseStore';

import type { ILicenseStore } from '@/_stores/types/licenseStore';
import type { IWorkspaceBranchesStore } from '@/_stores/types/workspaceBranchesStore';

import { isWorkspaceGitPage, routes } from './helper';

type CommitStatusTagProps = {
  hasUncommittedChanges?: boolean;
  commit?: unknown;
  darkMode?: boolean;
};
const CommitStatusTag = GitCommitStatusTag as React.ComponentType<CommitStatusTagProps>;

export default function BranchingActionButtons() {
  const location = useLocation();

  const darkMode = localStorage.getItem('darkMode') === 'true';
  const featureAccess = useLicenseStore((state: ILicenseStore) => state.featureAccess);
  const isBranchStoreInitialized = useWorkspaceBranchesStore((state: IWorkspaceBranchesStore) => state.isInitialized);
  const isGitSyncConfigured = useWorkspaceBranchesStore((state: IWorkspaceBranchesStore) => state.isGitSyncConfigured);
  const currentBranch = useWorkspaceBranchesStore((state: IWorkspaceBranchesStore) => state.currentBranch);
  const activeBranchId = useWorkspaceBranchesStore((state: IWorkspaceBranchesStore) => state.activeBranchId);
  const refreshUncommittedStatus = useWorkspaceBranchesStore(
    (state: IWorkspaceBranchesStore) => state.actions.refreshUncommittedStatus
  );
  const branchHasUncommittedChanges = useWorkspaceBranchesStore(
    (state: IWorkspaceBranchesStore) => state.branchHasUncommittedChanges
  );

  const pathname = routes(location?.pathname.split('/').pop() ?? '', location?.pathname);
  // Git set up but the license is expired/invalid → keep the git-sync UI visible but frozen.
  const gitLicenseLocked = isGitSyncConfigured && isGitSyncLicenseInvalid(featureAccess);
  const currentSession = authenticationService.currentSessionValue;
  const isAdmin = !!currentSession?.admin;
  const isBuilder = !!currentSession?.user_permissions?.is_builder;
  const canAccessGitControls = isAdmin || isBuilder;

  const isGitSupportedPage = isWorkspaceGitPage(location.pathname);

  const showBranchingBtns =
    (featureAccess?.gitSync || isGitSyncConfigured) &&
    canAccessGitControls &&
    isBranchStoreInitialized &&
    pathname !== 'Workspace constants' &&
    isGitSupportedPage;

  const branchPullCommit = commitFromBranch(currentBranch);
  const hasUncommittedChanges = !!branchPullCommit && branchHasUncommittedChanges;
  // Same condition GitCommitStatusTag renders on; the separator after it only makes sense then.
  const showCommitStatusTag = hasUncommittedChanges || !!branchPullCommit?.sha;

  // Re-read the branch's status on every dashboard page visit and branch switch, so edits made in
  // the builder or on another page show up here. Not while the license is locked: the endpoint is
  // license-gated and the controls are frozen anyway.
  useEffect(() => {
    if (showBranchingBtns && !gitLicenseLocked && activeBranchId) refreshUncommittedStatus();
  }, [showBranchingBtns, gitLicenseLocked, activeBranchId, location.pathname, refreshUncommittedStatus]);

  if (!showBranchingBtns) return null;

  return (
    // When configured-but-unlicensed the controls stay visible but frozen (the whole
    // workspace is read-only until git is turned off).
    <div
      className={cn('tw-flex tw-items-center tw-gap-1', {
        'tw-pointer-events-none tw-opacity-50': gitLicenseLocked,
      })}
      aria-disabled={gitLicenseLocked || undefined}
    >
      {/* Branch-wide: the same on every page, like the pull commit it sits over. A branch
          not pulled since the upgrade that started recording the pull commit shows no
          tag: its resources' commits are unknown, so neither state can be claimed. */}
      <CommitStatusTag hasUncommittedChanges={hasUncommittedChanges} commit={branchPullCommit} darkMode={darkMode} />

      {showCommitStatusTag && <Separator orientation="vertical" className="tw-h-4" />}

      <WorkspaceBranchDropdown />

      <Separator orientation="vertical" className="tw-h-4 tw-hidden has-[+*]:tw-block" />

      {/* Single "Pull commit" button. WorkspaceGitCTA decides whether the modal
      offers push based on the page + branch state (Commit only on the data-sources
      page, never on the multi-branch default branch; Sync for tables only on the database page, where the push is allowed). */}
      <WorkspaceGitCTA
        isDataSourcesPage={location.pathname.split('/').includes('data-sources')}
        isTooljetDbPage={location.pathname.split('/').filter(Boolean)[1] === 'database'}
      />
    </div>
  );
}
