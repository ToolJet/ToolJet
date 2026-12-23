import React, { useEffect, useId, useLayoutEffect, useRef, useState } from 'react';
import { capitalize, cloneDeep, isEmpty, sample } from 'lodash';
import { toast } from 'react-hot-toast';
import { useNavigate } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import { useQuery } from '@tanstack/react-query';
import { Trash, TriangleAlert } from 'lucide-react';
import config from 'config';
import { cn } from '@/lib/utils';
import { validateName, getWorkspaceId } from '@/_helpers/utils';
import appIconConfig from '../../../HomePage/Configs/AppIcon.json';
import { Input } from '@/components/ui/Rocket/Input/Input';
import { Field, FieldLabel, FieldError, FieldDescription } from '@/components/ui/Rocket/Field/Field';
import { generateCypressDataCy } from '@/modules/common/helpers/cypressHelpers';
import { authenticationService } from '@/_services/authentication.service';
import { fetchEdition } from '@/modules/common/helpers/utils';
import { openUpgradePlanModal } from '@/_stores/upgradePlanModalStore';
import { LimitReachingIndicator } from '@/_components/LimitReachingIndicator';
import { useWorkspaceBranchesStore } from '@/_stores/workspaceBranchesStore';

import {
  handleError,
  useCloneApp,
  useCreateApp,
  useDeleteApp,
  useImportResource,
  useRenameApp,
} from '@/_services/hooks/appsServiceHooks';
import { useAppsStore } from '@/_stores/appsStore';
import { useLicenseStore } from '@/_stores/licenseStore';
import { useInstallDependentPlugins, useUninstallPlugins } from '@/_services/hooks/pluginsServiceHooks';
import {
  templateDefaultAppNameQueryOptions,
  useDeployTemplateApp,
  useFetchTemplateDependentPlugins,
} from '@/_services/hooks/libraryAppServiceHooks';
import { pickEditionSpecificComponent } from '@/modules/common/helpers/pickEditionSpecificComponent';
import EECreateAppModeChoice from '@ee/modules/CodeMode/modules/AiBuilder/components/BuildModeChooser/CreateAppModeChoice';

import { Button } from '@/components/ui/Button/Button';
import { DialogDescription, DialogTitle } from '@/components/ui/Rocket/Dialog/Dialog';

import ActionDialog from './ActionDialog';
import { appTypeToDisplayNameMapping, MAX_APP_NAME_LENGTH } from '../helper';

// The Code/Visual build mode toggle is enterprise only; community renders nothing.
const CreateAppModeChoice = pickEditionSpecificComponent({
  ee: EECreateAppModeChoice,
  cloudSameAsEE: true,
});

// `defaultAppType` is the page's app type, used when the dialog's app doesn't carry its own.
// `limit` is the `ResourceLimitState` of the page's app type (see `useAppTypeLimit`).
export default function AppCRUDActionDialog({ open, defaultAppType, limit }) {
  const navigate = useNavigate();

  const setAppDialogState = useAppsStore((state) => state.setAppDialogState);
  const resetAppDialogState = useAppsStore((state) => state.resetAppDialogState);
  const { type: actionType, appDetails } = useAppsStore((state) => state.appDialogState);

  const branchActions = useWorkspaceBranchesStore((state) => state.actions);
  const currentBranch = useWorkspaceBranchesStore((state) => state.currentBranch);
  const activeBranchId = useWorkspaceBranchesStore((state) => state.activeBranchId);

  const hasCodeModeAccess = useLicenseStore((state) => state.featureAccess?.codeModeApps === true);

  const appType = appDetails?.type ?? defaultAppType;
  const appTypeDisplayName = appTypeToDisplayNameMapping[appType];
  const showBuildModeToggle = appType === 'front-end' && actionType === 'create' && hasCodeModeAccess;

  const { data: templateDependentPlugins, isLoading: isLoadingTemplatePlugins } = useFetchTemplateDependentPlugins(
    actionType === 'create-from-template' && appDetails?.id
  );

  const { data: templateDefaultAppName, isLoading: isLoadingTemplateDefaultName } = useQuery({
    ...templateDefaultAppNameQueryOptions({ templateId: appDetails?.id, branchId: activeBranchId }),
    enabled: actionType === 'create-from-template' && Boolean(appDetails?.id),
    // A cached name may have been taken by an app created since.
    refetchOnMount: 'always',
  });

  const { mutate: createNewApp, isPending: isCreatingApp } = useCreateApp();
  const { mutate: renameApp, isPending: isRenamingApp } = useRenameApp();
  const { mutate: deleteApp, isPending: isDeletingApp } = useDeleteApp();
  const { mutate: cloneApp, isPending: isCloningApp } = useCloneApp();
  const { mutateAsync: installDependentPlugins, isPending: isInstallingDependentPlugins } =
    useInstallDependentPlugins();
  const { mutateAsync: uninstallPlugins, isPending: isUninstallingPlugins } = useUninstallPlugins();
  const { mutateAsync: importResource, isPending: isImportingResource } = useImportResource();
  const { mutate: deployTemplateApp, isPending: isDeployingTemplateApp } = useDeployTemplateApp();

  // const inputRef = useRef();
  const [name, setName] = useState(appDetails?.name ?? '');
  const hasUserEditedNameRef = useRef(false);

  // The branch-unique default name replaces the template's own name, unless the user already typed one.
  useEffect(() => {
    if (templateDefaultAppName && !hasUserEditedNameRef.current) setName(templateDefaultAppName);
  }, [templateDefaultAppName]);

  const [errorText, setErrorText] = useState('');
  const [appBuildMode, setAppBuildMode] = useState('code');

  const handleResetState = () => {
    resetAppDialogState();
  };

  const handle409Error = (error) => {
    (error?.statusCode === 409 || /name is already taken/i.test(String(error?.error ?? error?.data?.message ?? ''))) &&
      setErrorText(`${capitalize(appTypeDisplayName)} name already exists`);
  };

  const handleNameChange = (e) => {
    const inputValue = e.target.value;
    hasUserEditedNameRef.current = true;
    const trimmedName = inputValue?.trim();
    setName(inputValue);
    if (inputValue.length < MAX_APP_NAME_LENGTH) {
      const error = validateName(trimmedName, 'App', false);
      setErrorText(error?.errorMsg || '');
    }
  };

  const handleSubmitForm = async (e) => {
    e.preventDefault();
    const formattedAppName = name?.trim().replace(/\s+/g, ' ');

    switch (actionType) {
      case 'create': {
        if (currentBranch && appType !== 'workflow') {
          try {
            const existsOnRemote = branchActions.checkBranchExistsOnRemote(currentBranch.name);
            if (!existsOnRemote) {
              toast.error(
                'Branch does not exist in git. Delete this branch and create a new one to continue to make changes.'
              );
              return;
            }
          } catch (_err) {
            /* allow on network error */
          }
        }

        createNewApp(
          {
            body: {
              name: formattedAppName,
              type: appType,
              icon: sample(appIconConfig.iconList),
              prompt: undefined,
              ...(showBuildModeToggle && { buildMode: appBuildMode }),
            },
            // This will remain false in every case post git sync branching implementation change refer: https://github.com/ToolJet/ToolJet/pull/15361/changes#diff-9cdf23554d644a3e168cc72f2f6eab4912bd0ca96c499fa3e894888959c6ff04
            isCommitEnabled: false,
          },
          { onError: handle409Error, onSuccess: handleResetState }
        );
        break;
      }
      case 'rename': {
        if (!appDetails?.id) return;

        renameApp(
          { appId: appDetails?.id, name: formattedAppName, appType },
          { onError: handle409Error, onSuccess: handleResetState }
        );
        break;
      }
      case 'delete':
        deleteApp({ appId: appDetails?.id, appType }, { onSuccess: handleResetState });
        break;
      case 'duplicate': {
        // Defensive: the dialog swaps to the limit-reached state first. Workflows can't be duplicated and modules have no limit API.
        if (limit.isLimitReached) {
          toast.error('You have reached your maximum limit for apps. Upgrade your plan for more.');
          return;
        }

        cloneApp(
          {
            body: {
              app: [{ id: appDetails?.id, name: formattedAppName }],
              organization_id: authenticationService?.currentSessionValue?.current_organization_id,
            },
            appType,
            // This will remain false in every case post git sync branching implementation change refer: https://github.com/ToolJet/ToolJet/pull/15361/changes#diff-9cdf23554d644a3e168cc72f2f6eab4912bd0ca96c499fa3e894888959c6ff04
            isCommitEnabled: false,
          },
          { onError: handle409Error, onSuccess: handleResetState }
        );
        break;
      }
      case 'import':
      case 'import-anyway': {
        const { fileContent, fileName, dependentPlugins, dependentPluginsDetail } = appDetails;

        if (currentBranch && appType !== 'workflow' && !branchActions.checkBranchExistsOnRemote(currentBranch.name)) {
          toast.error(
            'Branch does not exist in git. Delete this branch and create a new one to continue to make changes.'
          );
          return;
        }

        let installedPluginsInfo = [];

        try {
          if (dependentPlugins?.length) {
            const installedPluginsData = await installDependentPlugins({
              dependentPlugins,
              shouldAutoImportPlugin: true,
            });
            installedPluginsInfo = installedPluginsData?.installedPluginsInfo ?? [];
          }

          let importJSON = cloneDeep(fileContent);
          const isLegacyImport = isEmpty(importJSON.tooljet_version);

          if (isLegacyImport) {
            importJSON = {
              app: [{ definition: importJSON, appName: formattedAppName || fileName }],
              tooljet_version: importJSON.tooljetVersion,
            };
          } else {
            importJSON.app[0].appName = formattedAppName || fileName;
          }

          if (importJSON.app[0].definition.appV2.type !== appType) {
            toast.error(
              `${appType === 'module' ? 'App' : 'Module'} could not be imported in ${
                appType === 'module' ? 'modules' : 'apps'
              } section. Switch to ${appType === 'module' ? 'apps' : 'modules'} section and try again.`,
              { style: { maxWidth: '425px' } }
            );

            resetAppDialogState();
            return;
          }

          const requestBody = {
            organization_id: authenticationService?.currentSessionValue?.current_organization_id,
            ...importJSON,
            skip_permissions_group_check: actionType === 'import-anyway', // import => false, import-anyway => true
          };

          const importResourceResponse = await importResource({ body: requestBody, appType });

          toast.success(`${appTypeDisplayName} imported successfully.`);

          if (importResourceResponse.imports.app?.[0]?.codeMissing) {
            toast.error(
              "This file doesn't include the app's code: it was exported before exports carried it. Export the app again from the original and import the new file.",
              { duration: 10000, style: { maxWidth: '425px' } }
            );
          }

          if (!isEmpty(importResourceResponse.imports.app)) {
            navigate(`/${getWorkspaceId()}/apps/${importResourceResponse.imports.app[0].id}`, {
              // This will remain false in every case post git sync branching implementation change refer: https://github.com/ToolJet/ToolJet/pull/15361/changes#diff-9cdf23554d644a3e168cc72f2f6eab4912bd0ca96c499fa3e894888959c6ff04
              state: { commitEnabled: false },
            });
          } else if (!isEmpty(importResourceResponse.imports.tooljet_database)) {
            navigate(`/${getWorkspaceId()}/database`);
          }
        } catch (error) {
          if (error?.error?.type === 'permission-check') {
            setAppDialogState({
              type: 'import-anyway',
              appDetails: {
                fileContent,
                fileName,
                dependentPlugins,
                dependentPluginsDetail,
                missingGroups: error?.error?.data ?? [],
              },
            });
            return;
          }

          if (installedPluginsInfo.length) {
            const pluginsId = installedPluginsInfo.map((pluginInfo) => pluginInfo.id);

            await uninstallPlugins(pluginsId, {
              onError: (err) => {
                handleError(err);
                return;
              },
            });
          }

          if (error.statusCode === 409) {
            handle409Error(error);
            return;
          }

          toast.error(error?.error || error?.message || `${appTypeDisplayName} import failed`);
          resetAppDialogState();
        }
        break;
      }
      case 'create-from-template': {
        const { id } = appDetails;

        if (currentBranch && appType !== 'workflow' && !branchActions.checkBranchExistsOnRemote(currentBranch.name)) {
          toast.error(
            'Branch does not exist in git. Delete this branch and create a new one to continue to make changes.'
          );
          return;
        }

        const dependentPlugins = templateDependentPlugins?.plugins_to_be_installed ?? [];

        deployTemplateApp(
          {
            identifier: id,
            appName: formattedAppName,
            dependentPlugins: dependentPlugins,
            shouldAutoImportPlugin: Boolean(dependentPlugins?.length),
            appTypeDisplayName,
            // This will remain false in every case post git sync branching implementation change refer: https://github.com/ToolJet/ToolJet/pull/15361/changes#diff-9cdf23554d644a3e168cc72f2f6eab4912bd0ca96c499fa3e894888959c6ff04
            isCommitEnabled: false,
          },
          {
            onError: (error) => {
              if (error.statusCode === 409) {
                handle409Error(error);
                return;
              }

              handleResetState();
            },
          }
        );

        break;
      }
      default:
        break;
    }
  };

  const isDeleteActionType = actionType === 'delete';
  const isImportAnywayActionType = actionType === 'import-anyway';
  const isCreateAction = ['create', 'import', 'duplicate', 'create-from-template'].includes(actionType);
  const isCreateLimitReached = isCreateAction && limit.isLimitReached;
  const isCreateLimitReaching = isCreateAction && limit.isLimitReaching;
  const isAlertDialog = isDeleteActionType || isImportAnywayActionType || isCreateLimitReached;

  // Who can lift the limit differs by edition: the super admin on EE, any admin elsewhere.
  const edition = fetchEdition();
  const currentUser = authenticationService.currentSessionValue;
  const canUpgrade = edition === 'ee' ? currentUser?.super_admin : currentUser?.admin;

  const handleUpgradeClick = () => {
    handleResetState();
    openUpgradePlanModal();
  };

  const deleteVariant = isDeleteActionType ? getDeleteVariant() : 'default';
  const { title, submitBtnLabel: baseSubmitBtnLabel } = getDialogConfig({
    actionType,
    appTypeDisplayName,
    isAlertDialog,
  });

  const submitBtnLabel = deleteVariant === 'default' ? baseSubmitBtnLabel : 'Delete and commit';
  const isNameInvalid = name.trim().length === 0 || name?.length > MAX_APP_NAME_LENGTH || Boolean(errorText);
  const isNameChangeRequired = ['rename'].includes(actionType);
  const isNameChanged = name?.trim() !== appDetails?.name;
  const isFormBeingSubmitted =
    isCreatingApp ||
    isRenamingApp ||
    isDeletingApp ||
    isCloningApp ||
    isInstallingDependentPlugins ||
    isImportingResource ||
    isUninstallingPlugins ||
    isDeployingTemplateApp;
  // `isLoading` (not `isPending`) is false for disabled and failed queries, so the form never sticks.
  const isTemplateDataLoading = isLoadingTemplatePlugins || isLoadingTemplateDefaultName;
  // An imported file carries its own plugin list; a template's comes from the query.
  const isImportActionType = actionType === 'import';
  const displayedDependentPlugins = isImportActionType
    ? (appDetails?.dependentPlugins ?? [])
    : (templateDependentPlugins?.plugins_to_be_installed ?? []);
  const displayedDependentPluginsDetail = isImportActionType
    ? { ...appDetails?.dependentPluginsDetail }
    : { ...templateDependentPlugins?.plugins_detail_by_id };
  const isCancelBtnDisabled = isFormBeingSubmitted;
  const isSubmitBtnDisabled =
    isNameInvalid || isFormBeingSubmitted || isTemplateDataLoading || (isNameChangeRequired && !isNameChanged);

  return (
    <ActionDialog
      open={open}
      title={title}
      classes={
        isImportAnywayActionType
          ? { dialogContent: 'tw-max-w-[460px]', dialogBody: 'tw-p-0', dialogFooter: 'tw-pt-0' }
          : undefined
      }
      cancelBtnProps={{
        'data-cy': isCreateLimitReached ? 'not-now-button' : 'cancel-button',
        disabled: isCancelBtnDisabled,
        onClick: handleResetState,
        ...(isCreateLimitReached && { label: 'Not now' }),
        ...(isImportAnywayActionType && { label: 'Cancel import' }),
      }}
      handleOpenChange={(isOpen) => {
        if (!isOpen && !isCancelBtnDisabled) handleResetState();
      }}
      submitActions={
        isCreateLimitReached
          ? // Nothing may be created, so the primary action is Upgrade, and only for those who can lift the limit.
            canUpgrade
            ? [
                {
                  label: 'Upgrade',
                  isLucid: true,
                  leadingIcon: 'lock-keyhole',
                  variant: 'warningPrimary',
                  'data-cy': 'upgrade-button',
                  onClick: handleUpgradeClick,
                },
              ]
            : []
          : [
              {
                label: submitBtnLabel,
                disabled: isSubmitBtnDisabled,
                isLoading: isFormBeingSubmitted,
                form: `${actionType}-${appType}-form`,
                'data-cy': generateCypressDataCy(`${actionType}-${appType}-button`),
                ...(isDeleteActionType && { variant: 'dangerPrimary' }),
                ...(isImportAnywayActionType && { variant: 'warningPrimary' }),
                ...(isAlertDialog && { onClick: handleSubmitForm }),
              },
            ]
      }
      {...(isCreateLimitReaching && {
        // The usage indicator takes the Cancel slot, so the header X closes the dialog.
        showCloseButton: true,
        showCancelButton: false,
        footerStart: (
          <LimitReachingIndicator
            current={limit.current ?? 0}
            total={limit.total ?? 0}
            tooltip={`You’ve used ${limit.current ?? 0} of your ${limit.total ?? 0} ${appTypeDisplayName} limit on this plan`}
            {...(canUpgrade && { onUpgrade: handleUpgradeClick })}
          />
        ),
      })}
    >
      {isCreateAction ? (
        limit?.isLimitReached ? (
          <LimitReachedBody appType={appType} limits={limit} canUpgrade={canUpgrade} edition={edition} />
        ) : (
          <CreateRenameCloneImportBody
            appType={appType}
            appName={name}
            errorText={errorText}
            actionType={actionType}
            appBuildMode={appBuildMode}
            setAppBuildMode={setAppBuildMode}
            showBuildModeToggle={showBuildModeToggle}
            isNameInputDisabled={isFormBeingSubmitted || isTemplateDataLoading}
            onSubmit={handleSubmitForm}
            onNameChange={handleNameChange}
            dependentPlugins={displayedDependentPlugins}
            dependentPluginsDetail={displayedDependentPluginsDetail}
          />
        )
      ) : actionType === 'rename' ? (
        <CreateRenameCloneImportBody
          appType={appType}
          appName={name}
          errorText={errorText}
          actionType={actionType}
          isNameInputDisabled={isFormBeingSubmitted}
          onSubmit={handleSubmitForm}
          onNameChange={handleNameChange}
        />
      ) : isDeleteActionType ? (
        <DeleteAppBody appType={appType} appName={name} variant={deleteVariant} />
      ) : isImportAnywayActionType ? (
        <MissingGroupsDialogBody missingGroups={appDetails?.missingGroup ?? []} />
      ) : (
        <></>
      )}
    </ActionDialog>
  );
}

function CreateRenameCloneImportBody({
  actionType,
  appType,
  appName,
  errorText,
  isNameInputDisabled,
  appBuildMode,
  setAppBuildMode,
  showBuildModeToggle,
  onSubmit,
  onNameChange,
  dependentPlugins,
  dependentPluginsDetail,
}) {
  const appTypeDisplayName = appTypeToDisplayNameMapping[appType];
  const helpText =
    appName.length >= MAX_APP_NAME_LENGTH
      ? 'Maximum length has been reached'
      : `${capitalize(appTypeDisplayName)} name must be unique and max ${MAX_APP_NAME_LENGTH} characters`;

  return (
    <form id={`${actionType}-${appType}-form`} className="tw-px-6 tw-py-4" onSubmit={onSubmit}>
      {showBuildModeToggle && appBuildMode && (
        <CreateAppModeChoice
          value={appBuildMode}
          onChange={setAppBuildMode}
          classes={{ label: 'tw-font-title-default tw-text-text-default', toggleGroup: 'tw-mb-4' }}
        />
      )}

      <Field>
        <FieldLabel htmlFor={`${appType}-name`} data-cy={`${generateCypressDataCy(appTypeDisplayName)}-name-label`}>
          {`${capitalize(appTypeDisplayName)} name`}
        </FieldLabel>

        <Input
          autoFocus
          type="text"
          value={appName}
          maxLength={MAX_APP_NAME_LENGTH}
          id={`${appType}-name`}
          placeholder={`Enter ${appTypeDisplayName.toLowerCase()} name`}
          // ref={inputRef}
          disabled={isNameInputDisabled}
          onChange={onNameChange}
          className={cn({ 'tw-border-border-danger-strong': errorText })}
          data-cy={`${generateCypressDataCy(appTypeDisplayName)}-name-input`}
        />

        {errorText ? (
          <FieldError data-cy={`${generateCypressDataCy(appTypeDisplayName)}-name-error-label`}>{errorText}</FieldError>
        ) : helpText ? (
          <FieldDescription data-cy={`${generateCypressDataCy(appTypeDisplayName)}-name-description-label`}>
            {helpText}
          </FieldDescription>
        ) : (
          <></>
        )}
      </Field>

      {Boolean(dependentPlugins?.length) && (
        <PluginsToBeInstalled dependentPlugins={dependentPlugins} dependentPluginsDetail={dependentPluginsDetail} />
      )}
    </form>
  );
}

function MissingGroupsDialogBody({ missingGroups }) {
  const groupNamesRef = useRef(null);
  const [isExpanded, setIsExpanded] = useState(false);
  const [isTruncated, setIsTruncated] = useState(false);

  // Only a list that overflows its single collapsed line needs the toggle.
  useLayoutEffect(() => {
    const element = groupNamesRef.current;
    if (element && !isExpanded) setIsTruncated(element.scrollWidth > element.clientWidth);
  }, [missingGroups, isExpanded]);

  return (
    <div className="tw-flex tw-flex-col tw-gap-4 tw-px-6 tw-pb-4 tw-pt-6">
      <TriangleAlert size={40} className="tw-text-icon-warning" />

      <div className="tw-flex tw-flex-col tw-gap-0.5">
        <DialogTitle className="tw-font-title-large tw-text-text-default">
          Warning: Missing user groups for permissions
        </DialogTitle>
        <DialogDescription className="tw-mb-0 tw-font-body-default tw-text-text-medium">
          Permissions for the following user group(s) won’t be applied since they do not exist in this workspace.
        </DialogDescription>
      </div>

      <div className="tw-flex tw-flex-col tw-items-start tw-gap-1">
        <div
          className={cn('tw-w-full tw-rounded-md tw-border tw-border-solid tw-border-border-weak tw-p-3', {
            'tw-max-h-48 tw-overflow-y-auto': isExpanded,
          })}
        >
          <p className="tw-mb-1 tw-font-title-default tw-text-text-placeholder">User groups</p>
          <p
            ref={groupNamesRef}
            className={cn('tw-mb-0 tw-font-title-default tw-text-text-default', { 'tw-truncate': !isExpanded })}
          >
            {missingGroups.join(', ')}
          </p>
        </div>

        {(isTruncated || isExpanded) && (
          <Button
            isLucid
            variant="ghostBrand"
            size="small"
            leadingIcon={isExpanded ? 'chevron-up' : 'chevron-down'}
            aria-expanded={isExpanded}
            onClick={() => setIsExpanded((prev) => !prev)}
          >
            {isExpanded ? 'See less' : 'See more'}
          </Button>
        )}
      </div>

      <p className="tw-mb-0 tw-font-body-default tw-text-text-medium">
        Restricted pages, queries, or components will become accessible to all users or to existing groups with
        permissions. To avoid this, create the missing groups before importing, or reconfigure permissions after import.
      </p>
    </div>
  );
}

const DELETE_MODULE_TEXT =
  'This action will permanently delete the module from all connected applications. This cannot be reversed, do you want to continue?';

// Git-sync deletes are committed to git and cannot be retrieved, so they need a stronger warning.
function getDeleteVariant() {
  const state = useWorkspaceBranchesStore.getState();
  if (!state.isInitialized || !state.orgGitConfig) return 'default';

  const isBranchingEnabled = state.orgGitConfig?.is_branching_enabled || state.orgGitConfig?.isBranchingEnabled;
  if (!isBranchingEnabled) return 'git-single-branch';

  const isDefault = state.currentBranch?.is_default || state.currentBranch?.isDefault;
  return isDefault ? 'default' : 'git-feature-branch';
}

function DeleteAppBody({ appType, appName, variant }) {
  const { t } = useTranslation();
  const appTypeDisplayName = appTypeToDisplayNameMapping[appType];
  const typeLabel = appTypeDisplayName?.toLowerCase() ?? 'app';
  const heading = `Delete ${typeLabel}`;

  const gitEmphasis = <strong>{typeLabel} and all its associated versions</strong>;

  let message;
  if (variant === 'git-feature-branch') {
    const defaultBranchName =
      useWorkspaceBranchesStore.getState().branches?.find((b) => b.is_default || b.isDefault)?.name ??
      'the default branch';
    message = (
      <>
        {`The ${typeLabel} ${appName} and the associated data will be deleted from this branch. On merge to ${defaultBranchName}, `}
        {gitEmphasis}
        {' will be deleted from git and cannot be retrieved.'}
        {' Are you sure you want to continue?'}
      </>
    );
  } else if (variant === 'git-single-branch') {
    message = (
      <>
        {`The ${typeLabel} ${appName} and the associated data will be deleted and `}
        {gitEmphasis}
        {' will be deleted from git and cannot be retrieved.'}
        {' Are you sure you want to continue?'}
      </>
    );
  } else if (appType === 'module') {
    message = DELETE_MODULE_TEXT;
  } else {
    message = t(appType === 'workflow' ? 'homePage.deleteWorkflowAndData' : 'homePage.deleteAppAndData', { appName });
  }

  return (
    <div className="tw-px-6 tw-py-4">
      <Trash size={40} color="var(--icon-danger)" className="tw-mb-2" />
      <h6 className="tw-font-title-x-large tw-text-text-default tw-mb-0.5">{heading}</h6>
      <p data-cy="modal-message" className="tw-font-body-default tw-text-text-default tw-mb-0">
        {message}
      </p>
    </div>
  );
}

function LimitReachedBody({ appType, limits, canUpgrade, edition }) {
  const appTypeDisplayName = appTypeToDisplayNameMapping[appType];
  const heading = `${capitalize(appTypeDisplayName)} limit reached`;
  const helpText = canUpgrade
    ? 'Upgrade your plan to continue building.'
    : edition === 'ee'
      ? 'Contact super admin to know more.'
      : 'Contact admin to know more.';
  const message = `You’ve reached your limit for ${appTypeDisplayName}s (${limits.current}/${limits.total}). ${helpText}`;

  return (
    <div className="tw-px-6 tw-py-4">
      <TriangleAlert size={40} color="var(--icon-warning)" className="tw-mb-2" />

      <h6 data-cy="modal-header" className="tw-font-title-x-large tw-text-text-default tw-mb-0.5">
        {heading}
      </h6>

      <p data-cy="modal-message" className="tw-font-body-default tw-text-text-default tw-mb-0">
        {message}
      </p>
    </div>
  );
}

function PluginsToBeInstalled({ dependentPlugins, dependentPluginsDetail }) {
  const [isExpanded, setIsExpanded] = useState(false);
  const pluginListId = useId();

  return (
    <div className="tw-mt-4 tw-flex tw-flex-col tw-gap-1">
      <div className="tw-flex tw-flex-col tw-items-start tw-gap-2.5">
        <div className="tw-flex tw-flex-col tw-gap-0.5">
          <h6 className="tw-mb-0 tw-font-title-default tw-text-text-default">Marketplace plugins to be installed</h6>
          <p className="tw-mb-0 tw-font-body-default tw-text-text-medium">
            Following plugins will be installed in your workspace to create their respective queries in this app
          </p>
        </div>

        <Button
          type="button"
          variant="ghost"
          isLucid
          trailingIcon={isExpanded ? 'chevron-up' : 'chevron-down'}
          aria-expanded={isExpanded}
          aria-controls={pluginListId}
          onClick={() => setIsExpanded((prev) => !prev)}
        >
          View all plugins
        </Button>
      </div>

      {isExpanded && (
        <ul
          id={pluginListId}
          className={cn(
            'tw-my-1 tw-ml-2 tw-flex tw-max-h-36 tw-list-none tw-flex-col tw-gap-0.5 tw-overflow-y-auto tw-pl-0 tw-mb-0 tw-hide-scrollbar',
            'tw-border-0 tw-border-l tw-border-solid tw-border-border-weak'
          )}
        >
          {dependentPlugins.map((plugin, index) => {
            const pluginsName = dependentPluginsDetail[plugin]?.name || plugin;
            const iconSrc = `${config.TOOLJET_MARKETPLACE_URL}/marketplace-assets/${plugin}/lib/icon.svg`;
            return (
              <li
                key={`${pluginsName}-${index}`}
                className="tw-flex tw-h-8 tw-shrink-0 tw-items-center tw-gap-1.5 tw-px-2"
              >
                <img className="tw-size-4" src={iconSrc} alt={pluginsName} />
                <span className="tw-truncate tw-font-body-default tw-text-text-default">{pluginsName}</span>
              </li>
            );
          })}
        </ul>
      )}
    </div>
  );
}

function getDialogConfig({ actionType, appTypeDisplayName, isAlertDialog }) {
  switch (actionType) {
    case 'create-from-template':
      return {
        title: 'Create from template',
        submitBtnLabel: `Create ${appTypeDisplayName}`,
      };
    case 'import-anyway':
      return {
        title: '',
        submitBtnLabel: 'Import with limited permissions',
      };
    default: {
      const submitBtnLabel = `${capitalize(actionType)} ${appTypeDisplayName}`;
      return { title: isAlertDialog ? '' : submitBtnLabel, submitBtnLabel };
    }
  }
}
