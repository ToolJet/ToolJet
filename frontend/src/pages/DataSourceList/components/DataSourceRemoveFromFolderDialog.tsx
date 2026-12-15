import React from 'react';
import { useRemoveDataSourceFromFolder } from '@/_services/globalDatasource.mutations';
import { useDataSourcesDashboardStore } from '@/_stores/dataSourcesDashboardStore';
import ActionDialog from '@/pages/AppsDashboard/components/ActionDialog';
import type { IDataSourceRemoveTarget } from '@/_stores/types/dataSourcesDashboardStore';

import DataSourceToMoveCard from './DataSourceToMoveCard';

interface DataSourceRemoveFlowProps {
  target: IDataSourceRemoveTarget;
  onClose: () => void;
}

function DataSourceRemoveFlow({ target, onClose }: DataSourceRemoveFlowProps) {
  const { mutate: removeFromFolder, isPending: isRemoving } = useRemoveDataSourceFromFolder();

  return (
    <ActionDialog
      open
      title="Remove from folder"
      classes={{ dialogContent: 'tw-max-w-[400px]' }}
      cancelBtnProps={{ 'data-cy': 'cancel-button', disabled: isRemoving, onClick: onClose }}
      handleOpenChange={(isOpen) => {
        if (!isOpen && !isRemoving) onClose();
      }}
      submitActions={[
        {
          label: 'Remove from folder',
          isLoading: isRemoving,
          disabled: isRemoving,
          onClick: () =>
            removeFromFolder({ dataSourceId: target.id, folderId: target.folderId }, { onSuccess: onClose }),
          'data-cy': 'remove-from-folder-button',
        },
      ]}
    >
      <div className="tw-flex tw-flex-col tw-gap-4">
        <DataSourceToMoveCard name={target.name} folderName={target.folderName} />
        <p data-cy="modal-message" className="tw-mb-0 tw-font-body-default tw-text-text-placeholder">
          Datasources will move out of their folders and will be added as stray datasources. They won’t be deleted.
        </p>
      </div>
    </ActionDialog>
  );
}

// Lives at page level, not in the row: a refetch can unmount the row that opened it.
export default function DataSourceRemoveFromFolderDialog() {
  const target = useDataSourcesDashboardStore((state) => state.dataSourceRemoveTarget);
  const setTarget = useDataSourcesDashboardStore((state) => state.setDataSourceRemoveTarget);
  const close = React.useCallback(() => setTarget(null), [setTarget]);

  return target ? <DataSourceRemoveFlow key={target.id} target={target} onClose={close} /> : null;
}
