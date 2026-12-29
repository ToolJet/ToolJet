import { useVersionLifecycle } from './VersionManager/VersionLifecycleContext';
import { withAppVersionLifecycle } from './VersionManager/AppVersionLifecycleProvider';
import {
  validateVersionName,
  validateVersionDescription,
  VERSION_NAME_FORBIDDEN,
} from './VersionManager/versionValidation';
import React, { useEffect, useState } from 'react';
import AlertDialog from '@/_ui/AlertDialog';
import { Alert } from '@/_ui/Alert';
import { toast } from 'react-hot-toast';
import { useTranslation } from 'react-i18next';
import { ButtonSolid } from '@/_ui/AppButton/AppButton';
import Warning from '@/_ui/Icon/solidIcons/Warning';
import NestedWorkflowPinsBlockedDialog, { NESTED_WORKFLOW_PINS_BLOCKED } from './NestedWorkflowPinsBlockedDialog';
import '../../_styles/version-modal.scss';
import {
  BUILDING_CODE_LABEL,
  blocksSave,
  CodeBuildError,
  codeSaveRefusal,
  saveErrorMessage,
  saveVersionWithBuild,
  SaveVersionError,
  useSaveVersionCodeCheck,
} from '@/AppBuilder/_helpers/codeModeHooks';
import useStore from '@/AppBuilder/_stores/store';
import { shallow } from 'zustand/shallow';
import { gitSyncService } from '@/_services';
import { useWorkspaceBranchesStore } from '@/_stores/workspaceBranchesStore';
import { AlertCircle } from 'lucide-react';
import { PullConflictModal } from '@/_ui/WorkspaceBranchDropdown/WorkspacePullConflictModal';
import { PushTablesLine } from '@/_ui/PushTablesLine';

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
  fetchingOrgGit,
  versionId,
  onVersionCreated,
  getSuccessMessage,
}) => {
  const { resourceType, versions, selectedVersionId, capabilities = {}, actions } = useVersionLifecycle();
  const developmentVersions = React.useMemo(
    () =>
      capabilities.developmentVersionIds
        ? versions.filter((v) => capabilities.developmentVersionIds.includes(v.id))
        : versions,
    [versions, capabilities.developmentVersionIds]
  );
  const selectedVersion = developmentVersions.find((v) => v.id === selectedVersionId);
  const isEditorReadOnly = capabilities.readOnly;
  const isGitSyncEnabled = capabilities.git?.enabled;
  const [isCreatingVersion, setIsCreatingVersion] = useState(false);
  const [buildingCode, setBuildingCode] = useState(false);
  const [codeBuildError, setCodeBuildError] = useState(null);
  const [pinsBlocked, setPinsBlocked] = useState(null);
  const [versionName, setVersionName] = useState('');
  const [versionDescription, setVersionDescription] = useState('');
  fetchingOrgGit = fetchingOrgGit ?? capabilities.git?.fetchingOrgGit;
  const [showUncommittedChangesModal, setShowUncommittedChangesModal] = useState(false);
  const [isAutoCommitting, setIsAutoCommitting] = useState(false);
  const [pushConflict, setPushConflict] = useState(null);
  const wsCurrentBranch = useWorkspaceBranchesStore((state) => state.currentBranch);
  const isAskingAboutTables = useWorkspaceBranchesStore((state) => !!state.tablesBehindRequest);
  const { orgGit, branchingEnabled, appName } = useStore(
    (state) => ({
      orgGit: state.orgGit,
      branchingEnabled: state.branchingEnabled,
      appName: state.appStore.modules.canvas?.app?.appName,
    }),
    shallow
  );
  // Same branch-targeting shape as GitSyncManager/GitSyncModal's appGitPush, needed to auto-commit
  // the right branch when the save is blocked on uncommitted changes.
  const effectiveBranchName = branchingEnabled ? wsCurrentBranch?.name : null;
  const configuredGitBranch =
    orgGit?.git_https?.github_branch ||
    orgGit?.git_lab?.github_branch ||
    orgGit?.git_bitbucket?.github_branch ||
    'main';

  const [selectedVersionForCreation, setSelectedVersionForCreation] = useState(null);
  const textareaRef = React.useRef(null);
  const appId = useStore((state) => state.appStore.modules.canvas?.app?.appId ?? state.appId);

  // Code mode: whether the latest code builds is checked as the dialog opens, so a broken build shows before the first
  // click. A refusal from an earlier opening is not shown again: the code may have been fixed since.
  const codeCheck = useSaveVersionCodeCheck({
    open: showCreateAppVersion,
    appId,
    versionId: selectedVersionForCreation?.id,
  });
  useEffect(() => {
    if (showCreateAppVersion) setCodeBuildError(null);
  }, [showCreateAppVersion]);
  const saveError = codeBuildError ?? codeCheck.error;

  // A tables notice, and the dialogs its pull can open, would fight this one for the screen: it waits until this closes.
  useEffect(() => {
    if (!showCreateAppVersion) return;
    const hold = (held) => useWorkspaceBranchesStore.getState().actions?.holdTableNotice?.(held);
    hold(true);
    return () => hold(false);
  }, [showCreateAppVersion]);

  const initializedVersionId = React.useRef(null);
  // A background refresh may replace every row object while the user types. Initialize
  // once per opening/target, so refreshed metadata cannot overwrite the form.
  useEffect(() => {
    if (!showCreateAppVersion) {
      initializedVersionId.current = null;
      return;
    }
    const targetId = versionId || selectedVersion?.id || developmentVersions[0]?.id;
    const target = developmentVersions.find((version) => version.id === targetId);
    if (!target || initializedVersionId.current === target.id) return;
    initializedVersionId.current = target.id;
    selectVersionForCreation(target);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [developmentVersions, versionId, selectedVersion?.id, showCreateAppVersion]);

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
    const nameError = validateVersionName(versionName.trim());
    const descriptionError = validateVersionDescription(versionDescription.trim());
    if (nameError || descriptionError) {
      const message =
        nameError === VERSION_NAME_FORBIDDEN
          ? 'Version name cannot contain spaces or special characters (`~ ^ : ? * [ \\ @ {`). Please remove them and try again.'
          : nameError === 'Version name cannot exceed 25 characters'
            ? 'Version name should not be longer than 25 characters'
            : descriptionError
              ? 'Version description should not be longer than 500 characters'
              : nameError;
      toast.error(message);
      return;
    }
    if (!selectedVersionForCreation) {
      toast.error('Please wait while versions are loading...');
      return;
    }

    setIsCreatingVersion(true);
    setCodeBuildError(null);

    try {
      await saveVersionWithBuild(
        () => actions.saveDraft(selectedVersionForCreation.id, { name: versionName, description: versionDescription }),
        { appId, versionId: selectedVersionForCreation.id, onBuilding: setBuildingCode }
      );

      toast.success(getSuccessMessage ? getSuccessMessage(versionName.trim()) : 'Version saved successfully');
      setVersionName('');
      setVersionDescription('');
      setSelectedVersionForCreation(null);
      setIsCreatingVersion(false);
      setShowCreateAppVersion(false);

      // Fetch versions after creation
      if (onVersionCreated) {
        onVersionCreated();
      }
    } catch (error) {
      if (error?.statusCode === 409 && detectUncommittedChangesConflict(error)) {
        setShowUncommittedChangesModal(true);
        return;
      }
      if (error instanceof CodeBuildError) {
        setCodeBuildError(error);
      } else if (codeSaveRefusal(error)) {
        setCodeBuildError({ message: codeSaveRefusal(error), first: null, inline: true });
      } else if (error?.data?.code === '23505') {
        toast.error('Version name already exists.');
        setCodeBuildError({ message: 'Version name already exists.', first: null, inline: true });
      } else {
        const rawError = error?.error || error?.message;
        const errorMessage = saveErrorMessage(error);
        const errorDetails = typeof rawError === 'object' ? rawError.details : errorMessage;
        if (rawError?.code === NESTED_WORKFLOW_PINS_BLOCKED) {
          setPinsBlocked(rawError);
          setShowCreateAppVersion(false);
        } else {
          toast.error(errorMessage);
          setCodeBuildError({ message: errorMessage, first: null, inline: true });
        }
        actions.reportError?.('Save Failed', errorMessage, errorDetails);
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
      const onFeatureBranch = branchingEnabled && effectiveBranchName;
      const body = {
        // The workflow editor has no app name in this store; fall back to the version's, then the id.
        gitAppName: appName || selectedVersionForCreation.appName || selectedVersionForCreation.app_name || appId,
        versionId: selectedVersionForCreation.id,
        lastCommitMessage: `Auto-commit before saving version "${versionName.trim()}"`,
        gitVersionName: onFeatureBranch ? effectiveBranchName : configuredGitBranch,
        ...(onFeatureBranch ? { sourceBranch: effectiveBranchName } : { allowMasterPush: true }),
      };
      const pushed = await gitSyncService.gitPush(body, appId, selectedVersionForCreation.id);
      if (pushed?.cancelled) return;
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
              {(isGitSyncEnabled || ['module', 'query-library'].includes(resourceType)) && (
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
                  onChange={(e) => setVersionDescription(e.target.value)}
                  className="form-control app-version-description"
                  data-cy="version-description-input-field"
                  placeholder={t('editor.appVersionManager.enterVersionDescription', 'Enter version description')}
                  disabled={isCreatingVersion}
                  value={versionDescription}
                  autoFocus={!isGitSyncEnabled}
                  minLength="0"
                  maxLength="500"
                  rows={3}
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
              {/* {(isGitSyncEnabled || ['module', 'query-library'].includes(resourceType)) && (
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

            <SaveVersionError error={saveError} onOpenCode={() => setShowCreateAppVersion(false)} />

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
                  disabled={
                    !selectedVersionForCreation || isCreatingVersion || isEditorReadOnly || blocksSave(saveError)
                  }
                  data-cy="create-version-save-button"
                >
                  {buildingCode ? BUILDING_CODE_LABEL : t('editor.appVersionManager.saveVersion', 'Save version')}
                </ButtonSolid>
              </div>
            </div>
          </form>
        )}
      </AlertDialog>
      <AlertDialog
        // It holds the focus the push's question about tables needs.
        show={showUncommittedChangesModal && !isAskingAboutTables}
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
          <PushTablesLine appId={appId} versionId={selectedVersionForCreation?.id} />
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

export default withAppVersionLifecycle(CreateVersionModal, { loadDevelopment: true });
