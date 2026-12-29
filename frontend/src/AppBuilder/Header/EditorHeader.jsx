import React, { useEffect, useRef } from 'react';
import EditAppName from './EditAppName';
import cx from 'classnames';
import { shallow } from 'zustand/shallow';
import LogoNavDropdown from '@/modules/Appbuilder/components/LogoNavDropdown';
import HeaderActions from './HeaderActions';
import { VersionManagerDropdown, VersionManagerErrorBoundary } from './VersionManager';
import useStore from '@/AppBuilder/_stores/store';
import RightTopHeaderButtons, { PreviewAndShareIcons } from './RightTopHeaderButtons/RightTopHeaderButtons';
import CompareVersionsButton from './CompareVersionsButton';
import { ModuleEditorBanner } from '@/modules/Modules/components';
import { useModuleContext } from '@/AppBuilder/_contexts/ModuleContext';
import { BranchDropdown } from './BranchDropdown';
import { useWorkspaceBranchesStore } from '@/_stores/workspaceBranchesStore';
import { GitCommitStatusTag } from '@/_ui/GitCommitStatusTag';
import { AppBehindWorkspacePullModal } from '@/_ui/WorkspaceGitSyncModal/AppBehindWorkspacePullModal';
import { commitFromVersion, isGitStatusUnknown, versionHasUncommittedChanges } from '@/_helpers/gitCommitInfo';
import './styles/style.scss';

import SaveIndicator from './SaveIndicator';
import {
  useCodeMode,
  LocalChangesNote,
  LocalBehindNote,
  SecurityStatusChip,
} from '@/AppBuilder/_helpers/codeModeHooks';
import { getGitDefaultBranch } from '@/_helpers/gitProviderConfig';

export const EditorHeader = ({ darkMode, appType }) => {
  const { moduleId, isModuleEditor } = useModuleContext();
  const codeMode = useCodeMode();
  const storageEnabled = useStore((state) => !!state.license?.featureAccess?.storage);
  const {
    isSaving,
    saveError,
    isVersionReleased,
    appId,
    organizationId,
    selectedVersion,
    featureAccess,
    isGitSyncConfigured,
    orgGit,
    developmentVersions,
    isGitSyncLicenseLocked,
    isEditorReadOnly,
  } = useStore(
    (state) => ({
      isSaving: state.appStore.modules[moduleId].app.isSaving,
      saveError: state.appStore.modules[moduleId].app.saveError,
      isVersionReleased: state.isVersionReleased,
      appId: state.appStore.modules[moduleId].app.appId,
      organizationId: state.appStore.modules[moduleId].app.organizationId,
      selectedVersion: state.selectedVersion,
      featureAccess: state?.license?.featureAccess,
      isGitSyncConfigured: state.isGitSyncConfigured,
      orgGit: state.orgGit,
      developmentVersions: state.developmentVersions,
      isGitSyncLicenseLocked: state.isGitSyncLicenseLocked,
      isEditorReadOnly: state.isEditorReadOnly,
    }),
    shallow
  );
  const fetchDevelopmentVersions = useStore((state) => state.fetchDevelopmentVersions);

  // Refetch after a save completes so the "Uncommitted changes" tag updates without a hard
  // refresh. Debounced so a burst of quick saves triggers one refetch, not one per save.
  const wasSavingRef = useRef(isSaving);
  const refreshTimeoutRef = useRef(null);
  useEffect(() => {
    if (wasSavingRef.current && !isSaving && appId) {
      clearTimeout(refreshTimeoutRef.current);
      refreshTimeoutRef.current = setTimeout(() => fetchDevelopmentVersions(appId), 400);
    }
    wasSavingRef.current = isSaving;
    return () => clearTimeout(refreshTimeoutRef.current);
  }, [isSaving, appId, fetchDevelopmentVersions]);

  // Git configured but unlicensed → freeze every header action (undo/redo, preview/share,
  // branch, version, release/commit). The logo/app-name nav stays clickable so the user can
  // still navigate to workspace settings and turn git off.
  const headerLockClass = cx({ 'tw-pointer-events-none tw-opacity-50': isGitSyncLicenseLocked });

  const workspaceActiveBranch = useWorkspaceBranchesStore((state) => state.currentBranch);

  const defaultBranchName = getGitDefaultBranch(orgGit) || 'main';
  const isOnDefaultBranch = workspaceActiveBranch
    ? workspaceActiveBranch.is_default ||
      workspaceActiveBranch.isDefault ||
      workspaceActiveBranch.name === defaultBranchName
    : selectedVersion?.versionType === 'version' || selectedVersion?.versionType !== 'branch';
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
  const showSyncButton =
    featureAccess?.gitSync && isGitSyncConfigured && workspaceActiveBranch && isOnDefaultBranch && !isAppSyncedToGit;

  // Shown when the current branch's draft has been edited since its last push. Unlike
  // isAppSyncedToGit above (default-branch only), this must also resolve on feature branches,
  // where versionType is 'branch' not 'version' — and since developmentVersions isn't
  // branch-scoped, narrow to the active branch by id too.
  const draftVersion = developmentVersions?.find((v) => {
    if (!(v.status === 'DRAFT' || v.status === 'draft')) return false;
    if (isOnDefaultBranch) return v.versionType === 'version' || v.version_type === 'version';
    const versionBranchId = v.branchId || v.branch_id;
    return (v.versionType === 'branch' || v.version_type === 'branch') && versionBranchId === workspaceActiveBranch?.id;
  });
  // The tag itself decides what to render: the warning state when the draft is dirty, the synced
  // commit's SHA when it is clean, and nothing at all when neither is known.
  const showGitStatusTag = !!(featureAccess?.gitSync && isGitSyncConfigured);
  // Synced before commits were recorded (an upgrade): no tag until a push or pull records one.
  const draftGitStatusUnknown = isGitStatusUnknown(draftVersion);
  const appOpenPullSkipped = useWorkspaceBranchesStore((s) => s.appOpenPullSkipped);
  const setAppOpenPullSkipped = useWorkspaceBranchesStore((s) => s.actions.setAppOpenPullSkipped);

  return (
    <div className={cx('header', { 'dark-theme theme-dark': darkMode })} style={{ width: '100%' }}>
      <header className="navbar navbar-expand-md d-print-none tw-h-12" style={{ zIndex: 12 }}>
        <div className="container-xl header-container" data-cy="editor-header-section">
          <div className="d-flex w-100 tw-h-9  tw-justify-between">
            <div
              className="header-inner-wrapper d-flex tw-min-w-0"
              style={{
                width: 'calc(100% - 348px)',
                background: '',
              }}
            >
              <div className="d-flex align-items-center tw-min-w-0">
                <div
                  className="p-0 m-0 d-flex align-items-center tw-min-w-0"
                  style={{
                    padding: '0px',
                    width: '100%',
                    justifyContent: 'space-between',
                  }}
                >
                  <div className="global-settings-app-wrapper p-0 m-0 ">
                    <h1 className="navbar-brand d-none-navbar-horizontal p-0 tw-shrink-0" data-cy="editor-page-logo">
                      <LogoNavDropdown darkMode={darkMode} type={appType} showStorage={storageEnabled} />
                    </h1>
                    <div className={cx('d-flex flex-row tw-mr-1 tw-min-w-0', headerLockClass)}>
                      {isModuleEditor && <ModuleEditorBanner showBeta={true} />}
                      <EditAppName />
                    </div>
                    {!isEditorReadOnly && !codeMode && (
                      <div>
                        <span
                          className={cx('autosave-indicator tj-text-xsm', {
                            'autosave-indicator-saving': isSaving,
                            'text-danger': saveError,
                            'd-none': isVersionReleased,
                          })}
                          data-cy="autosave-indicator"
                        >
                          <SaveIndicator isSaving={isSaving} saveError={saveError} />
                        </span>
                      </div>
                    )}
                  </div>
                </div>
              </div>
            </div>

            <div
              className={cx('d-flex align-items-center', headerLockClass)}
              aria-disabled={isGitSyncLicenseLocked || undefined}
            >
              <HeaderActions darkMode={darkMode} />
            </div>

            <div className="tw-flex tw-flex-row tw-items-center tw-justify-end tw-grow-1 tw-w-full">
              <div className="d-flex align-items-center p-0 tw-shrink-0">
                <div
                  className={cx('d-flex version-manager-container p-0  align-items-center gap-0', headerLockClass)}
                  aria-disabled={isGitSyncLicenseLocked || undefined}
                >
                  {showGitStatusTag && !draftGitStatusUnknown && (
                    <GitCommitStatusTag
                      hasUncommittedChanges={versionHasUncommittedChanges(draftVersion)}
                      commit={commitFromVersion(draftVersion)}
                      darkMode={darkMode}
                    />
                  )}
                  {!showSyncButton && <BranchDropdown appId={appId} organizationId={organizationId} />}
                  {!isModuleEditor && <CompareVersionsButton darkMode={darkMode} />}
                  <VersionManagerErrorBoundary>
                    <VersionManagerDropdown darkMode={darkMode} />
                  </VersionManagerErrorBoundary>
                  {!isModuleEditor && codeMode && (
                    <div className="tj-code-status-slot" data-cy="code-status-slot">
                      <LocalChangesNote />
                      <LocalBehindNote />
                      <SecurityStatusChip appId={appId} versionId={selectedVersion?.id} />
                    </div>
                  )}
                  <RightTopHeaderButtons isModuleEditor={isModuleEditor} isAppUnsyncedToGit={showSyncButton} />
                  {!isModuleEditor && <PreviewAndShareIcons />}
                </div>
              </div>
            </div>
          </div>
        </div>
      </header>
      {showGitStatusTag && (
        <AppBehindWorkspacePullModal skipped={appOpenPullSkipped} onClose={() => setAppOpenPullSkipped(null)} />
      )}
    </div>
  );
};
