import React, { useState } from 'react';
import { ArrowDownToLine, GitCommitHorizontal, RefreshCcw } from 'lucide-react';
import { Button } from '@/components/ui/Rocket/Button/Button';
import Tooltip from '@/components/ui/Rocket/Tooltip';
import { getGitProviderName } from '@/_helpers/gitProviderConfig';
import { Separator } from '@/components/ui/Rocket/Separator/Separator';
import { useWorkspaceBranchesStore } from '@/_stores/workspaceBranchesStore';
import { useLicenseStore } from '@/_stores/licenseStore';
import { WorkspaceGitSyncModal } from '@/_ui/WorkspaceGitSyncModal';
import { toast } from 'react-hot-toast';
import { isGitSyncLicenseInvalid } from '@/_helpers/gitSyncLicense';
import { PushAppsModal } from '@/pages/shared/components/GitSyncModals';
import type { IWorkspaceBranchesStore } from '@/_stores/types/workspaceBranchesStore';

// Pull and Commit are separate buttons on the data-sources page (single-branch OR feature branch).
// The database page shows Pull, plus Sync on the default branch (single-branch) or a feature branch (multi-branch). All
// other pages show only Pull. The multi-branch default branch datasource and database pages are pull-only.
interface WorkspaceGitCTAProps {
  isDataSourcesPage?: boolean;
  isTooljetDbPage?: boolean;
}

// An unsynced resource: a danger-toned Sync, the same signal as the row icons on the dashboards. A disabled button
// swallows pointer events, so the tooltip sits on a wrapper.
function SyncButton({
  tooltip,
  disabled,
  onClick,
  'data-cy': dataCy,
}: {
  tooltip: string;
  disabled: boolean;
  onClick: () => void;
  'data-cy': string;
}) {
  return (
    <Tooltip content={tooltip}>
      <span>
        <Button
          size="medium"
          variant="secondary"
          danger
          leadingVisual={<RefreshCcw aria-hidden />}
          disabled={disabled}
          onClick={onClick}
          data-cy={dataCy}
        >
          Sync
        </Button>
      </span>
    </Tooltip>
  );
}

export function WorkspaceGitCTA({ isDataSourcesPage = false, isTooljetDbPage = false }: WorkspaceGitCTAProps) {
  // const [showModal, setShowModal] = useState(false);
  const [showPullModal, setShowPullModal] = useState(false);
  const [showCommitModal, setShowCommitModal] = useState(false);
  const [showPushModal, setShowPushModal] = useState(false);
  const {
    currentBranch,
    orgGitConfig,
    actions,
    isMultiBranchingEnabled,
    isGitSyncConfigured,
    hasUnsyncedDatasources,
    isActiveTableUnsynced,
  } = useWorkspaceBranchesStore((state: IWorkspaceBranchesStore) => ({
    currentBranch: state.currentBranch,
    orgGitConfig: state.orgGitConfig,
    actions: state.actions,
    isMultiBranchingEnabled: state.isMultiBranchingEnabled,
    isGitSyncConfigured: state.isGitSyncConfigured,
    hasUnsyncedDatasources: state.hasUnsyncedDatasources,
    isActiveTableUnsynced: state.isActiveTableUnsynced,
  }));

  const featureAccess = useLicenseStore((state: { featureAccess?: Record<string, boolean> }) => state.featureAccess);

  // Render whenever git is licensed OR still configured (so a license-locked workspace keeps the
  // git-sync-enabled look — the button is shown but disabled by the Header's lock wrapper).
  if ((!featureAccess?.gitSync && !isGitSyncConfigured) || !orgGitConfig) return null;

  // Expired/invalid license with git still configured.
  const gitLicenseLocked = isGitSyncConfigured && isGitSyncLicenseInvalid(featureAccess);

  const defaultGitBranch = orgGitConfig?.default_git_branch || orgGitConfig?.defaultGitBranch || 'main';
  const isOnDefaultBranch =
    !currentBranch || currentBranch.is_default || currentBranch.isDefault || currentBranch.name === defaultGitBranch;
  // Data sources are pushable everywhere except the multi-branch default branch. Commit (an app-scoped push) is
  // never shown on the database page: tables are pushed only through Sync and the row icon.
  const allowPush = isDataSourcesPage && (!isMultiBranchingEnabled || !isOnDefaultBranch);
  // Tables are pushed from the default branch in single-branch mode, and only from feature branches in multi-branch mode.
  // Tables go by the default flag alone, as the table rows do: the configured name can differ after a refused switch.
  const isDefaultFlagged = !!(currentBranch?.is_default || currentBranch?.isDefault);
  const showTableSyncButton =
    isTooljetDbPage && !!currentBranch && isDefaultFlagged !== isMultiBranchingEnabled && isActiveTableUnsynced;
  // Data sources pushed locally but never committed to git — only surfaces on the default branch,
  // where "unsynced" is a meaningful state (feature-branch DSVs are always in sync by definition).
  const showSyncButton = isDataSourcesPage && isOnDefaultBranch && hasUnsyncedDatasources;
  const syncResourceType = isTooljetDbPage ? 'tooljetdb' : 'datasource';

  const checkRemoteBranch = async () => {
    const branchName = currentBranch?.name;
    if (!branchName) return true;
    const existsOnRemote = await actions.checkBranchExistsOnRemote(branchName);
    if (!existsOnRemote) {
      toast.error('Branch does not exist in git. Delete this branch and create a new one to continue to make changes.');
      return false;
    }
    return true;
  };

  // const handleOpen = async () => {
  //   if (await checkRemoteBranch()) setShowModal(true);
  // };

  const handleOpenCommit = async () => {
    if (await checkRemoteBranch()) setShowCommitModal(true);
  };

  return (
    <>
      {/* Pull button — always visible */}
      <Button
        size="medium"
        variant="ghost"
        leadingVisual={<ArrowDownToLine aria-hidden />}
        data-cy="workspace-git-pull-button"
        disabled={gitLicenseLocked}
        onClick={() => setShowPullModal(true)}
      >
        Pull commit
      </Button>

      {/* Commit button — datasource page on single-branch or feature branch */}
      {allowPush && (
        <>
          <Separator orientation="vertical" className="tw-h-4" />

          <Button
            size="medium"
            variant="ghost"
            leadingVisual={<GitCommitHorizontal aria-hidden />}
            data-cy="workspace-git-commit-button"
            disabled={gitLicenseLocked}
            onClick={handleOpenCommit}
          >
            Commit
          </Button>
        </>
      )}

      {showSyncButton && (
        <>
          <Separator orientation="vertical" className="tw-h-4" />

          <SyncButton
            tooltip="There are data sources which are not synced in remote git"
            disabled={gitLicenseLocked}
            onClick={() => setShowPushModal(true)}
            data-cy="workspace-git-sync-datasources-button"
          />
        </>
      )}

      {/* The open table's Sync, in the App Builder header's style. A push writes every table. */}
      {showTableSyncButton && (
        <>
          <Separator orientation="vertical" className="tw-h-4" />

          <SyncButton
            tooltip={`Table not synced in ${getGitProviderName(orgGitConfig) ?? 'remote git'}`}
            disabled={gitLicenseLocked}
            onClick={() => setShowPushModal(true)}
            data-cy="workspace-git-sync-tables-button"
          />
        </>
      )}

      {!gitLicenseLocked && showPullModal && (
        <WorkspaceGitSyncModal initialTab="pull" allowPush={false} onClose={() => setShowPullModal(false)} />
      )}

      {!gitLicenseLocked && showCommitModal && (
        <WorkspaceGitSyncModal initialTab="push" pushOnly={true} onClose={() => setShowCommitModal(false)} />
      )}

      {!gitLicenseLocked && showPushModal && (
        <PushAppsModal
          show={showPushModal}
          onClose={() => setShowPushModal(false)}
          resourceType={syncResourceType}
          onSuccess={() => setShowPushModal(false)}
        />
      )}
    </>
  );
}

export default WorkspaceGitCTA;
