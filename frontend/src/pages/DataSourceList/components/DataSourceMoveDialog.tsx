import React, { useState } from 'react';
import { generateCypressDataCy } from '@/modules/common/helpers/cypressHelpers';
import { toast } from 'react-hot-toast';
import { useQuery } from '@tanstack/react-query';

import { useMoveDataSourceToFolder } from '@/_services/globalDatasource.mutations';
import { dataSourceFolderOptionsQueryOptions, type DataSourceFolderOption } from '@/_services/globalDatasource.queries';
import { useDataSourcesDashboardStore } from '@/_stores/dataSourcesDashboardStore';
import { useWorkspaceBranchesStore } from '@/_stores/workspaceBranchesStore';
import {
  Combobox,
  ComboboxInput,
  ComboboxContent,
  ComboboxList,
  ComboboxItem,
  ComboboxEmpty,
} from '@/components/ui/Rocket/Combobox/Combobox';
import { Field, FieldLabel } from '@/components/ui/Rocket/Field/Field';
import ActionDialog from '@/pages/AppsDashboard/components/ActionDialog';

import DataSourceToMoveCard from './DataSourceToMoveCard';
import type { IDataSourceMoveTarget } from '@/_stores/types/dataSourcesDashboardStore';
import type { IWorkspaceBranchesStore } from '@/_stores/types/workspaceBranchesStore';

interface DataSourceMoveFlowProps {
  target: IDataSourceMoveTarget;
  onClose: () => void;
}

function DataSourceMoveFlow({ target, onClose }: DataSourceMoveFlowProps) {
  const branchId = useWorkspaceBranchesStore((state: IWorkspaceBranchesStore) => state.activeBranchId);
  const { data: folders = [] } = useQuery(dataSourceFolderOptionsQueryOptions(branchId));
  const { mutate: moveToFolder, isPending: isMoving } = useMoveDataSourceToFolder();
  const [targetFolder, setTargetFolder] = useState<DataSourceFolderOption | null>(null);

  // Moving into the folder it is already in would do nothing.
  const folderOptions = folders.filter((folder) => folder.value !== target.folderId);

  const submit = () => {
    if (!targetFolder) return;
    moveToFolder(
      { dataSourceId: target.id, folderId: targetFolder.value },
      {
        onSuccess: () => {
          toast.success(`${target.name} moved to ${targetFolder.label}.`);
          onClose();
        },
      }
    );
  };

  return (
    <ActionDialog
      open
      title="Move to folder"
      classes={{ dialogContent: 'tw-max-w-[400px]' }}
      cancelBtnProps={{ 'data-cy': 'cancel-button', disabled: isMoving, onClick: onClose }}
      handleOpenChange={(isOpen) => {
        if (!isOpen && !isMoving) onClose();
      }}
      submitActions={[
        {
          label: 'Move to folder',
          isLoading: isMoving,
          disabled: isMoving || !targetFolder,
          onClick: submit,
          'data-cy': 'move-datasource-button',
        },
      ]}
    >
      <div className="tw-flex tw-flex-col tw-gap-4">
        <DataSourceToMoveCard name={target.name} folderName={target.folderName} />
        <Field>
          <FieldLabel>Move to</FieldLabel>
          <Combobox
            items={folderOptions}
            value={targetFolder}
            itemToStringLabel={(item: DataSourceFolderOption) => item.label}
            onValueChange={setTargetFolder}
          >
            <ComboboxInput placeholder="Select folder" data-cy="folder-picker-input" />
            <ComboboxContent positionerClassName="!tw-z-[9999]">
              <ComboboxList>
                {(item: DataSourceFolderOption) => (
                  <ComboboxItem
                    key={item.value}
                    value={item}
                    data-cy={`folder-option-${generateCypressDataCy(item.label)}`}
                  >
                    {item.label}
                  </ComboboxItem>
                )}
              </ComboboxList>
              <ComboboxEmpty data-cy="folder-picker-empty">
                {folderOptions.length ? 'No folders found' : 'No folders yet'}
              </ComboboxEmpty>
            </ComboboxContent>
          </Combobox>
        </Field>
      </div>
    </ActionDialog>
  );
}

// Lives at page level, not in the row: a refetch can unmount the row that opened it.
export default function DataSourceMoveDialog() {
  const target = useDataSourcesDashboardStore((state) => state.dataSourceMoveTarget);
  const setTarget = useDataSourcesDashboardStore((state) => state.setDataSourceMoveTarget);
  const close = React.useCallback(() => setTarget(null), [setTarget]);

  return target ? <DataSourceMoveFlow key={target.id} target={target} onClose={close} /> : null;
}
