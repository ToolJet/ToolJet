import React from 'react';
import { FolderPlus } from 'lucide-react';

import { authenticationService } from '@/_services/authentication.service';
import { useDataSourcesDashboardStore } from '@/_stores/dataSourcesDashboardStore';
import { canCreateDataSourceFolder } from '@/modules/dataSources/helpers/dataSourceFolderPermissions';
import { Button } from '@/components/ui/Button/Button';
import Tooltip from '@/components/ui/Rocket/Tooltip';

const LABEL = 'Add new folder';

export default function AddFolderButton() {
  const setFolderDialogState = useDataSourcesDashboardStore((state) => state.setFolderDialogState);

  // Creating a folder has no folder to scope to, so it stays on the coarse group flag.
  if (!canCreateDataSourceFolder(authenticationService.currentSessionValue)) return null;

  return (
    <Tooltip arrow content={LABEL}>
      <Button
        variant="outline"
        iconOnly
        aria-label={LABEL}
        className="tw-rounded-lg tw-border-border-weak"
        data-cy="add-new-folder"
        onClick={() => setFolderDialogState({ type: 'create-folder', folderDetails: null })}
      >
        <FolderPlus size={16} className="tw-text-icon-strong" />
      </Button>
    </Tooltip>
  );
}
