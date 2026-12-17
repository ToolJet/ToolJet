import React, { useEffect, useState } from 'react';
import { toast } from 'react-hot-toast';
import { useQuery } from '@tanstack/react-query';
import { TriangleAlert } from 'lucide-react';

import { globalDatasourceService } from '@/_services/globalDatasource.service';
import { useDeleteDataSource } from '@/_services/globalDatasource.mutations';
import { useDataSourcesDashboardStore } from '@/_stores/dataSourcesDashboardStore';
import { useWorkspaceBranchesStore } from '@/_stores/workspaceBranchesStore';
import { useDataSourceSessionScope } from '@/_hooks/useDataSourceSessionScope';
import { WorkspaceSwitchBranchModal } from '@/_ui/WorkspaceBranchDropdown/SwitchBranchModal';
import ActionDialog from '@/pages/AppsDashboard/components/ActionDialog';
import type { IDataSourceDeleteTarget } from '@/_stores/types/dataSourcesDashboardStore';
import type { IWorkspaceBranchesStore } from '@/_stores/types/workspaceBranchesStore';

interface DataSourceDeleteFlowProps {
  target: IDataSourceDeleteTarget;
  onClose: () => void;
}

const BRANCHING_MESSAGE =
  "Deleting this data source will only apply changes to the selected branch. To reflect these changes on master, you'll need to push and commit your changes, then merge them.";

// Same steps as the old list: switch off a synced default branch, refuse while queries use it, confirm, delete.
function DataSourceDeleteFlow({ target, onClose }: DataSourceDeleteFlowProps) {
  const isBranchingEnabled = useWorkspaceBranchesStore((state: IWorkspaceBranchesStore) => {
    if (!state.isInitialized || !state.orgGitConfig) return false;
    return Boolean(state.orgGitConfig.is_branching_enabled);
  });
  const isOnDefaultBranch = useWorkspaceBranchesStore((state: IWorkspaceBranchesStore) =>
    Boolean(state.currentBranch?.isDefault)
  );
  const activeBranchId = useWorkspaceBranchesStore((state: IWorkspaceBranchesStore) => state.activeBranchId);
  const scope = useDataSourceSessionScope();
  const [targetBranchId, setTargetBranchId] = useState(activeBranchId);
  // Fixed on mount: the branch switch itself flips the flags, which must not re-open the modal.
  const [needsBranchSwitch, setNeedsBranchSwitch] = useState(
    isBranchingEnabled && isOnDefaultBranch && target.isSynced
  );
  const { mutate: deleteDataSource, isPending: isDeleting } = useDeleteDataSource();
  const branchChanged = !needsBranchSwitch && targetBranchId !== activeBranchId;

  const { data, error } = useQuery({
    queryKey: ['dataSourceDependentQueries', { ...scope, branchId: targetBranchId, dataSourceId: target.id }],
    queryFn: () =>
      globalDatasourceService.getQueriesLinkedToDatasource(target.id) as Promise<{ dependent_queries?: unknown }>,
    enabled: !needsBranchSwitch && !branchChanged,
    // Queries can be added any time, so each open asks again.
    gcTime: 0,
    retry: false,
  });

  useEffect(() => {
    if (branchChanged) onClose();
  }, [branchChanged, onClose]);

  useEffect(() => {
    if (!error) return;
    toast.error((error as { error?: string })?.error || 'Could not check the datasource for dependent queries.');
    onClose();
  }, [error, onClose]);

  if (needsBranchSwitch) {
    return (
      <WorkspaceSwitchBranchModal
        show
        onClose={onClose}
        onBranchSwitch={(branch: { id: string }) => {
          setTargetBranchId(branch.id);
          setNeedsBranchSwitch(false);
        }}
      />
    );
  }

  // Still checking for dependent queries.
  if (branchChanged || !data || error) return null;

  if (data.dependent_queries) {
    return (
      <ActionDialog
        open
        classes={{ dialogContent: 'tw-max-w-[400px]' }}
        cancelBtnProps={{ label: 'Close', 'data-cy': 'cancel-button', onClick: onClose }}
        handleOpenChange={(isOpen) => {
          if (!isOpen) onClose();
        }}
        submitActions={[]}
      >
        <div>
          <TriangleAlert size={40} className="tw-mb-2 tw-text-icon-danger" />
          <h6 className="tw-mb-0.5 tw-font-title-x-large tw-text-text-default">Dependent queries found!</h6>
          <p data-cy="modal-message" className="tw-mb-0 tw-font-body-default tw-text-text-default">
            Cannot delete <b>{target.name}</b> as it is used in the apps.
          </p>
        </div>
      </ActionDialog>
    );
  }

  return (
    <ActionDialog
      open
      classes={{ dialogContent: 'tw-max-w-[400px]' }}
      cancelBtnProps={{ 'data-cy': 'cancel-button', disabled: isDeleting, onClick: onClose }}
      handleOpenChange={(isOpen) => {
        if (!isOpen && !isDeleting) onClose();
      }}
      submitActions={[
        {
          label: isBranchingEnabled ? 'Delete' : 'Delete datasource',
          variant: 'dangerPrimary',
          isLoading: isDeleting,
          disabled: isDeleting,
          onClick: () => deleteDataSource({ dataSourceId: target.id }, { onSettled: onClose }),
          'data-cy': 'delete-datasource-button',
        },
      ]}
    >
      <div>
        <TriangleAlert size={40} className="tw-mb-2 tw-text-icon-danger" />
        <h6 className="tw-mb-0.5 tw-font-title-x-large tw-text-text-default">Delete datasource?</h6>
        <p data-cy="modal-message" className="tw-mb-0 tw-font-body-default tw-text-text-default">
          {isBranchingEnabled
            ? BRANCHING_MESSAGE
            : `You are about to delete ${target.name}. This action cannot be undone and are you sure you want to proceed?`}
        </p>
      </div>
    </ActionDialog>
  );
}

// Lives at page level, not in the row: a branch switch refetches the list and unmounts the row that started the flow.
export default function DataSourceDeleteDialog() {
  const target = useDataSourcesDashboardStore((state) => state.dataSourceDeleteTarget);
  const setTarget = useDataSourcesDashboardStore((state) => state.setDataSourceDeleteTarget);
  const close = React.useCallback(() => setTarget(null), [setTarget]);

  return target ? <DataSourceDeleteFlow key={target.id} target={target} onClose={close} /> : null;
}
