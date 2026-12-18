import React from 'react';
import { Plus } from 'lucide-react';

import { cn } from '@/lib/utils';
import { Button } from '@/components/ui/Button/Button';
import { useAppsStore } from '@/_stores/appsStore';
import { useLicenseStore } from '@/_stores/licenseStore';
import { useIsWorkspaceBranchLocked } from '../hooks/useIsWorkspaceBranchLocked';

import { appTypeToDisplayNameMapping, type TAppType } from '../helper';

import type { ILicenseStore } from '@/_stores/types/licenseStore';

export default function AddNewAppButton({ appType }: { appType: TAppType }) {
  const isModulesFeatureEnabled = useLicenseStore(
    (state: ILicenseStore) => state.featureAccess?.modulesEnabled ?? false
  );

  const setAppDialogState = useAppsStore((state) => state.setAppDialogState);
  const toggleSwitchBranchModal = useAppsStore((state) => state.toggleSwitchBranchModal);

  const { isBranchLocked, isGitSyncLicenseLocked } = useIsWorkspaceBranchLocked();

  const isCreationDisabled = isGitSyncLicenseLocked || (appType === 'module' && !isModulesFeatureEnabled);

  const handleOpenCreateAppDialog = () => {
    if (isCreationDisabled) return;

    const payload = { type: 'create', appDetails: null };

    if (isBranchLocked) {
      toggleSwitchBranchModal({ open: true, postSwitchActionDetails: payload });
      return;
    }

    setAppDialogState(payload);
  };

  return (
    <Button
      variant="secondary"
      data-cy="add-new-blank-app"
      disabled={isCreationDisabled}
      onClick={handleOpenCreateAppDialog}
    >
      <Plus size={14} className={cn('tw-text-icon-accent', { 'tw-text-icon-disabled': isCreationDisabled })} />
      Add new {appTypeToDisplayNameMapping[appType]}
    </Button>
  );
}
