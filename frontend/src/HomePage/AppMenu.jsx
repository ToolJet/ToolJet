import React from 'react';
import OverlayTrigger from 'react-bootstrap/OverlayTrigger';
import Popover from 'react-bootstrap/Popover';
import { useTranslation } from 'react-i18next';
import { useNavigate } from 'react-router-dom';
import { authenticationService } from '@/_services';
import { useWorkspaceBranchesStore } from '@/_stores/workspaceBranchesStore';
import { getFolderGroupPermissions } from './helper';
import { canEditModule } from '@/modules/Modules/helpers/modulePermissions';
import { fetchEdition } from '@/modules/common/helpers/utils';
import { getPrivateRoute } from '@/_helpers/routes';

export const AppMenu = function AppMenu({
  appId,
  appUserId,
  deleteApp,
  exportApp,
  saveAsTemplate,
  canCreateApp,
  canDeleteApp,
  canUpdateApp,
  onMenuOpen,
  openAppActionModal,
  darkMode,
  currentFolder,
  popoverVisible,
  setMenuOpen,
  appType,
  ownedFolders,
  isUnsynced,
  isReleased = false,
}) {
  const { t } = useTranslation();
  const navigate = useNavigate();

  const currentSession = authenticationService.currentSessionValue;
  const currentUserId = currentSession?.current_user?.id;

  const { orgGitConfig, currentBranch, isInitialized } = useWorkspaceBranchesStore();
  const isBranchingEnabled =
    isInitialized && orgGitConfig && (orgGitConfig?.is_branching_enabled || orgGitConfig?.isBranchingEnabled);
  const isDefaultBranch = currentBranch?.is_default || currentBranch?.isDefault;
  // Unsynced apps are always mutable, even on master
  const isWorkspaceBranchLocked = !!(isBranchingEnabled && isDefaultBranch) && !isUnsynced;

  // ─── Ownership ────────────────────────────────────────────────────────────────
  const isAppOwner = !!(appUserId && currentUserId && appUserId === currentUserId);

  // ─── App-level edit access ────────────────────────────────────────────────────
  // Backend resolves folder-derived permissions into editable_apps_id/editable_workflows_id,
  // so canEditApp already covers apps/workflows in folders owned by or explicitly shared
  // with the user. Workflows and modules each have their own permission surface, separate
  // from apps — modules delegate to canEditModule so this stays in sync with HomePage's
  // canUserPerform and the module editor's own read-only gate.
  const canEditApp =
    appType === 'workflow'
      ? currentSession?.workflow_group_permissions?.is_all_editable ||
        currentSession?.workflow_group_permissions?.editable_workflows_id?.includes(appId)
      : appType === 'module'
        ? canEditModule(currentSession, appId, appUserId)
        : currentSession?.app_group_permissions?.is_all_editable ||
          currentSession?.app_group_permissions?.editable_apps_id?.includes(appId);

  const canModifyApp = canEditApp || isAppOwner;

  const folderGroupPermissions = getFolderGroupPermissions(currentSession, appType);

  const canEditAnyFolderViaGroup =
    folderGroupPermissions?.is_all_editable || folderGroupPermissions?.editable_folders_id?.length > 0;

  // canAddAppToFolder: user can modify the app AND has at least one folder available in the dropdown.
  const hasOwnedFolders = isAppOwner && Array.isArray(ownedFolders) && ownedFolders.length > 0;

  const canAddAppToFolder =
    !isWorkspaceBranchLocked &&
    canModifyApp &&
    (currentSession?.admin || currentSession?.super_admin || canEditAnyFolderViaGroup || hasOwnedFolders);

  // canRemoveFromFolder: only when inside a specific folder AND user has folder-edit access.
  const canRemoveFromFolder =
    !isWorkspaceBranchLocked &&
    !!currentFolder?.id &&
    canModifyApp &&
    (currentSession?.admin ||
      currentSession?.super_admin ||
      folderGroupPermissions?.is_all_editable ||
      folderGroupPermissions?.editable_folders_id?.includes(currentFolder.id) ||
      currentFolder?.created_by === currentUserId);

  const edition = fetchEdition();
  const canViewUsageAnalytics =
    !!currentSession?.admin && (edition === 'ee' || edition === 'cloud') && appType === 'front-end' && isReleased;

  const Field = ({ text, onClick, customClass }) => {
    const closeMenu = () => {
      document.body.click();
      onClick();
    };
    return (
      <div className={`field mb-3${customClass ? ` ${customClass}` : ''}`}>
        <span
          role="button"
          onClick={() => {
            closeMenu();
          }}
          data-cy={`${text.toLowerCase().replace(/\s+/g, '-')}-card-option`}
        >
          {text}
        </span>
      </div>
    );
  };

  return (
    <OverlayTrigger
      trigger="click"
      placement="top-start"
      rootClose
      onToggle={onMenuOpen}
      onExit={() => setMenuOpen(false)}
      show={popoverVisible}
      container={document.getElementsByClassName('home-page-content')[0]}
      overlay={
        <div>
          <Popover id="popover-app-menu" className={darkMode && 'dark-theme'} placement="bottom">
            <Popover.Body bsPrefix="popover-body">
              <div data-cy="card-options">
                {canUpdateApp && (
                  <Field
                    text={t(
                      'homePage.appCard.renameApp',
                      appType === 'workflow' ? 'Rename workflow' : appType === 'module' ? 'Rename module' : 'Rename app'
                    )}
                    onClick={() => openAppActionModal('rename-app')}
                  />
                )}
                {canUpdateApp && (
                  <Field
                    text={t('homePage.appCard.changeIcon', 'Change Icon')}
                    onClick={() => openAppActionModal('change-icon')}
                  />
                )}
                {canAddAppToFolder && (
                  <Field
                    text={t('homePage.appCard.addToFolder', 'Add to folder')}
                    onClick={() => openAppActionModal('add-to-folder')}
                  />
                )}
                {canRemoveFromFolder && (
                  <Field
                    text={t('homePage.appCard.removeFromFolder', 'Remove from folder')}
                    onClick={() => openAppActionModal('remove-app-from-folder')}
                  />
                )}
                {canViewUsageAnalytics && (
                  <Field
                    text={t('homePage.appCard.viewUsageAnalytics', 'View analytics')}
                    onClick={() => navigate(getPrivateRoute('usage_analytics_app', { appId }))}
                  />
                )}
                {canUpdateApp && canCreateApp && appType !== 'workflow' && (
                  <>
                    <Field
                      text={
                        appType === 'workflow' ? 'Clone workflow' : appType === 'module' ? 'Clone module' : 'Clone app'
                      }
                      onClick={() => openAppActionModal('clone-app')}
                    />
                    <Field text={appType === 'module' ? 'Export module' : 'Export app'} onClick={exportApp} />
                    {appType === 'front-end' && saveAsTemplate && (
                      <Field text={t('homePage.appCard.saveAsTemplate', 'Save as template')} onClick={saveAsTemplate} />
                    )}
                  </>
                )}
                {canUpdateApp && canCreateApp && appType === 'workflow' && (
                  <>
                    <Field text={'Export workflow'} onClick={exportApp} />
                  </>
                )}
                {canDeleteApp && (
                  <Field
                    text={
                      appType === 'workflow'
                        ? t('homePage.appCard.deleteWorkflow', 'Delete workflow')
                        : appType === 'front-end'
                          ? t('homePage.appCard.deleteApp', 'Delete app')
                          : 'Delete module'
                    }
                    customClass="field__danger"
                    onClick={deleteApp}
                  />
                )}
              </div>
            </Popover.Body>
          </Popover>
        </div>
      }
    >
      <div className={'cursor-pointer menu-ico menu-icon--trigger'} data-cy={`app-card-menu-icon`}>
        <svg width="28" height="28" viewBox="0 0 28 28" fill="none" xmlns="http://www.w3.org/2000/svg">
          <path
            fillRule="evenodd"
            clipRule="evenodd"
            d="M12.8335 9.91667C12.8335 9.27233 13.3558 8.75 14.0002 8.75C14.6445 8.75 15.1668 9.27233 15.1668 9.91667C15.1668 10.561 14.6445 11.0833 14.0002 11.0833C13.3558 11.0833 12.8335 10.561 12.8335 9.91667ZM12.8335 14C12.8335 13.3557 13.3558 12.8333 14.0002 12.8333C14.6445 12.8333 15.1668 13.3557 15.1668 14C15.1668 14.6443 14.6445 15.1667 14.0002 15.1667C13.3558 15.1667 12.8335 14.6443 12.8335 14ZM12.8335 18.0833C12.8335 17.439 13.3558 16.9167 14.0002 16.9167C14.6445 16.9167 15.1668 17.439 15.1668 18.0833C15.1668 18.7277 14.6445 19.25 14.0002 19.25C13.3558 19.25 12.8335 18.7277 12.8335 18.0833Z"
            fill="#11181C"
          />
        </svg>
      </div>
    </OverlayTrigger>
  );
};
