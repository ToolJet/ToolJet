import React, { useState } from 'react';
import { capitalize, cloneDeep, isEmpty, sample } from 'lodash';
import { toast } from 'react-hot-toast';
import { useNavigate } from 'react-router-dom';
import { CircleAlert, Trash, TriangleAlert } from 'lucide-react';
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
import { useDeployTemplateApp, useFetchTemplateDependentPlugins } from '@/_services/hooks/libraryAppServiceHooks';
import CreateAppModeChoice from '@ee/modules/CodeMode/modules/AiBuilder/components/BuildModeChooser/CreateAppModeChoice';

import Collapsible from './Collapsible';
import ActionDialog from './ActionDialog';
import { appTypeToDisplayNameMapping, MAX_APP_NAME_LENGTH } from '../helper';

// `defaultAppType` is the page's app type, used when the dialog's app doesn't carry its own.
// `limit` is the `ResourceLimitState` of the page's app type (see `useAppTypeLimit`).
export default function AppCRUDActionDialog({ open, defaultAppType, limit }) {
  const navigate = useNavigate();

  const setAppDialogState = useAppsStore((state) => state.setAppDialogState);
  const resetAppDialogState = useAppsStore((state) => state.resetAppDialogState);
  const { type: actionType, appDetails } = useAppsStore((state) => state.appDialogState);

  const branchActions = useWorkspaceBranchesStore((state) => state.actions);
  const currentBranch = useWorkspaceBranchesStore((state) => state.currentBranch);

  const hasCodeModeAccess = useLicenseStore((state) => state.featureAccess?.codeModeApps === true);

  const appType = appDetails?.type ?? defaultAppType;
  const appTypeDisplayName = appTypeToDisplayNameMapping[appType];
  const showBuildModeToggle = appType === 'front-end' && actionType === 'create' && hasCodeModeAccess;

  const { data: templateDependentPlugins } = useFetchTemplateDependentPlugins(
    actionType === 'create-from-template' && appDetails?.id
  );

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
          // TODO: Check with Shah, appType !== 'workflow' might need to be removed now as branching is applicable to all app types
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
        // TODO: Check with Shah, appType !== 'workflow' might need to be removed now as branching is applicable to all app types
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

        // TODO: Check with Shah, appType !== 'workflow' might need to be removed now as branching is applicable to all app types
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

        // TODO: Check with Shah, appType !== 'workflow' might need to be removed now as branching is applicable to all app types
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
  const { title, submitBtnLabel } = getDialogConfig({ actionType, appTypeDisplayName, isAlertDialog });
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
  const isCancelBtnDisabled = isFormBeingSubmitted;
  const isSubmitBtnDisabled = isNameInvalid || isFormBeingSubmitted || (isNameChangeRequired && !isNameChanged);

  return (
    <ActionDialog
      open={open}
      title={title}
      classes={isImportAnywayActionType ? { dialogContent: 'tw-max-w-[440px]', dialogBody: 'tw-p-0' } : undefined}
      cancelBtnProps={{
        'data-cy': isCreateLimitReached ? 'not-now-button' : 'cancel-button',
        disabled: isCancelBtnDisabled,
        onClick: handleResetState,
        ...(isCreateLimitReached && { label: 'Not now' }),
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
                  variant: 'dangerPrimary',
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
            isNameInputDisabled={isFormBeingSubmitted}
            onSubmit={handleSubmitForm}
            onNameChange={handleNameChange}
            dependentPlugins={templateDependentPlugins?.plugins_to_be_installed ?? []}
            dependentPluginsDetail={{ ...templateDependentPlugins?.plugins_detail_by_id }}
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
      ) : actionType === 'delete' ? (
        <DeleteAppBody appType={appType} appName={name} />
      ) : actionType === 'import-anyway' ? (
        <MissingGroupsDialogBody missingGroups={appDetails?.missingGroups} />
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
  const groupNames = missingGroups.join(', ');

  return (
    <div className="tw-space-y-2 tw-px-6 tw-py-4">
      <CircleAlert size={40} color="var(--icon-brand)" />
      <div className="tw-space-y-4">
        <div className="tw-flex tw-flex-col tw-gap-0.5">
          <h6 className="tw-font-title-x-large tw-text-text-default">
            Some user groups don&apos;t exist in this workspace
          </h6>
          <p className="tw-font-body-default tw-text-text-default tw-mb-0">
            The following groups are missing, so their permissions won&apos;t carry over after import.
          </p>
        </div>
        <Collapsible title={`Missing user groups (${missingGroups.length})`}>
          <p className="tw-font-body-default tw-text-text-default tw-mb-0">{groupNames}</p>
        </Collapsible>
        <p className="tw-font-body-default tw-text-text-default tw-mb-0">
          Without these groups, restricted pages, queries, and components may become accessible to unintended users. To
          prevent this, create the missing groups before importing or review permissions after.
        </p>
      </div>
    </div>
  );
}

function DeleteAppBody({ appType, appName }) {
  const appTypeDisplayName = appTypeToDisplayNameMapping[appType];
  const heading = `Delete "${appName}"`;
  const message = `The ${appTypeDisplayName} ${appName} and the associated data will be permanently deleted, do you want to continue?`;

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

      <h6 className="tw-font-title-x-large tw-text-text-default tw-mb-0.5">{heading}</h6>

      <p data-cy="modal-message" className="tw-font-body-default tw-text-text-default tw-mb-0">
        {message}
      </p>
    </div>
  );
}

function PluginsToBeInstalled({ dependentPlugins, dependentPluginsDetail }) {
  return (
    <Collapsible
      subTitle="These plugins are needed to run queries in this app."
      title={`Marketplace plugins required (${dependentPlugins.length})`}
      classes={{ collapsibleContainer: 'tw-mt-5' }}
    >
      <ul className="tw-list-none tw-mb-0 tw-pl-0 tw-max-h-32 tw-overflow-y-auto tw-hide-scrollbar">
        {dependentPlugins.map((plugin, index) => {
          const pluginsName = dependentPluginsDetail[plugin].name || plugin;
          const iconSrc = `${config.TOOLJET_MARKETPLACE_URL}/marketplace-assets/${plugin}/lib/icon.svg`;
          return (
            <li key={`${pluginsName}-${index}`} className="tw-flex tw-items-center tw-gap-2 tw-p-1">
              <img className="tw-size-4" src={iconSrc} alt={pluginsName} />
              <span className="tw-font-body-default tw-text-text-default">{pluginsName}</span>
            </li>
          );
        })}
      </ul>
    </Collapsible>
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
        submitBtnLabel: 'Import anyway',
      };
    default: {
      const submitBtnLabel = `${capitalize(actionType)} ${appTypeDisplayName}`;
      return { title: isAlertDialog ? '' : submitBtnLabel, submitBtnLabel };
    }
  }
}
