import React, { useState, useEffect, useRef } from 'react';
import useStore from '@/AppBuilder/_stores/store';
import { useWorkspaceBranchesStore } from '@/_stores/workspaceBranchesStore';
import { workspaceBranchesService } from '@/_services/workspace_branches.service';
import { gitSyncService } from '@/_services';
import { toast } from 'react-hot-toast';
import { ButtonSolid } from '@/_ui/AppButton/AppButton';
import SolidIcon from '@/_ui/Icon/SolidIcons';
import { Alert } from '@/_ui/Alert';
import AlertDialog from '@/_ui/AlertDialog';
import cx from 'classnames';
import { PullConflictModal } from '@/_ui/WorkspaceBranchDropdown/WorkspacePullConflictModal';
import { ImportBranchModal } from '@/_ui/WorkspaceBranchDropdown/ImportBranchModal';
import { setActiveBranch, appendBranchName } from '@/_helpers/active-branch';
import { v4 as uuidv4 } from 'uuid';
import { branchJobKey, branchJobMessage, JOB_COPY, waitForJob } from '@/_helpers/backgroundJobs';
import { showActionToast } from '@/_components/NotificationCenter/NotificationToast';
import '@/_styles/create-branch-modal.scss';

// Switch onto a branch and reload the editor on it — same routine SwitchBranchModal uses. Also the
// editor's switcher for the "Switch branch" toast once a background create finishes.
export async function switchEditorToBranch(branch, appId, successMessage = `Switched to ${branch.name}`) {
  const targetWsBranch = useWorkspaceBranchesStore.getState().branches.find((b) => b.id === branch.id) || branch;
  const result = await workspaceBranchesService.switchBranch(targetWsBranch.id, appId);
  setActiveBranch(targetWsBranch);
  useWorkspaceBranchesStore.setState({ activeBranchId: targetWsBranch.id, currentBranch: targetWsBranch });

  const resolvedAppId = result?.resolvedAppId || result?.resolved_app_id;
  const pathParts = window.location.pathname.split('/');
  if (resolvedAppId) {
    showActionToast({ type: 'success', message: successMessage });
    window.location.replace(appendBranchName(`/${pathParts[1]}/apps/${result?.slug || resolvedAppId}`, branch.name));
  } else {
    sessionStorage.setItem('git_sync_toast', 'This app does not exist on this branch');
    window.location.replace(`/${pathParts[1]}`);
  }
}

export function CreateBranchModal({ onClose, onSuccess, appId, organizationId }) {
  const [branchName, setBranchName] = useState('');
  const [conflictGroups, setConflictGroups] = useState(null);
  // Set when the name already exists in git: the user confirms before the branch is imported.
  const [pendingImportName, setPendingImportName] = useState(null);
  // Branch named in the Copy error report.
  const [conflictBranchName, setConflictBranchName] = useState(null);
  const orgGitConfig = useWorkspaceBranchesStore((state) => state.orgGitConfig);
  const defaultGitBranch = orgGitConfig?.default_git_branch || orgGitConfig?.defaultGitBranch || 'main';
  const LATEST_MAIN_OPTION = { label: `Latest (${defaultGitBranch})`, commitSha: null, isDefault: true };
  const {
    allBranches,
    isDraftVersionActive,
    developmentVersions,
    fetchDevelopmentVersions,
    releasedVersionId,
    selectedVersion,
  } = useStore((state) => ({
    allBranches: state.allBranches || [],
    isDraftVersionActive: state.isDraftVersionActive,
    developmentVersions: state.developmentVersions || [],
    fetchDevelopmentVersions: state.fetchDevelopmentVersions,
    releasedVersionId: state.releasedVersionId,
    selectedVersion: state.selectedVersion,
  }));

  // Default "Create from" to the open saved version; otherwise Latest (main).
  const currentVersionOption = (() => {
    if (!selectedVersion?.id) return null;
    const versionType = selectedVersion.versionType || selectedVersion.version_type;
    if (versionType !== 'version' || selectedVersion.status === 'DRAFT') return null;
    return {
      label: selectedVersion.name,
      commitSha: null,
      versionId: selectedVersion.id,
      isLocalVersion: true,
      status: selectedVersion.status,
      isReleased: selectedVersion.id === releasedVersionId,
    };
  })();

  const [selectedOption, setSelectedOption] = useState(currentVersionOption || LATEST_MAIN_OPTION);
  const hasUserPickedOptionRef = useRef(false);
  const [isCreating, setIsCreating] = useState(false);
  const [validationError, setValidationError] = useState('');
  const [isDropdownOpen, setIsDropdownOpen] = useState(false);
  const [tags, setTags] = useState([]);
  const [isLoadingTags, setIsLoadingTags] = useState(true);
  const [isLoadingVersions, setIsLoadingVersions] = useState(true);
  const dropdownRef = useRef(null);
  // New key per modal mount (this component is mounted only while the modal is open)
  const idempotencyKeyRef = useRef(uuidv4());
  const stopWaitingRef = useRef(null);
  useEffect(() => () => stopWaitingRef.current?.(), []);

  const workspaceActions = useWorkspaceBranchesStore((state) => state.actions);
  const workspaceBranches = useWorkspaceBranchesStore((state) => state.branches);

  // Fetch app-specific tags using existing checkForUpdates API
  useEffect(() => {
    if (!appId) {
      setIsLoadingTags(false);
      return;
    }
    setIsLoadingTags(true);
    gitSyncService
      .checkForUpdates(appId)
      .then((data) => {
        const appTags = data?.meta_data?.tags || [];
        setTags(
          appTags.map((tag) => {
            const version = tag.name.split('/').slice(1).join('/');
            return {
              label: version || tag.name,
              commitSha: tag.commit?.sha,
            };
          })
        );
      })
      .catch((err) => {
        console.error('Failed to fetch tags:', err);
        setTags([]);
      })
      .finally(() => setIsLoadingTags(false));
  }, [appId]);

  // Fetch local (non-branch) app versions to list alongside main and git tags
  useEffect(() => {
    if (!appId || !fetchDevelopmentVersions) {
      setIsLoadingVersions(false);
      return;
    }
    setIsLoadingVersions(true);
    fetchDevelopmentVersions(appId)
      .catch((err) => console.error('Failed to fetch versions:', err))
      .finally(() => setIsLoadingVersions(false));
  }, [appId, fetchDevelopmentVersions]);

  // Close dropdown when clicking outside
  useEffect(() => {
    const handleClickOutside = (event) => {
      if (dropdownRef.current && !dropdownRef.current.contains(event.target)) {
        setIsDropdownOpen(false);
      }
    };
    document.addEventListener('mousedown', handleClickOutside);
    return () => document.removeEventListener('mousedown', handleClickOutside);
  }, []);

  // A version "saved" from a feature branch (see createPublishedVersionFromBranchDraft
  // in versions/util.service.ts) is versionType: 'version', but its parent is the
  // BRANCH-type draft it was cloned from. Exclude those here — branching off a
  // branch-sourced snapshot isn't a supported starting point yet.
  const isSourcedFromBranch = (version) => {
    const parentId = version.parentVersionId || version.parent_version_id;
    if (!parentId) return false;
    const parent = developmentVersions.find((v) => v.id === parentId);
    return (parent?.versionType || parent?.version_type) === 'branch';
  };

  const localVersionOptions = developmentVersions
    .filter((version) => (version.versionType || version.version_type) === 'version')
    .filter((version) => !isSourcedFromBranch(version))
    .filter((version) => version.status !== 'DRAFT')
    .map((version) => ({
      label: version.name,
      commitSha: null,
      versionId: version.id,
      isLocalVersion: true,
      status: version.status,
      // AppVersion.status never actually holds 'RELEASED' — the released version is
      // tracked separately via apps.current_version_id (releasedVersionId in the store),
      // same signal VersionDropdownItem.jsx uses.
      isReleased: version.id === releasedVersionId,
    }));

  // Git tags that share a label with a local released version are redundant — the local
  // version entry is richer (it carries a versionId for DB-level branching). Drop the
  // duplicate tag so each version name appears exactly once in the dropdown.
  const isLoadingOptions = isLoadingTags || isLoadingVersions;
  // Keep the preselected version listed while versions load.
  const visibleLocalVersionOptions =
    isLoadingVersions && currentVersionOption ? [currentVersionOption] : localVersionOptions;
  const localVersionLabels = new Set(visibleLocalVersionOptions.map((v) => v.label));
  const uniqueTags = tags.filter((t) => !localVersionLabels.has(t.label));
  const dropdownOptions = [LATEST_MAIN_OPTION, ...visibleLocalVersionOptions, ...uniqueTags];

  // After load, fall back to Latest unless the preselection is a loaded option; a user's pick stays.
  useEffect(() => {
    if (isLoadingVersions || hasUserPickedOptionRef.current || !selectedOption.isLocalVersion) return;
    const match = localVersionOptions.find((option) => option.versionId === selectedOption.versionId);
    setSelectedOption(match || LATEST_MAIN_OPTION);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [isLoadingVersions]);

  const validateBranchName = (name) => {
    if (!name || name.trim().length === 0) return 'Branch name is required';
    if (/\s/.test(name)) return 'Branch name cannot contain spaces';
    if (!/^[a-zA-Z0-9_-]+$/.test(name))
      return 'Branch name can only contain letters, numbers, hyphens, and underscores';

    const existsInWorkspace = workspaceBranches.some((b) => b.name?.toLowerCase() === name.toLowerCase());
    const existsInApp = allBranches.some((b) => b.name?.toLowerCase() === name.toLowerCase());
    if (existsInWorkspace || existsInApp) return 'A branch with this name already exists';

    const reservedNames = ['main', 'master', 'head', 'origin'];
    if (reservedNames.includes(name.toLowerCase())) return 'This branch name is reserved';
    return '';
  };

  const handleBranchNameChange = (e) => {
    setBranchName(e.target.value);
    if (validationError) setValidationError('');
  };

  const performCreate = async (name, confirmImport = false) => {
    setIsCreating(true);
    // Registered before the request: a fast worker can finish before the response arrives. The
    // spinner stays until it does; closing the modal hands the switch over to the toast.
    stopWaitingRef.current = waitForJob(branchJobKey(name), (notification) => {
      if (notification.type !== 'success') {
        setIsCreating(false);
        // The job found naming conflicts: list them here instead of leaving only a toast.
        const groups = notification.metadata?.conflictGroups;
        if (groups?.length) {
          setConflictGroups(groups);
          setConflictBranchName(name);
          return true;
        }
        return;
      }
      switchEditorToBranch(
        { id: notification.metadata.branchId, name },
        appId,
        branchJobMessage(notification.metadata, confirmImport ? JOB_COPY.branchImported : JOB_COPY.branchCreated)
      ).catch(() => toast.error(`Branch ${name} was created but switching to it failed`));
    });
    try {
      const defaultBranch = workspaceBranches.find((b) => b.is_default || b.isDefault);
      const sourceBranchId = defaultBranch?.id || null;

      const ack = await workspaceActions.createBranch(
        name,
        sourceBranchId,
        selectedOption.commitSha || undefined,
        selectedOption.isLocalVersion ? appId : undefined,
        selectedOption.isLocalVersion ? selectedOption.versionId : undefined,
        confirmImport || undefined,
        idempotencyKeyRef.current
      );
      idempotencyKeyRef.current = uuidv4();
      setPendingImportName(null);
      showActionToast({ type: 'info', message: ack?.isImport ? JOB_COPY.branchImportStarted : JOB_COPY.branchStarted });
    } catch (error) {
      console.error('Error creating branch:', error);
      stopWaitingRef.current?.();
      setIsCreating(false);
      if (error?.statusCode === 409) {
        try {
          const parsed = JSON.parse(error?.data?.message || error?.error || '{}');
          // Branch name already exists in git — ask before importing it instead of creating from scratch.
          if (parsed?.needsImportConfirmation) {
            setPendingImportName(name);
            return;
          }
          if (parsed?.conflictGroups?.length) {
            setConflictGroups(parsed.conflictGroups);
            setConflictBranchName(name);
            return;
          }
        } catch {
          /* fall through */
        }
      }
      setPendingImportName(null);
      const msg = error?.data?.message || error?.message || 'Failed to create branch';
      setValidationError(msg);
      toast.error(msg);
    }
  };

  const handleCreateBranch = async () => {
    const error = validateBranchName(branchName);
    if (error) {
      setValidationError(error);
      return;
    }
    await performCreate(branchName.trim(), false);
  };

  const handleConfirmImport = async () => {
    if (!pendingImportName) return;
    await performCreate(pendingImportName, true);
  };

  const handleKeyDown = (e) => {
    if (e.key === 'Enter' && !isCreating && !isDropdownOpen) {
      handleCreateBranch();
    } else if (e.key === 'Escape' && isDropdownOpen) {
      setIsDropdownOpen(false);
    }
  };

  return (
    <>
      <AlertDialog
        show={!pendingImportName}
        closeModal={onClose}
        title="Create branch"
        checkForBackground={true}
        customClassName="create-branch-modal"
      >
        <div className="create-branch-modal-body">
          {/* Draft warning message */}
          {isDraftVersionActive && (
            <div className="draft-warning-message">
              <SolidIcon name="information" width="16" />
              <span>A draft version exists. Commit or discard it before creating a new branch.</span>
            </div>
          )}

          {/* Create from dropdown — shows "Latest (main)" + local app versions + app-specific git tags */}
          <div className="form-group">
            <label htmlFor="create-from-select" className="form-label">
              Create from
            </label>
            <div className="custom-dropdown" ref={dropdownRef}>
              <button
                type="button"
                className={cx('custom-dropdown-trigger', { 'is-open': isDropdownOpen })}
                onClick={() => setIsDropdownOpen(!isDropdownOpen)}
                disabled={isCreating}
              >
                <div className="custom-dropdown-value">
                  <span className="version-name">{selectedOption.label}</span>
                  {selectedOption.isDefault && (
                    <span className={cx('status-badge', 'status-badge-draft')}>Default</span>
                  )}
                  {selectedOption.isLocalVersion && selectedOption.isReleased && (
                    <span className={cx('status-badge', 'status-badge-released')}>Released</span>
                  )}
                </div>
                <SolidIcon name="cheverondown" width="16" />
              </button>
              {isDropdownOpen && (
                <div className="custom-dropdown-menu">
                  {dropdownOptions.map((option, idx) => {
                    const isSelected = option.label === selectedOption.label;
                    return (
                      <div
                        key={idx}
                        className={cx('dropdown-item', { 'is-selected': isSelected })}
                        onClick={() => {
                          hasUserPickedOptionRef.current = true;
                          setSelectedOption(option);
                          setIsDropdownOpen(false);
                        }}
                      >
                        {isSelected && (
                          <div className="check-icon">
                            <SolidIcon name="tick" width="16" />
                          </div>
                        )}
                        {!isSelected && <div className="check-icon-placeholder" />}
                        <div className="item-content">
                          <div className="item-header">
                            <span className="item-name">{option.label}</span>
                            {option.isDefault && (
                              <span className={cx('status-badge', 'status-badge-draft')}>Default</span>
                            )}
                            {option.isLocalVersion && option.isReleased && (
                              <span className={cx('status-badge', 'status-badge-released')}>Released</span>
                            )}
                          </div>
                        </div>
                      </div>
                    );
                  })}
                  {isLoadingOptions && (
                    <div className="dropdown-item" aria-disabled="true">
                      <div className="check-icon-placeholder" />
                      <div className="item-content">
                        <div className="item-header">
                          <span className="item-name">Loading more versions...</span>
                        </div>
                      </div>
                    </div>
                  )}
                </div>
              )}
            </div>
          </div>

          {/* Branch name input */}
          <div className="form-group">
            <label htmlFor="branch-name-input" className="form-label">
              Branch name
            </label>
            <input
              id="branch-name-input"
              type="text"
              className={`branch-modal-form-input ${validationError ? 'form-input-error' : ''}`}
              placeholder="Enter branch name"
              value={branchName}
              onChange={handleBranchNameChange}
              onKeyDown={handleKeyDown}
              disabled={isCreating}
              autoFocus
              data-cy="branch-name-input"
            />
            {validationError && <div className="form-error-message">{validationError}</div>}
            <div className="form-helper-text">Branch name must be unique and max 50 characters</div>
          </div>

          {/* Auto-commit checkbox */}
          <div className="form-group">
            <label className="checkbox-label">
              <input type="checkbox" className="form-checkbox" checked={true} disabled={true} />
              <span className="checkbox-text">
                Commit changes
                <span className="checkbox-helper">
                  Branch will always be created in git to ensure sync with ToolJet
                </span>
              </span>
            </label>
          </div>

          {/* Info message */}
          <Alert placeSvgTop={true} svg="warning-icon" cls="create-branch-info">
            Branch can only be created from {defaultGitBranch}
          </Alert>

          {/* Footer buttons */}
          <div className="col d-flex justify-content-end gap-2 mt-3">
            <ButtonSolid variant="tertiary" onClick={onClose} size="md" data-cy="cancel-button">
              Cancel
            </ButtonSolid>
            <ButtonSolid
              variant="primary"
              onClick={handleCreateBranch}
              disabled={isCreating || isDraftVersionActive || !branchName.trim()}
              isLoading={isCreating}
              size="md"
              data-cy="create-branch-button"
            >
              Create branch
            </ButtonSolid>
          </div>
        </div>
      </AlertDialog>

      <PullConflictModal
        show={!!conflictGroups}
        conflictGroups={conflictGroups || []}
        onClose={() => setConflictGroups(null)}
        branchName={conflictBranchName}
        context="branch-creation"
      />

      <ImportBranchModal
        show={!!pendingImportName}
        branchName={pendingImportName}
        isImporting={isCreating}
        onCancel={() => setPendingImportName(null)}
        onConfirm={handleConfirmImport}
      />
    </>
  );
}
