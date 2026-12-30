import React, { type ChangeEventHandler, type Ref } from 'react';
import { TriangleAlert } from 'lucide-react';
import { useTranslation } from 'react-i18next';

import { fetchEdition } from '../../helpers/utils';
import { openUpgradePlanModal } from '@/_stores/upgradePlanModalStore';
import { getResourceLimitState, type ResourceLimitPayload } from '@/_helpers/resourceLimit';
import { authenticationService } from '@/_services/authentication.service';
import { Input } from '@/components/ui/Rocket/Input/Input';
import { LimitReachingIndicator } from '@/_components/LimitReachingIndicator';
import { Field, FieldLabel, FieldDescription, FieldError } from '@/components/ui/Rocket/Field/Field';
import posthogHelper from '@/modules/common/helpers/posthogHelper';
import ActionDialog from '@/components/ui/Rocket/Dialog/ActionDialog';

interface FieldState {
  value: string | null;
  error: string;
}

interface OrganizationDialogProps {
  mode: 'create' | 'edit';
  show: boolean;
  onClose: () => void;
  onSubmit: () => void;
  isSubmitting: boolean;
  isDisabled: boolean;
  name: FieldState;
  slug: FieldState;
  slugProgress: boolean;
  showSlugCheckmark: boolean;
  showLinkSuccess: boolean;
  showNameSuccess: boolean;
  onNameChange: ChangeEventHandler<HTMLInputElement>;
  onSlugChange: ChangeEventHandler<HTMLInputElement>;
  slugInputRef: Ref<HTMLInputElement>;
  baseHostURL: string;
  workspacesLimit?: ResourceLimitPayload | null;
}

export default function OrganizationDialog({
  mode,
  show,
  onClose,
  onSubmit,
  isSubmitting,
  isDisabled,
  name,
  slug,
  slugProgress,
  showSlugCheckmark,
  showLinkSuccess,
  showNameSuccess,
  onNameChange,
  onSlugChange,
  slugInputRef,
  baseHostURL,
  workspacesLimit,
}: OrganizationDialogProps) {
  const { t } = useTranslation();

  const isCreate = mode === 'create';
  const title = isCreate
    ? t('header.organization.createWorkspace', 'Create workspace')
    : t('header.organization.editWorkspace', 'Edit workspace');
  const submitLabel = isCreate
    ? t('header.organization.createWorkspace', 'Create workspace')
    : t('globals.save', 'Save');
  const dataCy = isCreate ? 'create-workspace-button' : 'save-button';

  const edition = fetchEdition();
  const currentUser = authenticationService.currentSessionValue;
  const showUpgradeButton = edition == 'ee' ? currentUser?.super_admin : currentUser?.admin;

  const { isLimitReached, isLimitReaching, current, total } = getResourceLimitState(workspacesLimit);

  const handleUpgradeClick = () => {
    edition === 'cloud' &&
      posthogHelper.captureEvent('click_upgrade_plan', {
        workspace_id:
          authenticationService?.currentUserValue?.organization_id ||
          authenticationService?.currentSessionValue?.current_organization_id,
      });
    openUpgradePlanModal();
  };

  if (isCreate && isLimitReached) {
    return (
      <WorkflowLimitReachedDialog
        open={show}
        currentNumberOfWorkspaces={current ?? 0}
        totalNumberOfWorkspaces={total ?? 0}
        onClose={onClose}
        onUpgradeClick={handleUpgradeClick}
      />
    );
  }

  return (
    <ActionDialog
      open={show}
      showCloseButton
      handleOpenChange={(open: boolean) => !open && onClose()}
      title={title}
      cancelBtnProps={{ label: t('globals.cancel', 'Cancel'), onClick: onClose, 'data-cy': 'cancel-button' }}
      submitActions={[
        {
          label: submitLabel,
          disabled: isDisabled,
          isLoading: isSubmitting,
          onClick: onSubmit,
          'data-cy': dataCy,
        },
      ]}
      {...(isLimitReaching && {
        showCancelButton: false,
        footerStart: (
          <LimitReachingIndicator
            current={current ?? 0}
            total={total ?? 0}
            tooltip={`You’ve used ${current ?? 0} of your ${total ?? 0} workspace limit on this plan`}
            {...(showUpgradeButton && { onUpgrade: handleUpgradeClick })}
          />
        ),
      })}
    >
      <div className="tw-grid tw-gap-5">
        {/* Workspace name */}
        <Field>
          <FieldLabel data-cy="workspace-name-label">Workspace name</FieldLabel>
          <Input
            type="text"
            data-cy="workspace-name-input-field"
            placeholder={t('header.organization.workspaceName', 'Workspace name') as string}
            autoFocus
            maxLength={50}
            onChange={onNameChange}
            disabled={isSubmitting}
            defaultValue={name?.value || ''}
            aria-invalid={!!name?.error}
          />
          {name?.error ? (
            <FieldError className="tw-mb-0" data-cy="workspace-error-label">
              {name.error}
            </FieldError>
          ) : showNameSuccess ? (
            <p className="tw-text-text-success tw-text-sm tw-mb-0" data-cy="slug-sucess-label">
              Workspace name accepted!
            </p>
          ) : (
            <FieldDescription className="tw-mb-0" data-cy="workspace-name-info-label">
              Name must be unique and max 50 characters
            </FieldDescription>
          )}
        </Field>

        {/* Workspace slug */}
        <Field>
          <FieldLabel data-cy="slug-input-label">Unique workspace slug</FieldLabel>
          <div className="tw-relative">
            <Input
              type="text"
              data-cy="workspace-slug-input-field"
              placeholder={t('header.organization.workspaceSlug', 'Unique workspace slug') as string}
              maxLength={50}
              ref={slugInputRef}
              onChange={onSlugChange}
              disabled={isSubmitting}
              defaultValue={slug?.value || ''}
              aria-invalid={!!slug?.error}
              className={showSlugCheckmark ? 'tw-pr-8' : ''}
            />
            {showSlugCheckmark && (
              <div className="tw-absolute tw-right-3 tw-top-1/2 -tw-translate-y-1/2 tw-pointer-events-none">
                <svg width="15" height="10" viewBox="0 0 15 10" fill="none" xmlns="http://www.w3.org/2000/svg">
                  <path
                    fillRule="evenodd"
                    clipRule="evenodd"
                    d="M14.256 0.244078C14.5814 0.569515 14.5814 1.09715 14.256 1.42259L5.92263 9.75592C5.59719 10.0814 5.06956 10.0814 4.74412 9.75592L0.577452 5.58926C0.252015 5.26382 0.252015 4.73618 0.577452 4.41074C0.902889 4.08531 1.43053 4.08531 1.75596 4.41074L5.33337 7.98816L13.0775 0.244078C13.4029 -0.0813592 13.9305 -0.0813592 14.256 0.244078Z"
                    fill="#46A758"
                  />
                </svg>
              </div>
            )}
          </div>
          {slug?.error ? (
            <FieldError className="tw-mb-0" data-cy="input-label-error">
              {slug.error}
            </FieldError>
          ) : showSlugCheckmark ? (
            <p className="tw-text-text-success tw-text-sm tw-mb-0" data-cy="slug-sucess-label">
              Slug accepted!
            </p>
          ) : (
            <FieldDescription className="tw-mb-0" data-cy="slug-info-label">
              URL-friendly &apos;slug&apos; consists of lowercase letters, numbers, and hyphens
            </FieldDescription>
          )}
        </Field>

        {/* Workspace link */}
        <Field>
          <FieldLabel data-cy="workspace-link-label">Workspace link</FieldLabel>
          <div
            className="tw-bg-interactive-disabled tw-rounded-md tw-p-2 tw-text-text-placeholder tw-font-body-default tw-break-all"
            data-cy="slug-field"
          >
            {slugProgress ? (
              <div className="tw-flex tw-items-center tw-gap-2">
                <div className="spinner-border text-secondary workspace-spinner" role="status">
                  <span className="visually-hidden">Loading...</span>
                </div>
                Updating link
              </div>
            ) : (
              `${baseHostURL}/${slug?.value || '<workspace-slug>'}`
            )}
          </div>
          {showLinkSuccess && (
            <p className="tw-text-text-success tw-text-sm tw-mb-0" data-cy="slug-error-label">
              Link updated successfully!
            </p>
          )}
        </Field>
      </div>
    </ActionDialog>
  );
}

function WorkflowLimitReachedDialog({
  open,
  currentNumberOfWorkspaces,
  totalNumberOfWorkspaces,
  onClose,
  onUpgradeClick,
}: TWorkflowLimitReachedDialogProps) {
  const edition = fetchEdition();
  const currentUser = authenticationService.currentSessionValue;
  const isEndUser = currentUser?.role?.name === 'end-user';

  const showUpgradeButton = edition == 'ee' ? currentUser?.super_admin : currentUser?.admin;

  const cancelAction = { 'data-cy': 'not-now-button', label: 'Not now', disabled: false, onClick: onClose };
  const submitActions = showUpgradeButton
    ? [
        {
          isLucid: true,
          label: 'Upgrade',
          disabled: false,
          isLoading: false,
          'data-cy': 'upgrade-button',
          leadingIcon: 'lock-keyhole',
          variant: 'warningPrimary',
          onClick: onUpgradeClick,
        },
      ]
    : [];

  const helpText = showUpgradeButton
    ? 'Upgrade your plan for more'
    : edition === 'ee'
      ? 'Contact super admin to know more'
      : 'Contact admin to know more';

  if (isEndUser) return null;

  return (
    <ActionDialog
      open={open}
      handleOpenChange={(open: boolean) => !open && onClose()}
      cancelBtnProps={cancelAction}
      submitActions={submitActions}
    >
      <div className="tw-p-6 tw-pb-0">
        <TriangleAlert size={40} color="var(--icon-warning)" />

        <div className="tw-flex tw-flex-col tw-gap-0.5">
          <h6 data-cy="modal-header" className="tw-font-title-x-large tw-text-text-default tw-mb-0">
            Workspace limit reached
          </h6>

          <p data-cy="modal-description" className="tw-font-body-default tw-text-text-default tw-mb-0">
            {`You’ve reached your limit for workspaces (${currentNumberOfWorkspaces}/${totalNumberOfWorkspaces}). ${helpText}`}
          </p>
        </div>
      </div>
    </ActionDialog>
  );
}

interface TWorkflowLimitReachedDialogProps {
  open: boolean;
  currentNumberOfWorkspaces: number;
  totalNumberOfWorkspaces: number;
  onClose: () => void;
  onUpgradeClick: () => void;
}
