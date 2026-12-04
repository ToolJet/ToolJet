import React, { useState } from 'react';
import useStore from '@/AppBuilder/_stores/store';
import { Button } from '@/components/ui/Button/Button';
import { GitBranch, GitCommitHorizontal, GitPullRequestArrow, RefreshCw } from 'lucide-react';
import { ToolTip } from '@/_components';
import { useModuleContext } from '@/AppBuilder/_contexts/ModuleContext';
import { shallow } from 'zustand/shallow';
import { useWorkspaceBranchesStore } from '@/_stores/workspaceBranchesStore';
import { toast } from 'react-hot-toast';
import { PushAppsModal } from '@ee/modules/Appbuilder/components/GitSyncManager/PushAppsModal';
import { PushValidationErrorModal } from '@ee/modules/Appbuilder/components/GitSyncManager/PushValidationErrorModal';
import { gitSyncService } from '@/_services';
import { getWorkingEnvironment, isEditingOff } from '@/_helpers/environmentAccess';
import { getGitDefaultBranch, getGitProviderName } from '@/_helpers/gitProviderConfig';

/**
 * LifecycleCTAButton - Dynamic button that shows git operations based on branch type
 *
 * States:
 * - Default Branch: "Pull commit" - Opens git sync modal with pull/push tabs
 * - Feature Branch: "Commit" - Opens git sync modal to commit changes
 */
const LifecycleCTAButton = () => {
  const { moduleId } = useModuleContext();

  const {
    selectedVersion,
    toggleGitSyncModal,
    creationMode,
    featureAccess,
    isGitSyncConfigured,
    appId,
    appName,
    appType,
    selectedEnvironment,
    environments,
  } = useStore(
    (state) => ({
      selectedVersion: state.selectedVersion,
      toggleGitSyncModal: state.toggleGitSyncModal,
      creationMode: state.appStore.modules[moduleId]?.app?.creationMode,
      featureAccess: state?.license?.featureAccess,
      isGitSyncConfigured: state.isGitSyncConfigured,
      appId: state.appStore.modules[moduleId]?.app?.appId,
      appName: state.appStore.modules[moduleId]?.app?.appName,
      appType: state.appStore.modules[moduleId]?.app?.appType,
      selectedEnvironment: state.selectedEnvironment,
      environments: state.environments,
    }),
    shallow
  );

  const developmentVersions = useStore((state) => state.developmentVersions);
  const fetchDevelopmentVersions = useStore((state) => state.fetchDevelopmentVersions);
  const draftVersion = developmentVersions?.find(
    (v) =>
      (v.status === 'DRAFT' || v.status === 'draft') && (v.versionType === 'version' || v.version_type === 'version')
  );

  const [showPushModal, setShowPushModal] = useState(false);
  const [pushValidationError, setPushValidationError] = useState(null);

  const isGitSyncEnabled = featureAccess?.gitSync;
  const isDevelopmentEnvironment =
    !!selectedEnvironment && getWorkingEnvironment(environments)?.id === selectedEnvironment.id;

  if (!isGitSyncEnabled) {
    return null;
  }

  // Determine if we're on default branch or feature branch
  // For platform git sync: use workspace branch context
  // For per-app branching: fall back to versionType check
  // eslint-disable-next-line react-hooks/rules-of-hooks
  const workspaceActiveBranch = useWorkspaceBranchesStore((state) => state.currentBranch);
  // eslint-disable-next-line react-hooks/rules-of-hooks
  const wsActions = useWorkspaceBranchesStore((state) => state.actions);
  // eslint-disable-next-line react-hooks/rules-of-hooks
  const isMultiBranchingEnabled = useWorkspaceBranchesStore((state) => state.isMultiBranchingEnabled);
  // eslint-disable-next-line react-hooks/rules-of-hooks
  const orgGit = useStore((state) => state.orgGit);
  const defaultBranchName = getGitDefaultBranch(orgGit) || 'main';
  const isOnDefaultBranch = workspaceActiveBranch
    ? workspaceActiveBranch.is_default ||
      workspaceActiveBranch.isDefault ||
      workspaceActiveBranch.name === defaultBranchName
    : selectedVersion?.versionType === 'version' || selectedVersion?.versionType !== 'branch';

  // App is synced only when its main-branch draft (status=DRAFT, versionType=version) has
  // isSynced=true. Filtering to DRAFT+version-type excludes feature-branch versions
  // (versionType=branch) — getVersionsByEnvironment has no branchId filter, so feature-branch
  // drafts with isSynced=true (set on push) would otherwise falsely mark the app as synced
  // on main before it has ever been pulled there.
  //
  // Special case: a 0-draft import collapses to a single synced PUBLISHED row (see
  // AppImportExportService.createAppVersionsForImportedApp) — no DRAFT row ever exists to
  // satisfy the check above. Only take this branch when no DRAFT row exists at all, so it
  // never overrides the normal DRAFT-based check once a real draft shows up.
  const hasDraftVersionRow = developmentVersions?.some(
    (v) => v.status === 'DRAFT' && (v.versionType === 'version' || v.version_type === 'version')
  );
  const isAppSyncedToGit =
    developmentVersions?.some(
      (v) =>
        v.isSynced === true && v.status === 'DRAFT' && (v.versionType === 'version' || v.version_type === 'version')
    ) ||
    (!hasDraftVersionRow &&
      developmentVersions?.some(
        (v) =>
          v.isSynced === true &&
          v.status === 'PUBLISHED' &&
          (v.versionType === 'version' || v.version_type === 'version')
      ));
  const isUnsynced = workspaceActiveBranch && isOnDefaultBranch && !isAppSyncedToGit;

  // Only show the button on the development environment — not on staging/production —
  // except the "Sync" state, which stays visible on every environment until the app is
  // actually pushed to git at least once.
  if (!isDevelopmentEnvironment && !isUnsynced) {
    return null;
  }

  // With editing off there are no drafts: pulling is the only git action left.
  const isPullOnly = isGitSyncConfigured && isOnDefaultBranch && isEditingOff(environments);

  // Only show on the draft version — saved/released versions are read-only and have no
  // commit or pull action to perform. "Sync" is the exception: it acts on the app's
  // default-branch draft regardless of which version is selected in the current environment.
  if (selectedVersion && selectedVersion.status !== 'DRAFT' && !isUnsynced && isGitSyncConfigured && !isPullOnly) {
    return null;
  }

  // Determine button state based on git configuration and branch type
  const getButtonConfig = () => {
    if (!isGitSyncConfigured) {
      // Git is in the plan but not configured in the workspace
      return {
        label: 'Configure Git',
        icon: GitBranch,
        variant: 'secondary',
        disabled: false,
        unsynced: false,
      };
    }

    if (isUnsynced) {
      // App has never been pushed to git — show "Sync" with red indicator
      return {
        label: 'Sync',
        icon: RefreshCw,
        variant: 'secondary',
        disabled: false,
        unsynced: true,
      };
    }

    if (isPullOnly || (isOnDefaultBranch && isMultiBranchingEnabled)) {
      // Default branch (multi-branch) - show "Pull commit" button
      return {
        label: 'Pull commit',
        icon: GitPullRequestArrow,
        variant: 'secondary',
        disabled: false,
        unsynced: false,
      };
    } else {
      // Feature branch, or single-branch mode on the default branch - show "Commit" button
      return {
        label: 'Commit',
        icon: GitCommitHorizontal,
        variant: 'secondary',
        disabled: false,
        unsynced: false,
      };
    }
  };

  const config = getButtonConfig();
  const LifecycleIcon = config.icon;
  const handleClick = async () => {
    // Guard Commit button on feature branches — check remote branch still exists
    if (isUnsynced) {
      try {
        const rt = appType === 'module' ? 'module' : 'app';
        const result = await gitSyncService.validatePush(appId, rt);
        if (!result.valid) {
          setPushValidationError({
            errorType: result.errorType,
            resourceType: result.resourceType || rt,
            affectedResources: result.affectedResources || [],
          });
          return;
        }
      } catch {
        // validation endpoint unavailable — fall through to push modal
      }
      setShowPushModal(true);
      return;
    }
    if (!isOnDefaultBranch && isGitSyncConfigured && workspaceActiveBranch?.name) {
      const existsOnRemote = await wsActions.checkBranchExistsOnRemote(workspaceActiveBranch.name);
      if (!existsOnRemote) {
        toast.error(
          'Branch does not exist in git. Delete this branch and create a new one to continue to make changes.'
        );
        return;
      }
    }
    toggleGitSyncModal(creationMode);
  };

  return (
    <>
      {showPushModal && (
        <PushAppsModal
          show={showPushModal}
          onClose={() => setShowPushModal(false)}
          appGitId={appId}
          versionId={draftVersion?.id ?? selectedVersion?.id}
          appName={appName}
          resourceType={appType === 'module' ? 'module' : 'app'}
          fromEditor
          onSuccess={() => {
            setShowPushModal(false);
            fetchDevelopmentVersions(appId);
          }}
        />
      )}
      {pushValidationError && (
        <PushValidationErrorModal
          show={!!pushValidationError}
          onClose={() => setPushValidationError(null)}
          errorType={pushValidationError.errorType}
          resourceType={pushValidationError.resourceType}
          affectedResources={pushValidationError.affectedResources}
        />
      )}
      <div className="lifecycle-cta-button">
        {!isGitSyncConfigured ? (
          <ToolTip message="Configure Git: connect this workspace to a Git repository" placement="bottom">
            <Button
              variant="ghost"
              iconOnly
              className="lifecycle-cta-icon-only"
              onClick={handleClick}
              aria-label="Configure Git"
              data-cy="lifecycle-cta-button"
            >
              <GitBranch size={16} strokeWidth={1.8} aria-hidden="true" />
            </Button>
          </ToolTip>
        ) : (
          <ToolTip
            message={config.unsynced ? `App not synced in ${getGitProviderName(orgGit) ?? 'remote git'}` : ''}
            placement="bottom"
            show={config.unsynced}
          >
            <Button
              variant={config.variant}
              onClick={handleClick}
              disabled={config.disabled}
              data-tooltip-id="editor-header-tooltip"
              data-tooltip-content={config.tooltip}
              data-cy="lifecycle-cta-button"
              data-unsynced={config.unsynced || undefined}
            >
              <LifecycleIcon size={15} strokeWidth={1.8} aria-hidden="true" />
              <span>{config.label}</span>
            </Button>
          </ToolTip>
        )}
      </div>
    </>
  );
};

export default LifecycleCTAButton;
