import React from 'react';
import { FolderPlus } from 'lucide-react';

import { Button } from '@/components/ui/Button/Button';
import { useAppsStore } from '@/_stores/appsStore';
import { authenticationService } from '@/_services/authentication.service';
import Tooltip from '@/components/ui/Rocket/Tooltip';
import posthogHelper from '@/modules/common/helpers/posthogHelper';

import { hasFolderOperationPermission, type TAppType } from '../helper';

const LABEL = 'Add new folder';

export default function AddFolderButton({ appType }: { appType: TAppType }) {
  const setFolderDialogState = useAppsStore((state) => state.setFolderDialogState);

  const hasFolderCreatePermission = hasFolderOperationPermission(
    authenticationService.currentSessionValue.user_permissions,
    appType,
    'create'
  );

  const handleOpenCreateNewFolderDialog = () => {
    if (!hasFolderCreatePermission) return;

    posthogHelper.captureEvent('create_new_folder', {
      workspace_id:
        authenticationService?.currentUserValue?.organization_id ||
        authenticationService?.currentSessionValue?.current_organization_id,
    });

    setFolderDialogState({ type: 'create-folder' });
  };

  return (
    <Tooltip arrow content={LABEL}>
      <Button
        variant="outline"
        iconOnly
        aria-label={LABEL}
        className="tw-rounded-lg tw-border-border-weak"
        data-cy="add-new-folder"
        disabled={!hasFolderCreatePermission}
        onClick={handleOpenCreateNewFolderDialog}
      >
        <FolderPlus size={16} className="tw-text-icon-strong" />
      </Button>
    </Tooltip>
  );
}
