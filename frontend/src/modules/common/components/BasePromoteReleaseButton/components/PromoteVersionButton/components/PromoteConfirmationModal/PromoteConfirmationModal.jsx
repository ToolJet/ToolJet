import React, { useState, useEffect, useCallback, useMemo, useRef } from 'react';
import Modal from 'react-bootstrap/Modal';
import { capitalize } from 'lodash';
import { useTranslation } from 'react-i18next';
import { ButtonSolid } from '@/_ui/AppButton/AppButton';
import { gitSyncService, authenticationService, tooljetDatabaseService, appVersionService } from '@/_services';
import { getPrivateRoute } from '@/_helpers/routes';
import {
  missingTablesFrom,
  missingTablesHelp,
  promoteErrorMessage,
  promoteWithAppOneUp,
  tableCycles,
  formatList,
} from './missingTables';
import { toast } from 'react-hot-toast';
import ArrowRight from '@/_ui/Icon/solidIcons/ArrowRight';
import '@/_styles/versions.scss';
import { shallow } from 'zustand/shallow';
import useStore from '@/AppBuilder/_stores/store';
import { useModuleContext } from '@/AppBuilder/_contexts/ModuleContext';
import PromoteConfirmationExtras from './PromoteConfirmationExtras';
import { ReleaseScanGate } from '@/AppBuilder/_helpers/codeModeHooks';
import { NESTED_WORKFLOW_PINS_BLOCKED } from '@/AppBuilder/Header/NestedWorkflowPinsBlockedDialog';
import { useVersionManagerStore } from '@/_stores/versionManagerStore';

const PromoteConfirmationModal = React.memo(({ data, onClose, editingVersion }) => {
  const { moduleId } = useModuleContext();
  const [promotingEnvironment, setPromotingEnvironment] = useState(false);
  const [missingTables, setMissingTables] = useState(null);
  const [modulesToPromote, setModulesToPromote] = useState([]);
  const [blockedModules, setBlockedModules] = useState([]);
  const cycles = useMemo(
    () => tableCycles([...modulesToPromote.flatMap((module) => module.tables ?? []), ...(missingTables ?? [])]),
    [modulesToPromote, missingTables]
  );
  const [tablePromoteError, setTablePromoteError] = useState(null);
  // Which panel button ('tables' or 'modules') is promoting on its own, without the app.
  const [promotingOnly, setPromotingOnly] = useState(null);
  // Tables and modules this dialog already promoted, so a failed app step says they are in the target without the app.
  const [promotedTables, setPromotedTables] = useState(null);
  const [promotedModules, setPromotedModules] = useState(false);
  // Why the app step failed, kept in the dialog: a toast is gone before it is read.
  const [promoteError, setPromoteError] = useState(null);
  // A Code mode app's security result holds the promotion (ReleaseScanGate): checked before anything moves.
  const [scanLocked, setScanLocked] = useState(false);
  // A review still waiting on this version holds the promotion (PromoteConfirmationExtras says why).
  const [promoteLocked, setPromoteLocked] = useState(false);
  const darkMode = localStorage.getItem('darkMode') === 'true' || false;
  const currentVersionId = useStore((state) => state.currentVersionId);
  const [showModal, setShow] = useState(data);
  const { t } = useTranslation();
  const { current_organization_id } = authenticationService.currentSessionValue;

  const { promoteAppVersionAction, selectedVersion, creationMode, versions, appId, releasedVersionId } = useStore(
    (state) => ({
      // The workflow editor keeps its app under the workflow slot.
      appId: state.appStore.modules[moduleId].app.appId || state.appStore.modules.workflow?.app?.appId,
      releasedVersionId: state.releasedVersionId,
      promoteAppVersionAction: state.promoteAppVersionAction,
      selectedVersion: state.selectedVersion,
      creationMode: state.appStore.modules[moduleId].app.creationMode,
      versions: state.developmentVersions || [],
    }),
    shallow
  );

  // Use editingVersion if provided, otherwise fall back to currentVersionId
  const versionIdToPromote = editingVersion || currentVersionId;

  // Find the version object to display the correct name
  const versionToPromote = versions.find((v) => v.id === versionIdToPromote) || selectedVersion;

  useEffect(() => {
    setShow(data);
  }, [data]);

  // Ask what the promote takes along (the tables the next environment is missing, and the modules the app embeds)
  // as the dialog opens, so it offers "Promote tables and app" from the start instead of after a failed first
  // click. Refetched after a step fails: what already moved is gone from the answer.
  const latestPlanKey = useRef(null);
  latestPlanKey.current = `${appId}:${versionIdToPromote}`;
  const loadPromotePlan = useCallback(() => {
    if (!appId || !versionIdToPromote) return Promise.resolve();
    const requestKey = `${appId}:${versionIdToPromote}`;
    return appVersionService
      .getMissingTablesForPromote(appId, versionIdToPromote)
      .then((response) => {
        // A slower answer for a version the dialog has moved off must not replace the current one's plan.
        if (requestKey !== latestPlanKey.current) return;
        setMissingTables(response?.tables?.length ? response.tables : null);
        setModulesToPromote(response?.modules ?? []);
        setBlockedModules(response?.blocked_modules ?? []);
      })
      .catch(() => undefined); // The promote itself still checks and reports what is missing.
  }, [appId, versionIdToPromote]);

  useEffect(() => {
    if (!data) return;
    loadPromotePlan();
  }, [data, loadPromotePlan]);

  // A full-screen view opened from this dialog needs the focus and the Escape key.
  const overlayOpen = useStore((state) => state.isEditorOverlayOpen);

  const busy = promotingEnvironment || promotingOnly !== null;

  const handleClose = useCallback(() => {
    if (busy) return;
    onClose();
    setShow(false);
  }, [busy, onClose]);

  const handleConfirm = () => {
    setPromotingEnvironment(true);
    setPromoteError(null);

    promoteAppVersionAction(
      versionIdToPromote,
      async (response) => {
        toast.success(`${versionToPromote.name} has been promoted to ${data.target.name}!`);
        setPromotingEnvironment(false);
        onClose();

        {
          /* Can clean when autoCommit is removed completely */
        }
        // if (
        //   data?.current?.name == 'development' &&
        //   (creationMode !== 'GIT' || (creationMode === 'GIT' && allowAppEdit))
        // ) {
        //   try {
        //     const gitData = await gitSyncService.getAppConfig(current_organization_id, versionToPromote?.id);
        //     const appGit = gitData?.app_git;
        //     if (appGit && appGit?.org_git?.auto_commit) {
        //       const body = {
        //         gitAppName: appGit?.git_app_name,
        //         versionId: versionToPromote?.id,
        //         lastCommitMessage: ` ${versionToPromote.name} Version of app ${appGit?.git_app_name} promoted from development to staging`,
        //         gitVersionName: versionToPromote?.name,
        //         allowMasterPush: true,
        //       };
        //       await gitSyncService.gitPush(body, appGit?.id, versionToPromote?.id);
        //       toast.success('Changes committed successfully');
        //     }
        //   } catch (err) {
        //     const status = err?.statusCode;
        //     const error = err?.error;
        //     if (
        //       !(status === 404 && error === 'Git Configuration not found') &&
        //       !(error === 'No Git Provider is enabled for the workspace')
        //     ) {
        //       toast.error(error, {
        //         style: {
        //           width: 'auto',
        //           maxWidth: '339px',
        //         },
        //       });
        //     }
        //   }
        // }

        // setSelectedEnvironment(response);
        // set env id here-----> state update
        // appEnvironmentChanged(response, true);
        setPromotingEnvironment(false);
        onClose();
      },
      (error) => {
        const tables = missingTablesFrom(error);
        if (tables?.length) {
          // Shown in the dialog with a way through, not as a toast that is gone before it is read.
          setMissingTables(tables);
          setTablePromoteError(null);
          setPromotingEnvironment(false);
          return;
        }
        const { message: errorMessage, details: errorDetails } = promoteErrorMessage(
          error,
          `${versionToPromote.name} could not be promoted to ${data.target.name}. Please try again!`
        );
        const rawError = error?.error || error?.message;
        if (rawError?.code === NESTED_WORKFLOW_PINS_BLOCKED) {
          useVersionManagerStore.getState().setPinsBlocked(rawError);
          handleClose();
        } else {
          toast.error(errorMessage);
          setPromoteError(errorMessage);
        }
        useStore.getState().debugger.log({
          logLevel: 'error',
          type: 'component',
          key: 'Promote Failed',
          message: errorMessage,
          description: errorDetails || errorMessage,
          error: { message: errorMessage, description: errorDetails || errorMessage },
          errorTarget: 'Version',
          timestamp: new Date().toISOString(),
        });
        setPromotingEnvironment(false);
      },
      moduleId
    );
  };

  const promoteOnly = async (panel, plan) => {
    setPromotingOnly(panel);
    setTablePromoteError(null);
    const failed = await promoteWithAppOneUp(
      { promoteTable: tooljetDatabaseService.promoteTable, promoteVersion: appVersionService.promoteEnvironment },
      current_organization_id,
      plan,
      data?.current?.id
    );
    await loadPromotePlan();
    if (failed) setTablePromoteError(failed);
    setPromotingOnly(null);
  };

  const handlePromoteTables = () => promoteOnly('tables', { modules: [], tables: missingTables ?? [] });
  const handlePromoteModules = () => promoteOnly('modules', { modules: modulesToPromote, tables: [] });

  const handlePromoteTablesAndApp = async () => {
    setPromotingEnvironment(true);
    setPromoteError(null);
    setTablePromoteError(null);
    const failed = await promoteWithAppOneUp(
      { promoteTable: tooljetDatabaseService.promoteTable, promoteVersion: appVersionService.promoteEnvironment },
      current_organization_id,
      { modules: modulesToPromote, tables: missingTables ?? [] },
      data?.current?.id
    );
    if (failed) {
      setTablePromoteError(failed);
      setPromotingEnvironment(false);
      loadPromotePlan();
      return;
    }
    setPromotedTables([
      ...modulesToPromote.flatMap((module) => [module.name, ...(module.tables ?? []).map((table) => table.name)]),
      ...(missingTables ?? []).map((table) => table.name),
    ]);
    setPromotedModules(modulesToPromote.length > 0);
    setMissingTables(null);
    setModulesToPromote([]);
    handleConfirm();
  };

  const cycleErrors = cycles.map((names) => (
    <div className="promote-missing-tables__error" data-cy="promote-table-cycle" key={names.join()}>
      {formatList(names)} reference each other, so they can&apos;t be promoted in any order.
    </div>
  ));
  const stepError = tablePromoteError && (
    <div className="promote-missing-tables__error" data-cy="promote-table-error">
      Couldn&apos;t promote {tablePromoteError.name}: {tablePromoteError.reason}
    </div>
  );
  const promotesModules = modulesToPromote.length > 0;
  const promotesTables = missingTables?.length > 0 || modulesToPromote.some((module) => module.tables?.length);
  const promotesWithApp = promotesModules || promotesTables;
  const promoteLabel = (() => {
    // Kept short so the footer fits it beside Cancel.
    if (promotesModules) return 'Promote modules & app';
    if (promotesTables) return 'Promote tables and app';
    return promoteError ? 'Try again' : 'Promote';
  })();

  if (!versionToPromote) return null;

  return (
    <Modal
      show={showModal}
      onHide={handleClose}
      enforceFocus={!overlayOpen}
      keyboard={!overlayOpen}
      size="sm"
      animation={false}
      centered={true}
      contentClassName={`promote-confirm-dialogue-modal ${darkMode ? 'dark-theme' : ''}`}
    >
      <Modal.Header>
        <Modal.Title className={`confirmation-header ${darkMode ? 'dark-theme' : ''}`} data-cy="modal-title">
          Promote {versionToPromote.name}
        </Modal.Title>
        <svg
          onClick={handleClose}
          className="cursor-pointer"
          width="33"
          height="33"
          viewBox="0 0 33 33"
          fill="none"
          xmlns="http://www.w3.org/2000/svg"
          data-cy="close-button"
        >
          <path
            fillRule="evenodd"
            clipRule="evenodd"
            d="M11.5996 11.6201C11.8599 11.3597 12.282 11.3597 12.5424 11.6201L16.071 15.1487L19.5996 11.6201C19.8599 11.3597 20.282 11.3597 20.5424 11.6201C20.8027 11.8804 20.8027 12.3025 20.5424 12.5629L17.0138 16.0915L20.5424 19.6201C20.8027 19.8804 20.8027 20.3025 20.5424 20.5629C20.282 20.8232 19.8599 20.8232 19.5996 20.5629L16.071 17.0343L12.5424 20.5629C12.282 20.8232 11.8599 20.8232 11.5996 20.5629C11.3392 20.3025 11.3392 19.8804 11.5996 19.6201L15.1282 16.0915L11.5996 12.5629C11.3392 12.3025 11.3392 11.8804 11.5996 11.6201Z"
            fill={`var(--slate12)`}
          />
        </svg>
      </Modal.Header>

      <Modal.Body className="env-confirm-dialogue-body">
        <div className={`change-info ${darkMode ? 'theme-dark' : ''}`}>
          <div className="section">
            <div className="label" data-cy="from-label">
              FROM
            </div>
            <div className="env-name" data-cy="current-env-name">
              {capitalize(data?.current?.name)}
            </div>
          </div>
          <div className="arrow-container">
            <svg width="6" height="10" viewBox="0 0 6 10" fill="none" xmlns="http://www.w3.org/2000/svg">
              <path
                fillRule="evenodd"
                clipRule="evenodd"
                d="M0.942841 0.344988C0.673302 0.560619 0.629601 0.953927 0.845232 1.22347L3.86622 4.9997L0.845232 8.77593C0.629601 9.04547 0.673301 9.43878 0.94284 9.65441C1.21238 9.87004 1.60569 9.82634 1.82132 9.5568L5.15465 5.39013C5.33726 5.16187 5.33726 4.83753 5.15465 4.60926L1.82132 0.442596C1.60569 0.173058 1.21238 0.129357 0.942841 0.344988Z"
                fill="#11181C"
              />
            </svg>
          </div>
          <div className="section">
            <div className="label" data-cy="to-label">
              TO
            </div>
            <div className="env-name" data-cy="target-env-name">
              {capitalize(data?.target?.name)}
            </div>
          </div>
        </div>
        {data?.current?.name === 'development' && (
          <div className="env-change-info" data-cy="env-change-info-text">
            {/* You won&apos;t be able to edit this version after promotion. Are you sure you want to continue? */}
            This version will be pushed to Staging. Are you sure you are done editing the current version?
          </div>
        )}
        <PromoteConfirmationExtras
          show={!!showModal}
          appId={appId}
          versionId={versionIdToPromote}
          targetEnvironment={data?.target}
          releasedVersionId={releasedVersionId}
          onLockedChange={setPromoteLocked}
        />
        {blockedModules.length > 0 && (
          <div className="promote-missing-tables" role="alert" data-cy="promote-blocked-modules">
            <div className="promote-missing-tables__title">
              {blockedModules.length === 1
                ? "1 module can't be promoted"
                : `${blockedModules.length} modules can't be promoted`}
            </div>
            {blockedModules.map((module) => (
              <div
                className="promote-missing-tables__error"
                key={module.name}
                data-cy={`promote-blocked-module-${module.name}`}
              >
                <div className="promote-missing-tables__name">{module.name}</div>
                {module.reason}
              </div>
            ))}
          </div>
        )}
        {promotesModules && (
          <div className="promote-missing-tables" role="alert" data-cy="promote-modules">
            <div className="promote-missing-tables__title">
              {modulesToPromote.length === 1
                ? `1 module isn't in ${capitalize(data?.target?.name)} yet`
                : `${modulesToPromote.length} modules aren't in ${capitalize(data?.target?.name)} yet`}
            </div>
            <ul className="promote-missing-tables__list">
              {modulesToPromote.map((module) => (
                <li key={module.id} className="promote-missing-tables__row" data-cy={`promote-module-${module.name}`}>
                  <span className="promote-missing-tables__name">
                    {module.name} ({module.version_name})
                  </span>
                  {module.tables?.length > 0 && (
                    <span className="promote-missing-tables__hint">
                      Promotes {formatList(module.tables.map((table) => table.name))} first
                    </span>
                  )}
                </li>
              ))}
            </ul>
            <div className="promote-missing-tables__help">
              The app uses them there. Promoting the modules copies them to {capitalize(data?.target?.name)}, after the
              tables they read, and then promotes the app.
            </div>
            {!missingTables?.length && cycleErrors}
            {!missingTables?.length && stepError}
            <ButtonSolid
              variant="tertiary"
              size="sm"
              className="promote-missing-tables__action"
              onClick={handlePromoteModules}
              isLoading={promotingOnly === 'modules'}
              disabled={busy || cycles.length > 0}
              data-cy="promote-modules-button"
            >
              {modulesToPromote.length === 1 ? 'Promote module' : 'Promote modules'}
            </ButtonSolid>
          </div>
        )}
        {missingTables?.length > 0 && (
          <div className="promote-missing-tables" role="alert" data-cy="promote-missing-tables">
            <div className="promote-missing-tables__title">
              {missingTables.length === 1
                ? `1 ToolJet Database table isn't in ${capitalize(data?.target?.name)} yet`
                : `${missingTables.length} ToolJet Database tables aren't in ${capitalize(data?.target?.name)} yet`}
            </div>
            <ul className="promote-missing-tables__list" data-cy="promote-missing-table-names">
              {missingTables.map((table) => {
                const parents = missingTables.filter((listed) => (table.depends_on || []).includes(listed.id));
                const neededBy = missingTables.filter((listed) => (listed.depends_on || []).includes(table.id));
                return (
                  <li
                    key={table.id}
                    className="promote-missing-tables__row"
                    data-cy={`promote-missing-table-${table.name}`}
                  >
                    <span className="promote-missing-tables__name">{table.name}</span>
                    {parents.length > 0 && (
                      <span className="promote-missing-tables__hint">
                        Promotes {parents.map((parent) => parent.name).join(', ')} first
                      </span>
                    )}
                    {table.needed_by_app === false && neededBy.length > 0 && (
                      <span className="promote-missing-tables__hint">
                        Needed by {neededBy.map((dependent) => dependent.name).join(', ')}
                      </span>
                    )}
                  </li>
                );
              })}
            </ul>
            <div className="promote-missing-tables__help">
              {missingTablesHelp(missingTables)} Promoting the tables copies their structure to{' '}
              {capitalize(data?.target?.name)}, without any rows, and then promotes the app.{' '}
              <a href={getPrivateRoute('database')} target="_blank" rel="noreferrer" data-cy="open-tooljet-database">
                Open ToolJet Database
              </a>
            </div>
            {cycleErrors}
            {stepError}
            <ButtonSolid
              variant="tertiary"
              size="sm"
              className="promote-missing-tables__action"
              onClick={handlePromoteTables}
              isLoading={promotingOnly === 'tables'}
              disabled={busy || cycles.length > 0}
              data-cy="promote-tables-button"
            >
              {missingTables.length === 1 ? 'Promote table' : 'Promote tables'}
            </ButtonSolid>
          </div>
        )}
        {showModal && (
          <ReleaseScanGate
            appId={appId}
            versionId={versionIdToPromote}
            action="promote"
            onLockedChange={setScanLocked}
          />
        )}
        {promoteError && (
          <div className="promote-missing-tables" role="alert" data-cy="promote-app-error">
            <div className="promote-missing-tables__title">
              {promotedTables?.length
                ? `${promotedModules ? 'The modules and tables are' : 'The tables are'} in ${capitalize(data?.target?.name)}, but the app wasn't promoted`
                : `${versionToPromote.name} wasn't promoted`}
            </div>
            {promotedTables?.length > 0 && (
              <div className="promote-missing-tables__names" data-cy="promote-promoted-tables">
                Promoted: {promotedTables.join(', ')}
              </div>
            )}
            <div className="promote-missing-tables__error">{promoteError}</div>
          </div>
        )}
      </Modal.Body>
      <Modal.Footer className="mt-3 env-modal-footer">
        <ButtonSolid variant="tertiary" onClick={handleClose} data-cy="cancel-button">
          {t('globals.cancel', 'Cancel')}
        </ButtonSolid>
        <ButtonSolid
          variant="primary"
          onClick={promotesWithApp ? handlePromoteTablesAndApp : handleConfirm}
          isLoading={promotingEnvironment}
          disabled={busy || scanLocked || promoteLocked || cycles.length > 0 || blockedModules.length > 0}
          data-cy="promote-button"
        >
          {promoteLabel}
          <span style={{ marginTop: '2px' }}>
            <ArrowRight fill="#FDFDFE" width="22" />
          </span>
        </ButtonSolid>
      </Modal.Footer>
    </Modal>
  );
});

export default PromoteConfirmationModal;
