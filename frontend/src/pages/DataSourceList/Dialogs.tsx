import React from 'react';

import { useDataSourcesDashboardStore } from '@/_stores/dataSourcesDashboardStore';

import DataSourceDeleteDialog from './components/DataSourceDeleteDialog';
import DataSourceMoveDialog from './components/DataSourceMoveDialog';
import DataSourceRemoveFromFolderDialog from './components/DataSourceRemoveFromFolderDialog';
import FolderActionsDialog from './components/FolderActionsDialog';

// Every dialog the list page opens from a row menu or the header; each is driven by the dashboard store.
export default function Dialogs() {
  const isFolderDialogOpen = useDataSourcesDashboardStore((state) => Boolean(state.folderDialogState.type));

  return (
    <>
      {isFolderDialogOpen && <FolderActionsDialog open={isFolderDialogOpen} />}
      <DataSourceDeleteDialog />
      <DataSourceMoveDialog />
      <DataSourceRemoveFromFolderDialog />
    </>
  );
}
