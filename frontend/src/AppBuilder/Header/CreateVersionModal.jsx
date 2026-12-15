import React, { useEffect, useState } from 'react';
import { appVersionService, authenticationService, gitSyncService } from '@/_services';
import AlertDialog from '@/_ui/AlertDialog';
import { Alert } from '@/_ui/Alert';
import { toast } from 'react-hot-toast';
import { useTranslation } from 'react-i18next';
import { shallow } from 'zustand/shallow';
import useStore from '@/AppBuilder/_stores/store';
import { useModuleContext } from '@/AppBuilder/_contexts/ModuleContext';
import { ButtonSolid } from '@/_ui/AppButton/AppButton';
import Warning from '@/_ui/Icon/solidIcons/Warning';
import { useWorkspaceBranchesStore } from '@/_stores/workspaceBranchesStore';
import { AlertCircle } from 'lucide-react';
import NestedWorkflowPinsBlockedDialog, { NESTED_WORKFLOW_PINS_BLOCKED } from './NestedWorkflowPinsBlockedDialog';
import { PullConflictModal } from '@/_ui/WorkspaceBranchDropdown/WorkspacePullConflictModal';
import '../../_styles/version-modal.scss';

// AppGitVersionService.saveVersion (server/ee/app-git/services/versions.service.ts) throws a 409
// with JSON.stringify({ code: 'UNCOMMITTED_CHANGES' }) as the message when the draft has been
// edited since its last push — same convention as the conflict-groups 409s elsewhere in git sync.
function detectUncommittedChangesConflict(error) {
  try {
    const parsed = JSON.parse(error?.data?.message || error?.error || '{}');
    return parsed?.code === 'UNCOMMITTED_CHANGES';
  } catch {
    return false;
  }
}

// The push 409 (detectPushConflicts / multi-draft check) carries what the conflict modal renders —
// same parse as GitSyncManager/GitSyncModal's appGitPush. Null when it isn't that kind of 409.
function parsePushConflict(error) {
  if (error?.statusCode !== 409) return null;
  try {
    const parsed = JSON.parse(error?.data?.message || error?.error || '{}');
    const conflictGroups = parsed?.conflictGroups || [];
    const multiDraftResources = parsed?.multiDraftResources || [];
    return conflictGroups.length || multiDraftResources.length ? { conflictGroups, multiDraftResources } : null;
  } catch {
    return null;
  }
}

const CreateVersionModal = ({
  showCreateAppVersion,
  setShowCreateAppVersion,
  handleCommitEnableChange,
  canCommit,
  orgGit,
  fetchingOrgGit,
  handleCommitOnVersionCreation = () => {},
  versionId,
  onVersionCreated,
  isBranchingEnabled,
  getSuccessMessage,
}) => {
  const { moduleId } = useModuleContext();
  const setResolvedGlobals = useStore((state) => state.setResolvedGlobals, shallow);
  const [isCreatingVersion, setIsCreatingVersion] = useState(false);
  const [pinsBlocked, setPinsBlocked] = useState(null);
  const [versionName, setVersionName] = useState('');
  const [versionDescription, setVersionDescription] = useState('');
  const [showUncommittedChangesModal, setShowUncommittedChangesModal] = useState(false);
  const [isAutoCommitting, setIsAutoCommitting] = useState(false);
  const [pushConflict, setPushConflict] = useState(null);
  const isGitSyncEnabled = orgGit?.git_https?.is_enabled || orgGit?.git_lab?.is_enabled;
  const { current_organization_id } = authenticationService.currentSessionValue;
  const wsCurrentBranch = useWorkspaceBranchesStore((state) => state.currentBranch);

  const {
    changeEditorVersionAction,
    environmentChangedAction,
    fetchDevelopmentVersions,
    developmentVersions,
    appId,
    selectedVersion,
    currentMode,
    currentEnvironment,
    environments,
    branchingEnabled,
    isEditorReadOnly,
    appName,
  } = useStore(
    (state) => ({
      changeEditorVersionAction: state.changeEditorVersionAction,
      environmentChangedAction: state.environmentChangedAction,
      selectedEnvironment: state.selectedEnvironment,
      fetchDevelopmentVersions: state.fetchDevelopmentVersions,
      developmentVersions: state.developmentVersions,
      featureAccess: state.license.featureAccess,
      editingVersion: state.currentVersionId,
      appId: state.appId ?? state.appStore.modules[moduleId]?.app?.appId,
      currentVersionId: state.currentVersionId,
      selectedVersion: state.selectedVersion,
      currentMode: state.currentMode,
      currentEnvironment: state.selectedEnvironment,
      environments: state.environments,
      branchingEnabled: state.branchingEnabled,
      isEditorReadOnly: state.isEditorReadOnly,
      appName: state.appStore.modules[moduleId]?.app?.appName,
    }),
    shallow
  );

  // isBranchingEnabled may not be passed as a prop when rendered from VersionManagerDropdown;
  // fall back to the store value set by fetchAppGit.
  const effectiveIsBranchingEnabled = isBranchingEnabled ?? branchingEnabled;
  // Same branch-targeting shape as GitSyncManager/GitSyncModal's appGitPush, needed to auto-commit
  // the right branch when the save is blocked on uncommitted changes.
  const effectiveBranchName = effectiveIsBranchingEnabled ? wsCurrentBranch?.name : null;
  const configuredGitBranch = orgGit?.git_https?.github_branch || orgGit?.git_lab?.github_branch || 'main';

  const [selectedVersionForCreation, setSelectedVersionForCreation] = useState(null);
  const textareaRef = React.useRef(null);

  const handleDescriptionInput = (e) => {
    const textarea = textareaRef.current;
    if (!textarea) return;
    textarea.style.height = 'auto';
    const lineHeight = 24;
    const maxLines = 4;
    const maxHeight = lineHeight * maxLines;
    textarea.style.height = Math.min(textarea.scrollHeight, maxHeight) + 'px';
    textarea.style.overflowY = textarea.scrollHeight > maxHeight ? 'auto' : 'hidden';
  };

  useEffect(() => {
    if (appId) {
      fetchDevelopmentVersions(appId);
    }
  }, [appId, fetchDevelopmentVersions]);

  // Set the version to promote when modal opens or when developmentVersions/versionId changes
  useEffect(() => {
    // Only run when modal is open
    if (!showCreateAppVersion) {
      return;
    }

    // Wait for developmentVersions to be loaded
    if (!developmentVersions?.length) {
      return;
    }

    // If versionId prop is provided, ONLY use that specific version
    if (versionId) {
      const versionToPromote = developmentVersions.find((version) => version?.id === versionId);
      if (versionToPromote) {
        selectVersionForCreation(versionToPromote);
      }
      return;
    }

    // If no versionId prop, use selectedVersion from store
    if (selectedVersion?.id) {
      const selected = developmentVersions.find((version) => version?.id === selectedVersion?.id);
      if (selected) {
        selectVersionForCreation(selected);
        return;
      }
    }

    // Fallback: if no version is selected or found, use the first development version
    if (developmentVersions.length > 0) {
      const fallback = developmentVersions[0];
      selectVersionForCreation(fallback);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [developmentVersions, versionId, showCreateAppVersion]);

  const selectVersionForCreation = (version) => {
    setSelectedVersionForCreation(version);
    // New git-sync drafts get a throwaway uuid() name (see createVersion in
    // versions/util.service.ts) — the user names it here, so that placeholder shouldn't be
    // pre-filled. A draft that predates git sync, or otherwise already carries a real name,
    // should still be auto-filled instead of blanked just because git sync happens to be on.
    const isUuidPlaceholderName = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(
      version.name || ''
    );
    setVersionName(isUuidPlaceholderName ? '' : version.name);
    setVersionDescription(isUuidPlaceholderName ? '' : version.description || '');
  };

  const { t } = useTranslation();

  const createVersion = async () => {
    if (isEditorReadOnly) {
      toast.error('You do not have permission to save this version');
      return;
    }
    if (versionName.trim().length > 25) {
      toast.error('Version name should not be longer than 25 characters');
      return;
    }
    if (versionDescription.trim().length > 500) {
      toast.error('Version description should not be longer than 500 characters');
      return;
    }
    if (versionName.trim() == '') {
      toast.error('Version name should not be empty');
      return;
    }

    if (!selectedVersionForCreation) {
      toast.error('Please wait while versions are loading...');
      return;
    }

    if (/[\s~^:?*[\]\\@{]/.test(versionName.trim())) {
      toast.error(
        'Version name cannot contain spaces or special characters (`~ ^ : ? * [ \\ @ {`). Please remove them and try again.'
      );
      return;
    }

    setIsCreatingVersion(true);

    try {
      if (isGitSyncEnabled && effectiveIsBranchingEnabled) {
        try {
          const tagCheck = await gitSyncService.checkTagExists(appId, versionName.trim());
          if (tagCheck.exists) {
            toast.error(
              `Cannot save: Tag '${tagCheck.tagName}' already exists. ` +
                `Please rename your version to a unique name before saving.`
            );
            setIsCreatingVersion(false);
            return;
          }
          if (tagCheck.invalidFormat) {
            toast.error(
              'Version name cannot contain spaces or special characters (`~ ^ : ? * [ \\ @ {`). Please remove them and try again.'
            );
            setIsCreatingVersion(false);
            return;
          }
        } catch (error) {
          console.warn('Tag existence check failed, proceeding with save', error);
        }
      }

      // Save the version. Git-tag creation is OWNED BY THE BACKEND: for a git-enabled workspace we
      // call the app-git save endpoint, which performs the DB save AND creates the git tag in one
      // server-side call. Non-git workspaces (incl. community edition) keep using the versions
      // endpoint. The client no longer fires a separate createGitTag call — the pre-save
      // checkTagExists above is retained purely for the "rename before saving" duplicate-name UX.
      const saveValues = { name: versionName, description: versionDescription, status: 'PUBLISHED' };
      if (isGitSyncEnabled) {
        await gitSyncService.saveVersion(appId, selectedVersionForCreation.id, saveValues);
      } else {
        await appVersionService.save(appId, selectedVersionForCreation.id, saveValues);
      }

      toast.success(getSuccessMessage ? getSuccessMessage(versionName.trim()) : 'Version Created successfully');
      setVersionName('');
      setVersionDescription('');
      setSelectedVersionForCreation(null);
      setIsCreatingVersion(false);
      setShowCreateAppVersion(false);

      // Fetch versions after creation
      if (onVersionCreated) {
        onVersionCreated();
      }
      // Refresh development versions to update the lock status
      fetchDevelopmentVersions(appId);
      // Switch to the newly created published version properly
      // The newly created version will be in the draft's environment (development)
      // but with PUBLISHED status. We may need to switch environment first.
      try {
        const newVersionData = await appVersionService.getAppVersionData(
          appId,
          selectedVersionForCreation.id,
          currentMode
        );

        if (newVersionData.editing_version?.id) {
          const newVersionEnvironmentId = newVersionData.editing_version.currentEnvironmentId;
          const isDifferentEnvironment = newVersionEnvironmentId !== currentEnvironment?.id;

          if (isDifferentEnvironment) {
            // Need to switch environment first, then switch to the version
            const targetEnvironment = environments.find((env) => env.id === newVersionEnvironmentId);
            if (targetEnvironment) {
              // First switch environment
              await environmentChangedAction(targetEnvironment, () => {
                // Then switch to the new version
                changeEditorVersionAction(
                  appId,
                  newVersionData.editing_version.id,
                  () => {},
                  (error) => {
                    console.error('Error switching to newly created version:', error);
                    toast.error('Version created but failed to switch to it');
                  }
                );
              });
            }
          } else {
            // Same environment, just switch version
            await changeEditorVersionAction(
              appId,
              newVersionData.editing_version.id,
              () => {},
              (error) => {
                console.error('Error switching to newly created version:', error);
                toast.error('Version created but failed to switch to it');
              }
            );
          }
        }
      } catch (error) {
        console.error('Error getting new version data:', error);
        toast.error('Version created but failed to switch to it');
      }
    } catch (error) {
      if (error?.statusCode === 409 && detectUncommittedChangesConflict(error)) {
        setShowUncommittedChangesModal(true);
        setIsCreatingVersion(false);
        return;
      }
      if (error?.data?.code === '23505') {
        toast.error('Version name already exists.');
      } else {
        const rawError = error?.error || error?.message;
        const errorMessage =
          typeof rawError === 'object' ? rawError.error : rawError || 'Error while creating version. Please try again.';
        const errorDetails = typeof rawError === 'object' ? rawError.details : errorMessage;
        if (rawError?.code === NESTED_WORKFLOW_PINS_BLOCKED) {
          setPinsBlocked(rawError);
          setShowCreateAppVersion(false);
        } else {
          toast.error(errorMessage);
        }
        useStore.getState().debugger.log({
          logLevel: 'error',
          type: 'component',
          key: 'Save Failed',
          message: errorMessage,
          description: errorDetails,
          error: { message: errorMessage, description: errorDetails },
          errorTarget: 'Version',
          timestamp: new Date().toISOString(),
        });
      }
    } finally {
      setIsCreatingVersion(false);
    }
  };

  // Commits the draft's outstanding changes, then retries createVersion — which will now
  // succeed since hasUncommittedChanges is cleared by the push. Mirrors the branch-targeting
  // shape GitSyncManager/GitSyncModal's appGitPush uses for the same "Commit" action.
  const handleAutoCommitAndSave = async () => {
    if (!selectedVersionForCreation) return;
    setIsAutoCommitting(true);
    try {
      const onFeatureBranch = effectiveIsBranchingEnabled && effectiveBranchName;
      const body = {
        // The workflow editor has no app name in this store; fall back to the version's, then the id.
        gitAppName: appName || selectedVersionForCreation.appName || selectedVersionForCreation.app_name || appId,
        versionId: selectedVersionForCreation.id,
        lastCommitMessage: `Auto-commit before saving version "${versionName.trim()}"`,
        gitVersionName: onFeatureBranch ? effectiveBranchName : configuredGitBranch,
        ...(onFeatureBranch ? { sourceBranch: effectiveBranchName } : { allowMasterPush: true }),
      };
      await gitSyncService.gitPush(body, appId, selectedVersionForCreation.id);
      toast.success('Changes were committed successfully!');
      setShowUncommittedChangesModal(false);
      await createVersion();
    } catch (error) {
      const conflict = parsePushConflict(error);
      if (conflict) {
        setShowUncommittedChangesModal(false);
        setPushConflict(conflict);
        return;
      }
      console.error('Auto-commit before save failed:', error);
      toast.error('Failed to commit changes. Please try again.');
    } finally {
      setIsAutoCommitting(false);
    }
  };

  if (pinsBlocked)
    return <NestedWorkflowPinsBlockedDialog blocked={pinsBlocked} onClose={() => setPinsBlocked(null)} />;

  return (
    <>
      <AlertDialog
        // Hidden (not unmounted — this component still owns the conflict state) while the
        // uncommitted-changes or push-conflict modal is up, so this dialog doesn't linger visible behind it.
        show={showCreateAppVersion && !showUncommittedChangesModal && !pushConflict}
        closeModal={() => {
          setVersionName('');
          setVersionDescription('');
          setSelectedVersionForCreation(null);
          setShowCreateAppVersion(false);
        }}
        title={'Save version'}
        customClassName="create-version-modal"
      >
        {fetchingOrgGit ? (
          <div className="loader-container">
            <div className="primary-spin-loader"></div>
          </div>
        ) : (
          <form
            className="create-version-form"
            onSubmit={(e) => {
              e.preventDefault();
              createVersion();
            }}
          >
            <div className="create-version-body mb-3">
              {isGitSyncEnabled && (
                <div
                  className="mb-3 d-flex align-items-start"
                  style={{
                    backgroundColor: 'var(--background-warning-weak)',
                    borderRadius: '6px',
                    padding: '12px',
                    gap: '6px',
                  }}
                  data-cy="version-immutability-info"
                >
                  <span style={{ flexShrink: 0, display: 'inline-flex', marginTop: '1px' }}>
                    <Warning fill="var(--text-warning)" width="18" />
                  </span>
                  <span
                    className="tj-text-xsm"
                    style={{ color: 'var(--text-medium)', lineHeight: '18px', fontSize: '12px' }}
                  >
                    Name and description cannot be edited after saving
                  </span>
                </div>
              )}
              <div className="col">
                <label className="form-label mb-1 ms-1" data-cy="version-name-label">
                  {t('editor.appVersionManager.versionName', 'Version Name')}
                </label>
                <input
                  type="text"
                  onChange={(e) => setVersionName(e.target.value)}
                  className="form-control"
                  data-cy="version-name-input-field"
                  placeholder={t('editor.appVersionManager.enterVersionName', 'Enter version name')}
                  disabled={isCreatingVersion}
                  value={versionName}
                  autoFocus={true}
                  minLength="1"
                  maxLength="25"
                />
                <small className="version-name-helper-text" data-cy="version-name-helper-text">
                  {t(
                    'editor.appVersionManager.versionNameHelper',
                    'Version name cannot contain spaces, special characters or exceed 25 characters'
                  )}
                </small>
              </div>
              <div className="col mt-2">
                <label className="form-label mb-1 ms-1" data-cy="version-description-label">
                  {t('editor.appVersionManager.versionDescription', 'Version description')}
                </label>
                <textarea
                  type="text"
                  ref={textareaRef}
                  onInput={handleDescriptionInput}
                  onChange={(e) => setVersionDescription(e.target.value)}
                  className="form-control app-version-description"
                  data-cy="version-description-input-field"
                  placeholder={t('editor.appVersionManager.enterVersionDescription', 'Enter version description')}
                  disabled={isCreatingVersion}
                  value={versionDescription}
                  autoFocus={!isGitSyncEnabled}
                  minLength="0"
                  maxLength="500"
                  rows={1}
                />
                <small className="version-description-helper-text" data-cy="version-description-helper-text">
                  {t('editor.appVersionManager.versionDescriptionHelper', 'Description must be max 500 characters')}
                </small>
              </div>

              {/* <div className="mb-4 pb-2 version-select">
            <label className="form-label" data-cy="create-version-from-label">
              {t('editor.appVersionManager.createVersionFrom', 'Create version from')}
            </label>
            <div className="ts-control" data-cy="create-version-from-input-field">
              <Select
                options={options}
                value={selectedVersionForCreation}
                onChange={(version) => {
                  setSelectedVersionForCreation(version);
                }}
                useMenuPortal={false}
                width="100%"
                maxMenuHeight={100}
              />
            </div>
          </div> */}

              {/* Disabling autoCommit */}
              {/* {isGitSyncEnabled && (
              <div className="commit-changes mt-3">
                <div>
                  <input
                    className="form-check-input"
                    checked={canCommit}
                    type="checkbox"
                    onChange={handleCommitEnableChange}
                    disabled={isBranchingEnabled}
                    data-cy="git-commit-input"
                  />
                </div>
                <div>
                  <div className="tj-text tj-text-xsm" data-cy="commit-changes-label">
                    Commit changes
                  </div>
                  <div className="tj-text-xxsm" data-cy="commit-helper-text">
                    This will commit the creation of the new version to the git repo
                  </div>
                </div>
              </div>
            )} */}

              <div className="mt-3">
                <Alert placeSvgTop={true} svg="warning-icon" className="create-version-alert">
                  <div
                    className="d-flex align-items-center"
                    style={{
                      justifyContent: 'space-between',
                      flexWrap: 'wrap',
                      width: '100%',
                    }}
                  >
                    <div className="create-version-helper-text" data-cy="create-version-helper-text">
                      Saving the version will lock it. To make any edits afterwards, you&apos;ll need to create a draft
                      version.
                    </div>
                  </div>
                </Alert>
              </div>
            </div>

            <div className="create-version-footer">
              <hr className="section-divider" style={{ marginLeft: '-1.5rem', marginRight: '-1.5rem' }} />
              <div className="col d-flex justify-content-end">
                <ButtonSolid
                  size="lg"
                  onClick={() => {
                    setVersionName('');
                    setVersionDescription('');
                    setShowCreateAppVersion(false);
                  }}
                  variant="tertiary"
                  className="mx-2"
                  data-cy="create-version-cancel-button"
                >
                  {t('globals.cancel', 'Cancel')}
                </ButtonSolid>
                <ButtonSolid
                  size="lg"
                  variant="primary"
                  className=""
                  type="submit"
                  disabled={!selectedVersionForCreation || isCreatingVersion || isEditorReadOnly}
                  data-cy="create-version-save-button"
                >
                  {t('editor.appVersionManager.saveVersion', 'Save version')}
                </ButtonSolid>
              </div>
            </div>
          </form>
        )}
      </AlertDialog>
      <AlertDialog
        show={showUncommittedChangesModal}
        closeModal={() => setShowUncommittedChangesModal(false)}
        size={null}
        dialogClassName="tw-max-w-[420px]"
        customClassName="uncommitted-changes-conflict-modal"
      >
        <div className="d-flex flex-column" style={{ padding: '20px', gap: '8px', position: 'relative' }}>
          <button
            className="btn-close"
            aria-label="Close"
            onClick={() => setShowUncommittedChangesModal(false)}
            style={{ position: 'absolute', top: '16px', right: '16px' }}
            data-cy="uncommitted-changes-modal-close-button"
          />
          <AlertCircle size={40} className="tw-text-icon-accent" style={{ flexShrink: 0 }} />
          <div className="tj-text-md" style={{ fontWeight: 600 }}>
            Uncommitted changes detected
          </div>
          <div className="tj-text-sm" style={{ color: 'var(--text-placeholder)' }}>
            You cannot save a version of this resource without committing all the changes in it. Do you want to
            auto-commit the changes and then save the version?
          </div>
          <div className="d-flex justify-content-end mt-2" style={{ gap: '8px' }}>
            <ButtonSolid
              size="lg"
              variant="tertiary"
              onClick={() => setShowUncommittedChangesModal(false)}
              disabled={isAutoCommitting}
              data-cy="uncommitted-changes-cancel-button"
            >
              {t('globals.cancel', 'Cancel')}
            </ButtonSolid>
            <ButtonSolid
              size="lg"
              variant="primary"
              onClick={handleAutoCommitAndSave}
              disabled={isAutoCommitting}
              data-cy="auto-commit-and-save-button"
            >
              {isAutoCommitting ? 'Committing...' : 'Auto-commit & save'}
            </ButtonSolid>
          </div>
        </div>
      </AlertDialog>
      <PullConflictModal
        show={!!pushConflict}
        conflictGroups={pushConflict?.conflictGroups || []}
        multiDraftResources={pushConflict?.multiDraftResources || []}
        onClose={() => setPushConflict(null)}
      />
    </>
  );
};

export default CreateVersionModal;
