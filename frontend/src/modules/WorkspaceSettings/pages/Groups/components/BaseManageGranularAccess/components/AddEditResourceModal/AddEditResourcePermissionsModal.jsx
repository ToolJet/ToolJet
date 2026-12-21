import React from 'react';
import '../../../../resources/styles/group-permissions.styles.scss';
import ModalBase from '@/_ui/Modal';
import { AppsSelect } from '@/_ui/Modal/AppsSelect';
import AppPermissionsActions from './AppPermissionActionContainer';
import { OverlayTrigger, Tooltip } from 'react-bootstrap';
import DsPermissionsActions from './DataSourcPermissionActionContainer';
import WorkflowPermissionsActions from './WorkflowPermissionActionContainer';
import FolderPermissionsActions from './FolderPermissionActionContainer';
import ModulePermissionsActions from './ModulePermissionActionContainer';
import WorkflowFolderPermissionsActions from './WorkflowFolderPermissionActionContainer';
import ModuleFolderPermissionsActions from './ModuleFolderPermissionActionContainer';
import DataSourceFolderPermissionsActions from './DataSourceFolderPermissionActionContainer';
import { RESOURCE_TYPE } from '../../../../constants';
import { getEnvironmentOptions } from '@/_ui/Modal/EnvironmentSelect';

function AddEditResourcePermissionsModal({
  handleClose,
  handleConfirm,
  updateParentState,
  resourceType,
  currentState,
  show,
  title,
  confirmBtnProps,
  disableBuilderLevelUpdate,
  selectedApps,
  setSelectedApps,
  addableApps,
  darkMode,
  groupName,
  isBuilderLevel,
  hasEndUsers,
  selectedEnvironments,
  setSelectedEnvironments,
  isBasicPlan,
}) {
  const isCustom = currentState?.isCustom;
  const newPermissionName = currentState?.newPermissionName;
  const initialPermissionState = currentState?.initialPermissionState;
  const initialPermissionStateDs = currentState?.initialPermissionStateDs;
  const initialPermissionStateFolder = currentState?.initialPermissionStateFolder;
  const initialPermissionStateWorkflowFolder = currentState?.initialPermissionStateWorkflowFolder;
  const initialPermissionStateModuleFolder = currentState?.initialPermissionStateModuleFolder;
  const initialPermissionStateDataSourceFolder = currentState?.initialPermissionStateDataSourceFolder;
  const errors = currentState?.errors;
  const isAll = currentState?.isAll;
  const getAllResourceText = (resourceType) => {
    switch (resourceType) {
      case RESOURCE_TYPE.APPS:
        return 'This will select all apps in the workspace including any new apps created';
      case RESOURCE_TYPE.WORKFLOWS:
        return 'This will select all workflows in the workspace including any new workflows created';
      case RESOURCE_TYPE.MODULES:
        return 'This will select all modules in the workspace';
      case RESOURCE_TYPE.DATA_SOURCES:
        return 'This will select all data sources in the workspace including any new connections created';
      case RESOURCE_TYPE.FOLDERS:
        return 'This will select all app folders in the workspace including any new app folders created';
      case RESOURCE_TYPE.WORKFLOW_FOLDERS:
        return 'This will select all workflow folders in the workspace including any new workflow folders created';
      case RESOURCE_TYPE.MODULE_FOLDERS:
        return 'This will select all module folders in the workspace including any new module folders created';
      case RESOURCE_TYPE.DATA_SOURCE_FOLDERS:
        return 'This will select all data source folders in the workspace including any new data source folders created';
    }
  };

  const RESOURCE_NAME_MAPPING = {
    [RESOURCE_TYPE.APPS]: 'apps',
    [RESOURCE_TYPE.WORKFLOWS]: 'workflows',
    [RESOURCE_TYPE.MODULES]: 'modules',
    [RESOURCE_TYPE.DATA_SOURCES]: 'data sources',
    [RESOURCE_TYPE.FOLDERS]: 'app folders',
    [RESOURCE_TYPE.WORKFLOW_FOLDERS]: 'workflow folders',
    [RESOURCE_TYPE.MODULE_FOLDERS]: 'module folders',
    [RESOURCE_TYPE.DATA_SOURCE_FOLDERS]: 'data source folders',
  };

  const getAllResourceLabel = (resourceType) => {
    switch (resourceType) {
      case RESOURCE_TYPE.APPS:
        return 'All apps';
      case RESOURCE_TYPE.WORKFLOWS:
        return 'All workflows';
      case RESOURCE_TYPE.MODULES:
        return 'All modules';
      case RESOURCE_TYPE.DATA_SOURCES:
        return 'All data sources';
      case RESOURCE_TYPE.FOLDERS:
        return 'All app folders';
      case RESOURCE_TYPE.WORKFLOW_FOLDERS:
        return 'All workflow folders';
      case RESOURCE_TYPE.MODULE_FOLDERS:
        return 'All module folders';
      case RESOURCE_TYPE.DATA_SOURCE_FOLDERS:
        return 'All data source folders';
      default:
        return 'All resources';
    }
  };

  const renderPermissionActions = (resourceType) => {
    switch (resourceType) {
      case RESOURCE_TYPE.APPS:
        return (
          <AppPermissionsActions
            handleClickEdit={() => {
              updateParentState((prevState) => ({
                initialPermissionState: {
                  ...prevState.initialPermissionState,
                  canEdit: !prevState.initialPermissionState.canEdit,
                  canView: prevState.initialPermissionState.canEdit,
                },
              }));
            }}
            handleClickView={() => {
              updateParentState((prevState) => ({
                initialPermissionState: {
                  ...prevState.initialPermissionState,
                  canView: !prevState.initialPermissionState.canView,
                  canEdit: prevState.initialPermissionState.canView,
                },
              }));
            }}
            handleHideFromDashboard={() => {
              updateParentState((prevState) => ({
                initialPermissionState: {
                  ...prevState.initialPermissionState,
                  hideFromDashboard: !prevState.initialPermissionState.hideFromDashboard,
                },
              }));
            }}
            disableBuilderLevelUpdate={disableBuilderLevelUpdate}
            initialPermissionState={initialPermissionState}
            selectedEnvironments={selectedEnvironments}
            setSelectedEnvironments={setSelectedEnvironments}
            environmentOptions={getEnvironmentOptions(currentState?.environments)}
            groupName={groupName}
            isBuilderLevel={isBuilderLevel}
            hasEndUsers={hasEndUsers}
            isBasicPlan={isBasicPlan}
          />
        );

      case RESOURCE_TYPE.WORKFLOWS:
        return (
          <WorkflowPermissionsActions
            handleClickEdit={() => {
              updateParentState((prevState) => ({
                initialPermissionState: {
                  ...prevState.initialPermissionState,
                  canEdit: !prevState.initialPermissionState.canEdit,
                  canView: prevState.initialPermissionState.canEdit,
                },
              }));
            }}
            handleClickView={() => {
              updateParentState((prevState) => ({
                initialPermissionState: {
                  ...prevState.initialPermissionState,
                  canView: !prevState.initialPermissionState.canView,
                  canEdit: prevState.initialPermissionState.canView,
                },
              }));
            }}
            handleHideFromDashboard={() => {
              updateParentState((prevState) => ({
                initialPermissionState: {
                  ...prevState.initialPermissionState,
                  hideFromDashboard: !prevState.initialPermissionState.hideFromDashboard,
                },
              }));
            }}
            disableBuilderLevelUpdate={disableBuilderLevelUpdate}
            initialPermissionState={initialPermissionState}
            selectedEnvironments={selectedEnvironments}
            setSelectedEnvironments={setSelectedEnvironments}
            environmentOptions={getEnvironmentOptions(currentState?.environments)}
            groupName={groupName}
            isBuilderLevel={isBuilderLevel}
            hasEndUsers={hasEndUsers}
            isBasicPlan={isBasicPlan}
          />
        );

      case RESOURCE_TYPE.MODULES:
        return (
          <ModulePermissionsActions
            handleClickEdit={() => {
              updateParentState((prevState) => ({
                initialPermissionState: {
                  ...prevState.initialPermissionState,
                  canEdit: !prevState.initialPermissionState.canEdit,
                  canView: prevState.initialPermissionState.canEdit,
                  // hideFromDashboard is preserved when switching Edit ⇄ Build-with (#5135)
                },
              }));
            }}
            handleClickView={() => {
              updateParentState((prevState) => ({
                initialPermissionState: {
                  ...prevState.initialPermissionState,
                  canView: !prevState.initialPermissionState.canView,
                  canEdit: prevState.initialPermissionState.canView,
                  // hideFromDashboard is preserved when switching Edit ⇄ Build-with (#5135)
                },
              }));
            }}
            handleHideFromDashboard={() => {
              updateParentState((prevState) => ({
                initialPermissionState: {
                  ...prevState.initialPermissionState,
                  hideFromDashboard: !prevState.initialPermissionState.hideFromDashboard,
                },
              }));
            }}
            disableBuilderLevelUpdate={disableBuilderLevelUpdate}
            initialPermissionState={initialPermissionState}
            selectedEnvironments={selectedEnvironments}
            setSelectedEnvironments={setSelectedEnvironments}
            environmentOptions={getEnvironmentOptions(currentState?.environments)}
            groupName={groupName}
            isBuilderLevel={isBuilderLevel}
            hasEndUsers={hasEndUsers}
            isBasicPlan={isBasicPlan}
          />
        );

      case RESOURCE_TYPE.DATA_SOURCES:
        return (
          <DsPermissionsActions
            updateParentState={updateParentState}
            disableBuilderLevelUpdate={disableBuilderLevelUpdate}
            initialPermissionStateDs={initialPermissionStateDs}
            selectedEnvironments={selectedEnvironments}
            setSelectedEnvironments={setSelectedEnvironments}
            environmentOptions={getEnvironmentOptions(currentState?.environments).filter(
              (env) => env.value !== 'canAccessReleased'
            )}
            groupName={groupName}
            isBuilderLevel={isBuilderLevel}
            hasEndUsers={hasEndUsers}
          />
        );

      case RESOURCE_TYPE.FOLDERS:
        return (
          <FolderPermissionsActions
            updateParentState={updateParentState}
            disableBuilderLevelUpdate={disableBuilderLevelUpdate}
            initialPermissionStateFolder={initialPermissionStateFolder}
            selectedEnvironments={selectedEnvironments}
            setSelectedEnvironments={setSelectedEnvironments}
            groupName={groupName}
            isBuilderLevel={isBuilderLevel}
            hasEndUsers={hasEndUsers}
            environmentOptions={getEnvironmentOptions(currentState?.environments)}
            isBasicPlan={isBasicPlan}
          />
        );

      case RESOURCE_TYPE.WORKFLOW_FOLDERS:
        return (
          <WorkflowFolderPermissionsActions
            updateParentState={updateParentState}
            disableBuilderLevelUpdate={disableBuilderLevelUpdate}
            initialPermissionStateWorkflowFolder={initialPermissionStateWorkflowFolder}
            selectedEnvironments={selectedEnvironments}
            setSelectedEnvironments={setSelectedEnvironments}
            groupName={groupName}
            isBuilderLevel={isBuilderLevel}
            hasEndUsers={hasEndUsers}
            environmentOptions={getEnvironmentOptions(currentState?.environments)}
            isBasicPlan={isBasicPlan}
          />
        );

      case RESOURCE_TYPE.MODULE_FOLDERS:
        return (
          <ModuleFolderPermissionsActions
            updateParentState={updateParentState}
            disableBuilderLevelUpdate={disableBuilderLevelUpdate}
            initialPermissionStateModuleFolder={initialPermissionStateModuleFolder}
            selectedEnvironments={selectedEnvironments}
            setSelectedEnvironments={setSelectedEnvironments}
            groupName={groupName}
            isBuilderLevel={isBuilderLevel}
            hasEndUsers={hasEndUsers}
            environmentOptions={getEnvironmentOptions(currentState?.environments)}
            isBasicPlan={isBasicPlan}
          />
        );

      case RESOURCE_TYPE.DATA_SOURCE_FOLDERS:
        return (
          <DataSourceFolderPermissionsActions
            updateParentState={updateParentState}
            disableBuilderLevelUpdate={disableBuilderLevelUpdate}
            isBasicPlan={isBasicPlan}
            initialPermissionStateDataSourceFolder={initialPermissionStateDataSourceFolder}
            selectedEnvironments={selectedEnvironments}
            setSelectedEnvironments={setSelectedEnvironments}
            groupName={groupName}
            isBuilderLevel={isBuilderLevel}
            hasEndUsers={hasEndUsers}
            environmentOptions={getEnvironmentOptions(currentState?.environments).filter(
              (env) => env.value !== 'canAccessReleased'
            )}
          />
        );

      default:
        return (
          <DsPermissionsActions
            updateParentState={updateParentState}
            disableBuilderLevelUpdate={disableBuilderLevelUpdate}
            initialPermissionStateDs={initialPermissionStateDs}
          />
        );
    }
  };
  return (
    <ModalBase
      size="md"
      show={show}
      handleClose={handleClose}
      handleConfirm={handleConfirm}
      className="permission-manager-modal"
      title={title}
      confirmBtnProps={confirmBtnProps}
      darkMode={darkMode}
    >
      <div className="form-group mb-3">
        <label className="form-label bold-text" data-cy="permission-name-label">
          Permission name
        </label>
        <div className="tj-app-input">
          <input
            type="text"
            className={`form-control ${newPermissionName?.length == 50 ? 'error-input' : ''}`}
            placeholder={'Eg. Product analytics apps'}
            name="permissionName"
            value={newPermissionName}
            onChange={(e) => {
              let value = e.target.value;
              if (value?.length > 50) {
                value = value.slice(0, 50);
              }
              updateParentState(() => ({
                newPermissionName: value,
              }));
            }}
            data-cy="permission-name-input"
          />
          <span className="text-danger" data-cy="permission-name-error">
            {errors['permissionName']}
          </span>
        </div>
        <div className={`mt-1 tj-text-xxsm ${newPermissionName?.length > 50 ? 'error-text' : ''}`}>
          <div data-cy="permission-name-help-text">Permission name must be unique and max 50 characters</div>
        </div>
      </div>
      {/* Till here */}
      <div className="form-group mb-3">
        <label className="form-label bold-text" data-cy="permission-label">
          Permission
        </label>
        {renderPermissionActions(resourceType)}
      </div>

      <div className="form-group mb-3">
        <label className="form-label bold-text" data-cy="resource-label">
          Resources
        </label>
        <div className="resources-container" data-cy="resources-container">
          <label className="form-check form-check-inline">
            <input
              className="form-check-input"
              type="radio"
              checked={isAll}
              onClick={() => {
                !isAll && updateParentState((prevState) => ({ isAll: !prevState.isAll, isCustom: !!prevState.isAll }));
              }}
              data-cy="all-apps-radio"
            />
            <div>
              <span
                className="form-check-label"
                data-cy={`${getAllResourceLabel(resourceType).toLowerCase().replace(/\s+/g, '-')}-label`}
              >
                {getAllResourceLabel(resourceType)}
              </span>
              <span
                className="tj-text-xsm"
                data-cy={`${getAllResourceText(resourceType).toLowerCase().replace(/\s+/g, '-')}-info-text`}
              >
                {getAllResourceText(resourceType)}
              </span>
            </div>
          </label>
          <OverlayTrigger
            overlay={
              disableBuilderLevelUpdate || resourceType === '' || groupName === 'builder' ? (
                <Tooltip id="tooltip-disable-edit-update" style={{ maxWidth: '190px' }}>
                  Use custom groups to select custom resources
                </Tooltip>
              ) : (
                <span></span>
              )
            }
            placement="left"
          >
            <label className="form-check form-check-inline">
              <input
                className="form-check-input"
                type="radio"
                disabled={!addableApps || disableBuilderLevelUpdate || groupName === 'builder'}
                checked={isCustom}
                onClick={() => {
                  !isCustom &&
                    updateParentState((prevState) => ({ isCustom: !prevState.isCustom, isAll: prevState.isCustom }));
                }}
                data-cy="custom-radio"
              />
              <div>
                <span
                  className="form-check-label"
                  style={{ color: disableBuilderLevelUpdate ? 'var(--text-disabled)' : '' }}
                  data-cy="custom-label"
                >
                  Custom
                </span>
                <span
                  className="tj-text-xsm"
                  style={{ color: disableBuilderLevelUpdate ? 'var(--text-disabled)' : '' }}
                  data-cy="custom-info-text"
                >
                  Select specific {RESOURCE_NAME_MAPPING[resourceType]} you want to add to the group
                </span>
              </div>
            </label>
          </OverlayTrigger>
          {isCustom && (
            <AppsSelect
              disabled={!isCustom}
              allowSelectAll={true}
              value={selectedApps}
              onChange={setSelectedApps}
              options={addableApps}
              data-value="test"
              resourceType={resourceType}
            />
          )}
        </div>
      </div>
    </ModalBase>
  );
}

export default AddEditResourcePermissionsModal;
