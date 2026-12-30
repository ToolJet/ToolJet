import React from 'react';

import { useDataSourcesDashboardStore } from '@/_stores/dataSourcesDashboardStore';
import { WorkspaceSwitchBranchModal } from '@/_ui/WorkspaceBranchDropdown/SwitchBranchModal';

import DataSourceDeleteDialog from './components/DataSourceDeleteDialog';
import DataSourceMoveDialog from './components/DataSourceMoveDialog';
import DataSourceRemoveFromFolderDialog from './components/DataSourceRemoveFromFolderDialog';
import FolderActionsDialog from './components/FolderActionsDialog';

// Every dialog the list page opens from a row menu or the header; each is driven by the dashboard store.
export default function Dialogs() {
  const isFolderDialogOpen = useDataSourcesDashboardStore((state) => Boolean(state.folderDialogState.type));
  const isSwitchBranchOpen = useDataSourcesDashboardStore((state) => state.switchBranchModal.open);
  const closeSwitchBranchModal = useDataSourcesDashboardStore((state) => state.closeSwitchBranchModal);
  const completeBranchSwitch = useDataSourcesDashboardStore((state) => state.completeBranchSwitch);

  return (
    <>
      {isFolderDialogOpen && <FolderActionsDialog open={isFolderDialogOpen} />}
      <DataSourceDeleteDialog />
      <DataSourceMoveDialog />
      <DataSourceRemoveFromFolderDialog />

      {isSwitchBranchOpen && (
        <WorkspaceSwitchBranchModal show onClose={closeSwitchBranchModal} onBranchSwitch={completeBranchSwitch} />
      )}
    </>
  );
}
