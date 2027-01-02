import React from 'react';
import { useNavigate } from 'react-router-dom';
import { Plus } from 'lucide-react';
import { useQueryClient } from '@tanstack/react-query';

import { appendBranchName } from '@/_helpers/active-branch';
import { canCreateDataSource } from '@/_helpers/global-datasources';
import { getWorkspaceId } from '@/_helpers/utils';
import { useDataSourcesDashboardStore } from '@/_stores/dataSourcesDashboardStore';
import { cn } from '@/lib/utils';
import { Button } from '@/components/ui/Button/Button';
import { useIsWorkspaceBranchLocked } from '@/pages/AppsDashboard/hooks/useIsWorkspaceBranchLocked';

import SelectDataSourceDialog from './SelectDataSourceDialog';

export default function AddNewDataSourceButton() {
  const navigate = useNavigate();
  const queryClient = useQueryClient();

  const isSelectDataSourceOpen = useDataSourcesDashboardStore((state) => state.isSelectDataSourceOpen);
  const setSelectDataSourceOpen = useDataSourcesDashboardStore((state) => state.setSelectDataSourceOpen);
  const requestDataSourceAction = useDataSourcesDashboardStore((state) => state.requestDataSourceAction);

  // An expired git-sync license makes data sources read-only.
  const { isGitSyncLicenseLocked } = useIsWorkspaceBranchLocked();

  const hasCreateAccess = Boolean(canCreateDataSource());

  // A new data source has only default options, so open it straight away to fill in the connection details.
  const handleDataSourceCreated = (dataSource: unknown) => {
    const id = (dataSource as { id?: string } | null)?.id;
    if (!id) return;
    queryClient.removeQueries({ queryKey: ['dataSourcesV2'] });
    navigate(appendBranchName(`/${getWorkspaceId()}/data-sources/${id}`));
  };

  const handleAddClick = () => {
    // The button is disabled, but the DOM can be edited, so the handler refuses too.
    if (isGitSyncLicenseLocked) return;
    requestDataSourceAction({ type: 'create' });
  };

  // Without create access the button is hidden rather than disabled.
  if (!hasCreateAccess) return null;

  return (
    <>
      <Button
        variant="secondary"
        data-cy="add-new-blank-app"
        disabled={isGitSyncLicenseLocked}
        onClick={handleAddClick}
      >
        <Plus size={14} className={cn('tw-text-icon-accent', { 'tw-text-icon-disabled': isGitSyncLicenseLocked })} />
        Add new data source
      </Button>

      <SelectDataSourceDialog
        open={isSelectDataSourceOpen}
        onOpenChange={setSelectDataSourceOpen}
        onCreated={handleDataSourceCreated}
      />
    </>
  );
}
