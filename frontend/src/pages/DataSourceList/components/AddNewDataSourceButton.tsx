import React, { useState } from 'react';
import { useNavigate } from 'react-router-dom';

import { appendBranchName } from '@/_helpers/active-branch';
import { canCreateDataSource } from '@/_helpers/global-datasources';
import { getWorkspaceId } from '@/_helpers/utils';
import { Button } from '@/components/ui/Button/Button';

import SelectDataSourceDialog from './SelectDataSourceDialog';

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

  // Without create access the button is hidden rather than disabled.
  if (!hasCreateAccess) return null;

  return (
    <>
      <Button
        isLucid
        variant="secondary"
        leadingIcon="plus"
        data-cy="add-new-blank-app"
        onClick={() => setIsSelectDataSourceOpen(true)}
      >
        Add new data source
      </Button>

      <SelectDataSourceDialog
        open={isSelectDataSourceOpen}
        onOpenChange={setIsSelectDataSourceOpen}
        onCreated={handleDataSourceCreated}
      />
    </>
  );
}
