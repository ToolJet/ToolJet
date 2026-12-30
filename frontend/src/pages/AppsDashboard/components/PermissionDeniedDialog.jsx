import React from 'react';
import { toast } from 'react-hot-toast';
import { Info } from 'lucide-react';

import { appendWorkspaceId } from '@/_helpers/routes';
import { handleHttpErrorMessages } from '@/_helpers/utils';
import { DialogDescription, DialogTitle } from '@/components/ui/Rocket/Dialog/Dialog';
import { useCreateOrganization } from '@/_services/hooks/organizationServiceHooks';
import posthogHelper from '@/modules/common/helpers/posthogHelper';

import ActionDialog from './ActionDialog';

export default function PermissionDeniedDialog({ open, onClose }) {
  const { mutate: createNewOrganization, isPending: isCreatingOrganization } = useCreateOrganization();

  const handleCreateAppInNewWorkspace = () => {
    const timestamp = new Date().getTime();
    const workspaceName = `My Workspace${timestamp}`;
    const workspaceSlug = workspaceName.toLowerCase().replace(/\s+/g, '');

    createNewOrganization(
      { name: workspaceName, slug: workspaceSlug },
      {
        onError: (error) => {
          if (error?.error && error.error.includes('reached your limit for number of builders')) {
            toast.error(
              'Creating a workspace makes you a builder which exceeds your limit. Contact super admin to know more',
              { style: { width: 'auto', maxWidth: '385px' } }
            );
          } else if (error?.error && error.error.includes('reached the number of workspaces')) {
            onClose();
          } else {
            handleHttpErrorMessages(error, 'workspace');
          }
        },
        onSuccess: (response) => {
          posthogHelper.captureEvent('create_workspace', {
            workspace_id: response.organization_id || response.current_organization_id,
          });

          toast.success('Workspace created successfully');

          const newPath = appendWorkspaceId(workspaceSlug, location.pathname, true);
          window.history.replaceState(null, null, newPath);
          window.location.reload();
        },
      }
    );
  };

  const isFormBeingSubmitted = isCreatingOrganization;
  const isCancelBtnDisabled = isFormBeingSubmitted;
  const isSubmitBtnDisabled = isFormBeingSubmitted;

  return (
    <ActionDialog
      open={open}
      classes={{ dialogContent: 'tw-max-w-[460px]', dialogBody: 'tw-p-0' }}
      cancelBtnProps={{ 'data-cy': 'cancel-button', disabled: isCancelBtnDisabled, onClick: onClose }}
      handleOpenChange={(isOpen) => {
        if (!isOpen && !isCancelBtnDisabled) onClose();
      }}
      submitActions={[
        {
          label: 'Create app in new workspace',
          disabled: isSubmitBtnDisabled,
          isLoading: isFormBeingSubmitted,
          'data-cy': 'sumbit-button',
          onClick: handleCreateAppInNewWorkspace,
        },
      ]}
    >
      <div className="tw-flex tw-flex-col tw-gap-4 tw-px-6 tw-pb-4 tw-pt-6">
        <Info size={40} className="tw-text-icon-accent" />

        <div className="tw-flex tw-flex-col tw-gap-0.5">
          <DialogTitle data-cy="modal-header" className="tw-font-title-large tw-text-text-default">
            Permission denied
          </DialogTitle>

          <DialogDescription data-cy="modal-description" className="tw-mb-0 tw-font-body-default tw-text-text-medium">
            You don’t have permission to create apps in this workspace. Would you like to create the app in a new
            workspace?
          </DialogDescription>
        </div>
      </div>
    </ActionDialog>
  );
}
