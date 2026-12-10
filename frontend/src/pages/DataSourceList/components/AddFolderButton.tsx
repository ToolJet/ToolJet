import React from 'react';
import { toast } from 'react-hot-toast';
import { FolderPlus } from 'lucide-react';

import { authenticationService } from '@/_services/authentication.service';
import { useDataSourcesDashboardStore } from '@/_stores/dataSourcesDashboardStore';
import { canCreateDataSourceFolder } from '@/modules/dataSources/helpers/dataSourceFolderPermissions';
import { Button } from '@/components/ui/Button/Button';
import Tooltip from '@/components/ui/Rocket/Tooltip';

const LABEL = 'Add new folder';
const NO_CREATE_ACCESS_MESSAGE = "You don't have permission to create a folder";

export default function AddFolderButton() {
  const setFolderDialogState = useDataSourcesDashboardStore((state) => state.setFolderDialogState);

  const canCreateFolder = canCreateDataSourceFolder(authenticationService.currentSessionValue);

  const handleCreateFolderClick = () => {
    if (!canCreateFolder) {
      toast.error(NO_CREATE_ACCESS_MESSAGE);
      return;
    }

    setFolderDialogState({ type: 'create-folder', folderDetails: null });
  };

  return (
    <Tooltip arrow isTooltipForInteractiveDisabledElement content={canCreateFolder ? LABEL : NO_CREATE_ACCESS_MESSAGE}>
      <Button
        variant="outline"
        iconOnly
        aria-label={LABEL}
        className="tw-rounded-lg tw-border-border-weak"
        data-cy="add-new-folder"
        disabled={!canCreateFolder}
        onClick={handleCreateFolderClick}
      >
        <FolderPlus size={16} className="tw-text-icon-strong" />
      </Button>
    </Tooltip>
  );
}
