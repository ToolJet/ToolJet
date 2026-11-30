import React, { useState } from 'react';
import cx from 'classnames';
import { appsService } from '@/_services';
import { toast } from 'react-hot-toast';
import { useTranslation } from 'react-i18next';
import ReleaseConfirmation from '@/AppBuilder/Header/ReleaseConfirmation';
import { shallow } from 'zustand/shallow';
import '@/_styles/versions.scss';

import { Globe } from 'lucide-react';
import { Button } from '@/components/ui/Button/Button';
import useStore from '@/AppBuilder/_stores/store';
import { ToolTip } from '@/_components/ToolTip';
import { useModuleContext } from '@/AppBuilder/_contexts/ModuleContext';
import { useVersionActionRequest } from '@/AppBuilder/_utils/versionActions';
import { NESTED_WORKFLOW_PINS_BLOCKED } from '@/AppBuilder/Header/NestedWorkflowPinsBlockedDialog';
import { useVersionManagerStore } from '@/_stores/versionManagerStore';
import { ConfirmDialog } from '@/_components/ConfirmDialog';
import { authHeader } from '@/_helpers';
import config from 'config';

const TESTS_BLOCK_RELEASE = 'TESTS_BLOCK_RELEASE';

/** Publish anyway: records the override for this version's current code (App tests). */
const overrideTests = (appId, versionId) =>
  fetch(`${config.apiUrl}/code-mode-source/${appId}/versions/${versionId}/tests/override`, {
    method: 'POST',
    credentials: 'include',
    headers: { ...authHeader(), 'Content-Type': 'application/json' },
    body: '{}',
  }).then((response) => {
    if (!response.ok) throw new Error('Publish anyway is not allowed');
  });

const ReleaseVersionButton = function DeployVersionButton({ version = null, variant = 'default', darkMode = false }) {
  const { moduleId } = useModuleContext();
  const [isReleasing, setIsReleasing] = useState(false);
  const [showConfirmation, setShowConfirmation] = useState(false);
  const [testsBlock, setTestsBlock] = useState(null);
  const getCanPromoteAndRelease = useStore((state) => state.getCanPromoteAndRelease);
  const { isReleaseVersionEnabled } = getCanPromoteAndRelease();
  const { isVersionReleased, updateReleasedVersionId, appId, versionToBeReleased, name, releasedVersionId } = useStore(
    (state) => ({
      releasedVersionId: state.releasedVersionId,
      isVersionReleased: version
        ? state.releasedVersionId === version.id
        : state.releasedVersionId === state.selectedVersion?.id,
      name: version?.name || state?.selectedVersion?.name,
      isEditorFreezed: state.isEditorFreezed,
      updateReleasedVersionId: state.updateReleasedVersionId,
      appId: state.appStore.modules[moduleId]?.app?.appId ?? state.appId,
      versionToBeReleased: version?.id || state.currentVersionId,
      // selectedVersionId: state.selectedVersion.id,
    }),
    shallow
  );
  const { t } = useTranslation();

  const releaseVersion = () => {
    setIsReleasing(true);
    appsService
      .releaseVersion(appId, versionToBeReleased, releasedVersionId ?? '')
      .then(() => {
        toast(`Version ${name} released`, {
          icon: '🚀',
        });

        updateReleasedVersionId(versionToBeReleased);

        setIsReleasing(false);
        setShowConfirmation(false);
      })
      .catch((error) => {
        // Someone released another version while this confirmation was open: show it what it would replace now,
        // rather than replacing that release unseen.
        if (error?.statusCode === 409) {
          setIsReleasing(false);
          toast.error(error.error);
          appsService
            .getApp(appId)
            .then((app) => updateReleasedVersionId(app?.current_version_id ?? null))
            .catch(() => {});
          return;
        }
        const rawError = error?.error || error?.message;
        const errorMessage =
          typeof rawError === 'object'
            ? rawError.error
            : rawError || `${name} could not be released. Please try again!`;
        const errorDetails = typeof rawError === 'object' ? rawError.details : errorMessage;
        if (rawError?.code === TESTS_BLOCK_RELEASE) {
          setTestsBlock(rawError);
          setIsReleasing(false);
          setShowConfirmation(false);
          return;
        }
        if (rawError?.code === NESTED_WORKFLOW_PINS_BLOCKED) {
          useVersionManagerStore.getState().setPinsBlocked(rawError);
        } else {
          toast.error(errorMessage);
        }
        setIsReleasing(false);
        setShowConfirmation(false);
        try {
          useStore.getState().debugger.log({
            logLevel: 'error',
            type: 'component',
            key: 'Release Failed',
            message: errorMessage,
            description: errorDetails || errorMessage,
            error: { message: errorMessage, description: errorDetails || errorMessage },
            errorTarget: 'Version',
            timestamp: new Date().toISOString(),
          });
        } catch (_) {
          // debugger may not be available
        }
      });
  };

  const onReleaseButtonClick = (e) => {
    if (e) e.stopPropagation();
    setShowConfirmation(true);
  };

  useVersionActionRequest(
    'release',
    versionToBeReleased,
    () => !isVersionReleased && isReleaseVersionEnabled && setShowConfirmation(true)
  );

  const onReleaseConfirm = () => {
    releaseVersion();
  };

  const publishAnyway = () => {
    setIsReleasing(true);
    overrideTests(appId, versionToBeReleased)
      .then(() => {
        setTestsBlock(null);
        releaseVersion();
      })
      .catch((error) => {
        setIsReleasing(false);
        toast.error(error.message);
      });
  };

  const testsDialog = (
    <ConfirmDialog
      show={!!testsBlock}
      title="Tests are failing"
      message={
        <div data-cy="release-tests-blocked">
          <p>{testsBlock?.message}</p>
          {testsBlock?.failing?.length > 0 && (
            <ul className="tw-max-h-40 tw-overflow-auto tw-pl-4">
              {testsBlock.failing.slice(0, 20).map((name) => (
                <li key={name}>{name}</li>
              ))}
            </ul>
          )}
          <p className="tw-text-[var(--text-placeholder)]">
            See them in the Debugger&apos;s Tests tab.
            {testsBlock?.overridable && ' Publish anyway is recorded with your name.'}
          </p>
        </div>
      }
      confirmButtonText={testsBlock?.overridable ? 'Publish anyway' : 'OK'}
      confirmButtonLoading={isReleasing}
      onConfirm={testsBlock?.overridable ? publishAnyway : () => setTestsBlock(null)}
      onCancel={() => setTestsBlock(null)}
      darkMode={darkMode}
    />
  );

  // Inline variant for dropdown
  if (variant === 'inline') {
    return (
      <>
        {/* Rendered inside the version row: keep the dialog's clicks from reselecting the row and
            closing the menu (and with it this dialog). */}
        <span onClick={(event) => event.stopPropagation()}>
          {testsDialog}
          <ReleaseConfirmation
            show={showConfirmation}
            onClose={() => setShowConfirmation(false)}
            onConfirm={onReleaseConfirm}
          />
        </span>
        <ToolTip
          message={
            !isReleaseVersionEnabled
              ? "You don't have access to release application. Contact admin to know more."
              : 'Release this version'
          }
          placement="left"
          width="280px"
        >
          <span>
            <button
              className={cx('btn btn-sm version-action-btn', { 'dark-theme theme-dark': darkMode })}
              disabled={isVersionReleased || !isReleaseVersionEnabled || isReleasing}
              onClick={onReleaseButtonClick}
              data-cy="release-version-button"
            >
              {isReleasing ? 'Releasing...' : 'Release'}
            </button>
          </span>
        </ToolTip>
      </>
    );
  }

  // Default variant (header button)
  return (
    <>
      {testsDialog}
      <ReleaseConfirmation
        show={showConfirmation}
        onClose={() => setShowConfirmation(false)}
        onConfirm={onReleaseConfirm}
      />
      <div>
        <ToolTip
          message="You don't have access to release application. Contact admin to know more."
          placement="bottom"
          show={!isReleaseVersionEnabled}
          width="280px"
        >
          <Button
            variant="secondary"
            data-cy={`button-release`}
            className={cx('tw-text-text-default', {
              'released-button': isVersionReleased,
            })}
            isLoading={isReleasing}
            disabled={isVersionReleased || !isReleaseVersionEnabled}
            onClick={onReleaseButtonClick}
          >
            <Globe width="16" height="16" className="tw-text-icon-accent" />
            {isVersionReleased ? 'Released' : <>{t('editor.release', 'Release')}</>}
          </Button>
        </ToolTip>
      </div>
    </>
  );
};

export default ReleaseVersionButton;
