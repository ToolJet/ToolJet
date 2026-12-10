import React, { useState } from 'react';
import { toast } from 'react-hot-toast';
import { useNavigate } from 'react-router-dom';

import { appendBranchName } from '@/_helpers/active-branch';
import { canCreateDataSource } from '@/_helpers/global-datasources';
import { getWorkspaceId } from '@/_helpers/utils';
import { Button } from '@/components/ui/Button/Button';
import Tooltip from '@/components/ui/Rocket/Tooltip';

import SelectDataSourceDialog from './SelectDataSourceDialog';

const NO_CREATE_ACCESS_MESSAGE = "You don't have permission to create data sources";

export default function AddNewDataSourceButton() {
  const navigate = useNavigate();

  const [isSelectDataSourceOpen, setIsSelectDataSourceOpen] = useState(false);

  const hasCreateAccess = Boolean(canCreateDataSource());

  // A new data source has only default options, so open it straight away to fill in the connection details.
  const handleDataSourceCreated = (dataSource: unknown) => {
    const id = (dataSource as { id?: string } | null)?.id;
    if (!id) return;
    navigate(appendBranchName(`/${getWorkspaceId()}/data-sources/${id}`));
  };

  const handleAddNewClick = () => {
    if (!hasCreateAccess) {
      toast.error(NO_CREATE_ACCESS_MESSAGE);
      return;
    }

    setIsSelectDataSourceOpen(true);
  };

  return (
    <>
      <Tooltip arrow content={hasCreateAccess ? '' : NO_CREATE_ACCESS_MESSAGE} isTooltipForInteractiveDisabledElement>
        <Button
          isLucid
          variant="secondary"
          leadingIcon="plus"
          data-cy="add-new-blank-app"
          disabled={!hasCreateAccess}
          onClick={handleAddNewClick}
        >
          Add new data source
        </Button>
      </Tooltip>

      <SelectDataSourceDialog
        open={isSelectDataSourceOpen}
        onOpenChange={setIsSelectDataSourceOpen}
        onCreated={handleDataSourceCreated}
      />
    </>
  );
}
