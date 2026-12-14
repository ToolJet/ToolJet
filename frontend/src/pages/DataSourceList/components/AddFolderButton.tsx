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

  const canCreateFolder = canCreateDataSourceFolder(authenticationService.currentSessionValue);

  const handleCreateFolderClick = () => setFolderDialogState({ type: 'create-folder', folderDetails: null });

  // Without create access the button is hidden rather than disabled.
  if (!canCreateFolder) return null;

  return (
    <Tooltip arrow content={LABEL}>
      <Button
        variant="outline"
        iconOnly
        aria-label={LABEL}
        className="tw-rounded-lg tw-border-border-weak"
        data-cy="add-new-folder"
        onClick={handleCreateFolderClick}
      >
        <FolderPlus size={16} className="tw-text-icon-strong" />
      </Button>
    </Tooltip>
  );
}
