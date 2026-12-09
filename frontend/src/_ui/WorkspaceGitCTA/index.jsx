import React, { useState } from 'react';
import { Button } from '@/components/ui/Button/Button';
import SolidIcon from '@/_ui/Icon/SolidIcons';
import { RefreshCw } from 'lucide-react';
import { getGitProviderName } from '@/_helpers/gitProviderConfig';
import './style.scss';
import { ToolTip } from '@/_components';
import { Separator } from '@/components/ui/Rocket/Separator/Separator';
import { useWorkspaceBranchesStore } from '@/_stores/workspaceBranchesStore';
import { useLicenseStore } from '@/_stores/licenseStore';
import { WorkspaceGitSyncModal } from '@/_ui/WorkspaceGitSyncModal';
import { toast } from 'react-hot-toast';
import { isGitSyncLicenseInvalid } from '@/_helpers/gitSyncLicense';
import { PushAppsModal } from '@ee/modules/Appbuilder/components/GitSyncManager/PushAppsModal';

// Pull and Commit are separate buttons on the data-sources page (single-branch OR feature branch).
// The database page shows Pull, plus Sync in single-branch mode. All other pages show only Pull. The multi-branch default branch datasource page is pull-only.
export function WorkspaceGitCTA({ isDataSourcesPage = false, isTooljetDbPage = false }) {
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
  } = useWorkspaceBranchesStore((state) => ({
    currentBranch: state.currentBranch,
    orgGitConfig: state.orgGitConfig,
    actions: state.actions,
    isMultiBranchingEnabled: state.isMultiBranchingEnabled,
    isGitSyncConfigured: state.isGitSyncConfigured,
    hasUnsyncedDatasources: state.hasUnsyncedDatasources,
    isActiveTableUnsynced: state.isActiveTableUnsynced,
  }));

  const featureAccess = useLicenseStore((state) => state.featureAccess);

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
  // Tables have no feature-branch relations, so their push is single-branch only.
  const showTableSyncButton =
    isTooljetDbPage && !isMultiBranchingEnabled && !!currentBranch && isOnDefaultBranch && isActiveTableUnsynced;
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
        isLucid
        size="medium"
        variant="ghost"
        leadingIcon="arrow-down-to-line"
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
            isLucid
            size="medium"
            variant="ghost"
            leadingIcon="git-commit-horizontal"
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

          <div className="lifecycle-cta-button">
            <ToolTip message="There are data source which are not synced in remote git" placement="bottom">
              <Button
                variant="secondary"
                onClick={() => setShowPushModal(true)}
                disabled={gitLicenseLocked}
                style={{ borderColor: '#E54D2E' }}
                data-cy="workspace-git-sync-datasources-button"
              >
                <SolidIcon fill="#E54D2E" viewBox="0 0 16 16" name="refresh" width="16" />
                <span>Sync</span>
              </Button>
            </ToolTip>
          </div>
        </>
      )}

      {/* The open table's Sync, in the App Builder header's style. A push writes every table. */}
      {showTableSyncButton && (
        <>
          <Separator orientation="vertical" className="tw-h-4" />

          <div className="lifecycle-cta-button">
            <ToolTip
              message={`Table not synced in ${getGitProviderName(orgGitConfig) ?? 'remote git'}`}
              placement="bottom"
            >
              <Button
                variant="secondary"
                onClick={() => setShowPushModal(true)}
                disabled={gitLicenseLocked}
                data-cy="workspace-git-sync-tables-button"
                data-unsynced="true"
              >
                <RefreshCw size={15} strokeWidth={1.8} aria-hidden="true" />
                <span>Sync</span>
              </Button>
            </ToolTip>
          </div>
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
