import React, { useState, useEffect, useRef } from 'react';
import AlertDialog from '@/_ui/AlertDialog';
import { ButtonSolid } from '@/_ui/AppButton/AppButton';
import SolidIcon from '@/_ui/Icon/SolidIcons';
import { useWorkspaceBranchesStore } from '@/_stores/workspaceBranchesStore';
import { toast } from 'react-hot-toast';
import { Alert } from '@/_ui/Alert';
import cx from 'classnames';
import { v4 as uuidv4 } from 'uuid';
import { PullConflictModal } from '@/_ui/WorkspaceBranchDropdown/WorkspacePullConflictModal';
import { ImportBranchModal } from '@/_ui/WorkspaceBranchDropdown/ImportBranchModal';
import { branchJobKey, branchJobMessage, JOB_COPY, waitForJob } from '@/_helpers/backgroundJobs';
import { showActionToast } from '@/_components/NotificationCenter/NotificationToast';
import '@/_styles/create-branch-modal.scss';

const RESERVED_NAMES = ['main', 'master', 'head', 'origin'];

export function WorkspaceCreateBranchModal({ onClose, onSuccess }) {
  const [branchName, setBranchName] = useState('');
  const [autoCommit, setAutoCommit] = useState(true);
  const [isCreating, setIsCreating] = useState(false);
  const [validationError, setValidationError] = useState('');
  const [isDropdownOpen, setIsDropdownOpen] = useState(false);
  const [sourceBranchId, setSourceBranchId] = useState('');
  const [conflictGroups, setConflictGroups] = useState(null);
  // Branch named in the Copy error report.
  const [conflictBranchName, setConflictBranchName] = useState(null);
  const [pendingImportName, setPendingImportName] = useState(null);
  const dropdownRef = useRef(null);
  // New key per modal mount; the import-confirmation resubmit reuses it deliberately —
  // the first attempt's 409 already freed the key server-side.
  const idempotencyKeyRef = useRef(uuidv4());
  const stopWaitingRef = useRef(null);
  useEffect(() => () => stopWaitingRef.current?.(), []);

  const { branches, activeBranchId, orgGitConfig } = useWorkspaceBranchesStore((state) => ({
    branches: state.branches,
    activeBranchId: state.activeBranchId,
    orgGitConfig: state.orgGitConfig,
  }));
  const actions = useWorkspaceBranchesStore((state) => state.actions);
  const defaultGitBranch = orgGitConfig?.default_git_branch || orgGitConfig?.defaultGitBranch || 'main';

  // Always create from the default (main) branch
  const defaultBranch = branches.find((b) => b.is_default || b.isDefault);
  const selectedSourceBranchId = defaultBranch?.id || sourceBranchId || activeBranchId;
  const selectedSourceBranch = branches.find((b) => b.id === selectedSourceBranchId);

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

  // Always force source to the default (main) branch
  useEffect(() => {
    if (branches.length > 0) {
      const mainBranch = branches.find((b) => b.is_default || b.isDefault);
      if (mainBranch) {
        setSourceBranchId(mainBranch.id);
      }
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [branches]);

  const validateBranchName = (name) => {
    if (!name || name.trim().length === 0) return 'Branch name is required';
    if (/\s/.test(name)) return 'Branch name cannot contain spaces';
    if (!/^[a-zA-Z0-9_-]+$/.test(name))
      return 'Branch name can only contain letters, numbers, hyphens, and underscores';
    if (branches.some((b) => b.name?.toLowerCase() === name.toLowerCase()))
      return 'A branch with this name already exists';
    if (RESERVED_NAMES.includes(name.toLowerCase())) return 'This branch name is reserved';
    return '';
  };

  const handleBranchNameChange = (e) => {
    const newName = e.target.value;
    setBranchName(newName);
    if (validationError) setValidationError('');
  };

  const performCreate = async (name, confirmImport = false) => {
    setIsCreating(true);
    // Registered before the request: a fast worker can finish before the response arrives. The
    // spinner stays until it does; closing the modal hands the switch over to the toast.
    // Not async: a failure must return synchronously whether it showed the outcome itself.
    stopWaitingRef.current = waitForJob(branchJobKey(name), (notification) => {
      if (notification.type !== 'success') {
        setIsCreating(false);
        // The job found naming conflicts: list them here instead of leaving only a toast.
        const groups = notification.metadata?.conflictGroups;
        if (groups?.length) {
          setPendingImportName(null);
          setConflictGroups(groups);
          setConflictBranchName(name);
          return true;
        }
        return false;
      }
      (async () => {
        await actions.fetchBranches();
        await actions.switchBranch(notification.metadata.branchId);
        showActionToast({
          type: 'success',
          message: branchJobMessage(
            notification.metadata,
            confirmImport ? JOB_COPY.branchImported : JOB_COPY.branchCreated
          ),
        });
        onSuccess?.();
        onClose();
      })();
      return true;
    });
    try {
      const ack = await actions.createBranch(
        name,
        selectedSourceBranchId,
        undefined,
        undefined,
        undefined,
        confirmImport,
        idempotencyKeyRef.current
      );
      idempotencyKeyRef.current = uuidv4();
      setPendingImportName(null);
      showActionToast({ type: 'info', message: ack?.isImport ? JOB_COPY.branchImportStarted : JOB_COPY.branchStarted });
    } catch (error) {
      console.error('Error creating branch:', error);
      stopWaitingRef.current?.();
      if (error?.statusCode === 409) {
        try {
          const parsed = JSON.parse(error?.data?.message || error?.error || '{}');
          // Branch name already exists on remote — ask the user to confirm importing it
          // instead of silently creating from scratch.
          if (parsed?.needsImportConfirmation) {
            setPendingImportName(name);
            setIsCreating(false);
            return;
          }
          if (parsed?.conflictGroups?.length) {
            setConflictGroups(parsed.conflictGroups);
            setConflictBranchName(name);
            setPendingImportName(null);
            setIsCreating(false);
            return;
          }
        } catch {
          /* fall through */
        }
      }
      setPendingImportName(null);
      const msg = error?.data?.message || error?.error || error?.message || 'An unexpected error occurred';
      setValidationError(msg);
      toast.error(msg);
      setIsCreating(false);
    }
  };

  const handleCreate = async () => {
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
      handleCreate();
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
          {/* Create from dropdown */}
          {/* <div className="form-group">
          <label htmlFor="create-from-select" className="form-label">
            Create from branch
          </label>
          <div className="custom-dropdown" ref={dropdownRef}>
            <button
              type="button"
              className={cx('custom-dropdown-trigger', { 'is-open': isDropdownOpen })}
              onClick={() => setIsDropdownOpen(!isDropdownOpen)}
              disabled={isCreating}
            >
              <div className="custom-dropdown-value">
                {selectedSourceBranch ? (
                  <>
                    <span className="version-name">{selectedSourceBranch.name}</span>
                    {(selectedSourceBranch.is_default || selectedSourceBranch.isDefault) && (
                      <span className={cx('status-badge', 'status-badge-released')}>Default</span>
                    )}
                  </>
                ) : (
                  <span className="version-name">Select branch...</span>
                )}
              </div>
              <SolidIcon name="cheverondown" width="16" />
            </button>
            {isDropdownOpen && (
              <div className="custom-dropdown-menu">
                {branches.map((branch) => {
                  const isSelected = branch.id === selectedSourceBranchId;
                  return (
                    <div
                      key={branch.id}
                      className={cx('dropdown-item', { 'is-selected': isSelected })}
                      onClick={() => {
                        setSourceBranchId(branch.id);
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
                          <span className="item-name">{branch.name}</span>
                          {(branch.is_default || branch.isDefault) && (
                            <span className={cx('status-badge', 'status-badge-released')}>Default</span>
                          )}
                        </div>
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </div>
        </div> */}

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
            <div className="form-helper-text">
              {/* Branch name must be unique and contain only letters, numbers, hyphens, and underscores */}
              Branch name must be unique and max 50 characters
            </div>
          </div>
          {/* Auto-commit checkbox */}
          <div className="form-group">
            <label className="checkbox-label">
              <input
                type="checkbox"
                className="form-checkbox"
                checked={autoCommit}
                onChange={(e) => setAutoCommit(e.target.checked)}
                disabled={true}
              />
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
            {/* Branch can only be created from the default branch */}
            Branch can only be created from {defaultGitBranch}
          </Alert>

          {/* Footer buttons */}
          <div className="col d-flex justify-content-end gap-2 mt-3">
            <ButtonSolid variant="tertiary" onClick={onClose} size="md" data-cy="cancel-button">
              Cancel
            </ButtonSolid>
            <ButtonSolid
              variant="primary"
              onClick={handleCreate}
              disabled={isCreating || !branchName.trim()}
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

// Keep backward compatibility
export { WorkspaceCreateBranchModal as CreateBranchModal };
export default WorkspaceCreateBranchModal;
