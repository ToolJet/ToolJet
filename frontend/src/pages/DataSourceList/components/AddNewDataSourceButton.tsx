import React, { useState } from 'react';
import { useNavigate } from 'react-router-dom';

import { appendBranchName } from '@/_helpers/active-branch';
import { getWorkspaceId } from '@/_helpers/utils';
import { Button } from '@/components/ui/Button/Button';

import SelectDataSourceDialog from './SelectDataSourceDialog';

export default function AddNewDataSourceButton() {
  const [isSelectDataSourceOpen, setIsSelectDataSourceOpen] = useState(false);
  const navigate = useNavigate();

  // A new data source has only default options, so open it straight away to fill in the connection details.
  const handleDataSourceCreated = (dataSource: unknown) => {
    const id = (dataSource as { id?: string } | null)?.id;
    if (!id) return;
    navigate(appendBranchName(`/${getWorkspaceId()}/data-sources/${id}`));
  };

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
