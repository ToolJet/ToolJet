import React, { useLayoutEffect } from 'react';

import { useDataSourcesDashboardStore } from '@/_stores/dataSourcesDashboardStore';

import DataSourceDeleteDialog from './components/DataSourceDeleteDialog';
import DataSourceMoveDialog from './components/DataSourceMoveDialog';
import DataSourceRemoveFromFolderDialog from './components/DataSourceRemoveFromFolderDialog';
import FolderActionsDialog from './components/FolderActionsDialog';

// Every dialog the list page opens from a row menu or the header; each is driven by the dashboard store.
export default function Dialogs({ branchId, search }: { branchId: string | null; search: string }) {
  const isFolderDialogOpen = useDataSourcesDashboardStore((state) => Boolean(state.folderDialogState.type));

  useLayoutEffect(() => {
    return () => {
      const { resetFolderDialogState, setDataSourceMoveTarget, setDataSourceRemoveTarget } =
        useDataSourcesDashboardStore.getState();
      resetFolderDialogState();
      setDataSourceMoveTarget(null);
      setDataSourceRemoveTarget(null);
    };
  }, [branchId, search]);

  // The delete flow may switch branches via its own modal. It validates that transition itself.
  useLayoutEffect(() => {
    return () => useDataSourcesDashboardStore.getState().setDataSourceDeleteTarget(null);
  }, [search]);

  return (
    <>
      {isFolderDialogOpen && <FolderActionsDialog open={isFolderDialogOpen} />}
      <DataSourceDeleteDialog />
      <DataSourceMoveDialog />
      <DataSourceRemoveFromFolderDialog />
    </>
  );
}
