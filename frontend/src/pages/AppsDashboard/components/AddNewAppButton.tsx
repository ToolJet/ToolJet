import React from 'react';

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
      isLucid
      variant="secondary"
      leadingIcon="plus"
      data-cy="add-new-blank-app"
      disabled={isCreationDisabled}
      onClick={handleOpenCreateAppDialog}
    >
      Add new {appTypeToDisplayNameMapping[appType]}
    </Button>
  );
}
