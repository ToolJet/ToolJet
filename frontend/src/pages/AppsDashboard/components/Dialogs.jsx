import React from 'react';

import { useAppsStore } from '@/_stores/appsStore';
import { WorkspaceSwitchBranchModal } from '@/_ui/WorkspaceBranchDropdown/SwitchBranchModal';
import { useAppTypeLimit } from '../hooks/useAppTypeLimit';

import PermissionDeniedDialog from './PermissionDeniedDialog';
import ImportAppFromGit from './ImportAppFromGit';
import AppCRUDActionDialog from './AppCRUDActionDialog';
import FolderActionsDialog from './FolderActionsDialog';
import TemplateLibraryModal from '@/HomePage/TemplateLibraryModal';
import ChangeIconDialog from './ChangeIconDialog';
import BuildWithAIDialog from './BuildWithAIDialog';
import ExportAppDialog from '@/pages/components/ExportAppDialog';
import ModuleDependenciesDrawer from './ModuleDependenciesDrawer';

export default function Dialogs({
  appType,
  isBranchLocked,
  hasCreatePermission,
  showInsufficentPermissionModalstate,
  handleClosePermissionDeniedModal,
}) {
  // Read here, not in the dialog, so the limit is already loaded when the dialog opens.
  const limit = useAppTypeLimit(appType);

  const appDialogState = useAppsStore((state) => state.appDialogState);
  const setAppDialogState = useAppsStore((state) => state.setAppDialogState);
  const resetAppDialogState = useAppsStore((state) => state.resetAppDialogState);

  const folderDialogState = useAppsStore((state) => state.folderDialogState);
  const setFolderDialogState = useAppsStore((state) => state.setFolderDialogState);

  const switchBranchModal = useAppsStore((state) => state.switchBranchModal);
  const toggleSwitchBranchModal = useAppsStore((state) => state.toggleSwitchBranchModal);

  const handleOpenCreateAppFromTemplateDialog = (templateToCreate) => {
    const payload = { type: 'create-from-template', appDetails: templateToCreate };

    if (isBranchLocked) {
      toggleSwitchBranchModal({
        open: true,
        postSwitchActionDetails: payload,
      });
      return;
    }

    setAppDialogState(payload);
  };

  const handleCloseSwitchBranchModal = () =>
    toggleSwitchBranchModal({ open: false, postSwitchActionDetails: null, postSwitchFolderDialog: null });

  const handleOnBranchSwitch = () => {
    const { postSwitchActionDetails, postSwitchFolderDialog } = switchBranchModal;

    handleCloseSwitchBranchModal();
    if (postSwitchFolderDialog) {
      setFolderDialogState(postSwitchFolderDialog);
      return;
    }
    setAppDialogState(postSwitchActionDetails);
  };

  const isExportAppDialogOpen = appDialogState.type === 'export';
  const isChangeIconDialogOpen = appDialogState.type === 'change-icon';
  const isImportFromGitDialogOpen = appDialogState.type === 'import-from-git';
  const isChooseFromTemplateDialogOpen = appDialogState.type === 'choose-from-template';

  const isBuildWithAIDialogOpen = appDialogState.type === 'build-with-ai';
  const isDependenciesDrawerOpen = appType === 'module' && appDialogState.type === 'view-dependencies';
  // Listed explicitly so a new dialog type never opens this one by default.
  const isAppCRUDDialogOpen = [
    'create',
    'create-from-template',
    'rename',
    'duplicate',
    'delete',
    'import',
    'import-anyway',
  ].includes(appDialogState.type);

  const isFolderActionDialogOpen = Boolean(folderDialogState.type);
  const darkMode = localStorage.getItem('darkMode') === 'true';

  return (
    <>
      {isChangeIconDialogOpen && (
        <ChangeIconDialog
          appType={appType}
          open={isChangeIconDialogOpen}
          onClose={resetAppDialogState}
          appDetails={appDialogState.appDetails}
        />
      )}

      {isBuildWithAIDialogOpen && (
        <BuildWithAIDialog appType={appType} open={isBuildWithAIDialogOpen} onClose={resetAppDialogState} />
      )}

      {isAppCRUDDialogOpen && <AppCRUDActionDialog open={isAppCRUDDialogOpen} defaultAppType={appType} limit={limit} />}

      {isExportAppDialogOpen && (
        <ExportAppDialog
          appType={appType}
          open={isExportAppDialogOpen}
          onClose={resetAppDialogState}
          appDetails={appDialogState.appDetails}
        />
      )}

      {isDependenciesDrawerOpen && (
        <ModuleDependenciesDrawer moduleDetails={appDialogState.appDetails} onClose={resetAppDialogState} />
      )}

      {isFolderActionDialogOpen && <FolderActionsDialog open={isFolderActionDialogOpen} defaultAppType={appType} />}

      {showInsufficentPermissionModalstate && (
        <PermissionDeniedDialog open={showInsufficentPermissionModalstate} onClose={handleClosePermissionDeniedModal} />
      )}

      <WorkspaceSwitchBranchModal
        show={switchBranchModal?.open ?? false}
        onBranchSwitch={handleOnBranchSwitch}
        onClose={handleCloseSwitchBranchModal}
      />

      {isImportFromGitDialogOpen && (
        <ImportAppFromGit open={isImportFromGitDialogOpen} handleClose={resetAppDialogState} />
      )}

      {isChooseFromTemplateDialogOpen && (
        <TemplateLibraryModal
          darkMode={darkMode}
          show={isChooseFromTemplateDialogOpen}
          onCloseButtonClick={resetAppDialogState}
          openCreateAppFromTemplateModal={handleOpenCreateAppFromTemplateDialog}
          appCreationDisabled={!hasCreatePermission}
        />
      )}
    </>
  );
}
