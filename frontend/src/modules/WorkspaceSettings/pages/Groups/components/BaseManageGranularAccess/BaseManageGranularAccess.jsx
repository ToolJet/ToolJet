import { ButtonSolid } from '@/_ui/AppButton/AppButton';
import SolidIcon from '@/_ui/Icon/SolidIcons';
import React from 'react';
import { withTranslation } from 'react-i18next';
import { groupPermissionV2Service, authenticationService } from '@/_services';
import { toast } from 'react-hot-toast';
import '../../resources/styles/group-permissions.styles.scss';
import ChangeRoleModal from '../ChangeRoleModal';
import AppResourcePermissions from './components/AppResourcePermission';
import AddResourcePermissionsMenu from './components/AddResourcePermissionsMenu';
import { ConfirmDialog } from '@/_components';
import AddEditResourcePermissionsModal from './components/AddEditResourceModal/AddEditResourcePermissionsModal';
import DataSourceResourcePermissions from './components/DataSourceResourcePermission';
import WorkflowResourcePermissions from './components/WorkflowResourcePermission';
import FolderResourcePermissions from './components/FolderResourcePermission';
import ModuleResourcePermissions from './components/ModuleResourcePermission';
import WorkflowFolderResourcePermissions from './components/WorkflowFolderResourcePermission';
import ModuleFolderResourcePermissions from './components/ModuleFolderResourcePermission';
import DataSourceFolderResourcePermissions from './components/DataSourceFolderResourcePermission';
import Spinner from 'react-bootstrap/Spinner';
import { RESOURCE_TYPE, APP_TYPES, RESOURCE_NAME_MAPPING, ACCESS_LEVEL_VARIANTS } from '../../constants';
import posthogHelper from '@/modules/common/helpers/posthogHelper';

const TOOLJET_DB = ACCESS_LEVEL_VARIANTS.tooljetDb;

const ACCESS_LEVEL_VARIANT_BY_TYPE = Object.fromEntries(
  Object.values(ACCESS_LEVEL_VARIANTS).map((variant) => [variant.resourceType, variant])
);

const accessLevelChanged = (variant, before, after) =>
  !!before?.canUse !== !!after?.canUse ||
  !!before?.[variant.fullAccess.key] !== !!after?.[variant.fullAccess.key] ||
  (before?.canRunQuery ?? true) !== (after?.canRunQuery ?? true);

class BaseManageGranularAccess extends React.Component {
  constructor(props) {
    super(props);

    this.state = {
      isLoading: false,
      granularPermissions: [],
      showAddPermissionModal: false,
      errors: {},
      values: {},
      customSelected: true,
      selectedResources: [],
      type: null,
      newPermissionName: null,
      initialPermissionState: {
        canEdit: false,
        canView: false,
        hideFromDashboard: false,
      },
      currentEditingPermissions: null,
      isAll: true,
      isCustom: false,
      selectedEnvironments: [],
      addableApps: [],
      modalType: 'add',
      modalTitle: 'Add app permissions',
      showAutoRoleChangeModal: false,
      autoRoleChangeModalMessage: '',
      autoRoleChangeModalList: [],
      autoRoleChangeMessageType: '',
      updateParam: {},
      updatingPermission: {},
      updateType: '',
      deleteConfirmationModal: false,
      deletingPermissions: false,
      initialPermissionStateDs: {
        canUse: false,
        canConfigure: false,
        canRunQuery: true,
      },
      initialPermissionStateFolder: {
        canEditFolder: false,
        canEditApps: false,
        canViewApps: false,
      },
      initialPermissionStateWorkflowFolder: {
        canEditFolder: false,
        canEditApps: false,
        canViewApps: false,
      },
      initialPermissionStateModuleFolder: {
        canEditFolder: false,
        canEditApps: false,
        canViewApps: false,
      },
      initialPermissionStateDataSourceFolder: {
        canEditFolder: false,
        canEditApps: false,
        canViewApps: false,
        canRunQuery: true,
      },
      initialPermissionStateTjdb: TOOLJET_DB.emptyState,
      resourceType: null,
      hasChanges: false,
      initialState: {
        type: 'app',
        initialPermissionState: {
          canEdit: false,
          canView: false,
          hideFromDashboard: false,
        },
        initialPermissionStateDs: {
          canUse: false,
          canConfigure: false,
          canRunQuery: true,
        },
        initialPermissionStateFolder: {
          canEditFolder: false,
          canEditApps: false,
          canViewApps: false,
        },
        initialPermissionStateWorkflowFolder: {
          canEditFolder: false,
          canEditApps: false,
          canViewApps: false,
        },
        initialPermissionStateModuleFolder: {
          canEditFolder: false,
          canEditApps: false,
          canViewApps: false,
        },
        initialPermissionStateDataSourceFolder: {
          canEditFolder: false,
          canEditApps: false,
          canViewApps: false,
          canRunQuery: true,
        },
        initialPermissionStateTjdb: TOOLJET_DB.emptyState,
        selectedResources: [],
        isAll: true,
        newPermissionName: null,
        selectedEnvironments: [],
        showEmptyResourceContainer: false,
      },
    };
  }

  componentDidMount() {
    this.fetchAppsCanBeAdded();
    this.fetchGranularPermissions(this.props.groupPermissionId, { showLoader: true });
  }
  componentDidUpdate(prevProps) {
    if (!prevProps.isFeatureEnabled && this.props.isFeatureEnabled) {
      this.fetchAppsCanBeAdded();
    }
    if (prevProps.addableDs !== this.props.addableDs) {
      this.setState({
        addableDs: this.props.addableDs,
      });
    }
    if (prevProps.addableTooljetDbTables !== this.props.addableTooljetDbTables) {
      this.setState({
        addableTooljetDbTables: this.props.addableTooljetDbTables,
      });
    }
    if (prevProps.addableFolders !== this.props.addableFolders) {
      this.setState({
        addableFolders: this.props.addableFolders,
      });
    }
    if (prevProps.addableWorkflowFolders !== this.props.addableWorkflowFolders) {
      this.setState({
        addableWorkflowFolders: this.props.addableWorkflowFolders,
      });
    }
    if (prevProps.addableModuleFolders !== this.props.addableModuleFolders) {
      this.setState({
        addableModuleFolders: this.props.addableModuleFolders,
      });
    }
    if (prevProps.addableDataSourceFolders !== this.props.addableDataSourceFolders) {
      this.setState({
        addableDataSourceFolders: this.props.addableDataSourceFolders,
      });
    }
  }

  fetchAppsCanBeAdded = () => {
    // Addable apps need custom groups (the endpoint 451s without them) and only feed the add-permission modal
    if (this.props.isBasicPlan || !this.props.isFeatureEnabled || this.isGroupAdminReadOnly()) {
      return;
    }
    groupPermissionV2Service
      .fetchAddableApps()
      .then((data) => {
        // Apps/modules/workflows with no resolved name (e.g. only present on a
        // non-default branch) render as an empty box in the picker — skip them instead.
        const addableApps = data
          .filter((app) => app.type === APP_TYPES.FRONT_END && app.name)
          .map((app) => {
            return {
              name: app.name,
              value: app.id,
              label: app.name,
            };
          });
        const addableWorkflows = data
          .filter((app) => app.type === APP_TYPES.WORKFLOW && app.name)
          .map((app) => {
            return {
              name: app.name,
              value: app.id,
              label: app.name,
            };
          });
        const addableModules = data
          .filter((app) => app.type === APP_TYPES.MODULE && app.name)
          .map((app) => {
            return {
              name: app.name,
              value: app.id,
              label: app.name,
            };
          });
        this.setState({
          addableApps,
          addableWorkflows,
          addableModules,
        });
      })
      .catch((err) => {
        toast.error(err.error);
      });
  };
  fetchGranularPermissions = (groupPermissionId, { showLoader = false } = {}) => {
    if (showLoader) this.setState({ isLoading: true });
    groupPermissionV2Service.fetchGranularPermissions(groupPermissionId).then((data) => {
      this.setState({
        granularPermissions: data,
        isLoading: false,
        showEmptyResourceContainer: !data.length,
      });
    });
  };
  deleteGranularPermissions = () => {
    const { currentEditingPermissions } = this.state;
    this.setState({
      deleteGranularPermissions: true,
    });
    groupPermissionV2Service
      .deleteGranularPermission(currentEditingPermissions)
      .then(() => {
        toast.success('Deleted permission successfully');
        this.fetchGranularPermissions(this.props.groupPermissionId);
        this.closeAddPermissionModal();
      })
      .catch((err) => {
        toast.error(err.error);
      })
      .finally(() => {
        this.setState({
          deleteConfirmationModal: false,
          deleteGranularPermissions: false,
        });
      });
  };

  getSelectedResources = () => {
    return this.state.selectedResources;
  };

  createGranularPermissions = () => {
    const {
      initialPermissionState,
      initialPermissionStateDs,
      initialPermissionStateFolder,
      initialPermissionStateWorkflowFolder,
      initialPermissionStateModuleFolder,
      initialPermissionStateDataSourceFolder,
      initialPermissionStateTjdb,
      isAll,
      newPermissionName,
      isCustom,
      resourceType,
      selectedEnvironments,
    } = this.state;
    const type = resourceType;
    const selectedResource = this.getSelectedResources();
    if (isCustom && selectedResource.length == 0) {
      toast.error('Please select the resources to continue');
      return;
    }

    const resourcesToAdd = selectedResource
      .filter((res) => !res?.isAllField)
      .map((option) => {
        if (type === RESOURCE_TYPE.APPS || type === RESOURCE_TYPE.WORKFLOWS || type === RESOURCE_TYPE.MODULES) {
          return {
            appId: option.value,
          };
        } else if (
          type === RESOURCE_TYPE.FOLDERS ||
          type === RESOURCE_TYPE.WORKFLOW_FOLDERS ||
          type === RESOURCE_TYPE.MODULE_FOLDERS ||
          type === RESOURCE_TYPE.DATA_SOURCE_FOLDERS
        ) {
          return {
            folderId: option.value,
          };
        } else if (type === RESOURCE_TYPE.TOOLJET_DB_TABLES) {
          return TOOLJET_DB.toResourceItem(option.value);
        } else {
          return {
            dataSourceId: option.value,
          };
        }
      });

    const environmentPermissions = {};
    if (type === RESOURCE_TYPE.APPS || type === RESOURCE_TYPE.WORKFLOWS || type === RESOURCE_TYPE.MODULES) {
      const envKeys = selectedEnvironments.filter((env) => !env.isAllField).map((env) => env.value);
      environmentPermissions.canAccessDevelopment = envKeys.includes('canAccessDevelopment');
      environmentPermissions.canAccessStaging = envKeys.includes('canAccessStaging');
      environmentPermissions.canAccessProduction = envKeys.includes('canAccessProduction');
      environmentPermissions.canAccessReleased = envKeys.includes('canAccessReleased');
    }

    const body = {
      name: newPermissionName,
      type,
      groupId: this.props.groupPermissionId,
      isAll: isAll,
      createResourcePermissionObject: {
        ...((type === RESOURCE_TYPE.APPS || type === RESOURCE_TYPE.WORKFLOWS || type === RESOURCE_TYPE.MODULES) && {
          ...initialPermissionState,
          ...environmentPermissions,
        }),
        ...(type == RESOURCE_TYPE.DATA_SOURCES && { action: initialPermissionStateDs }),
        ...(type == RESOURCE_TYPE.FOLDERS && { ...initialPermissionStateFolder }),
        ...(type == RESOURCE_TYPE.WORKFLOW_FOLDERS && { ...initialPermissionStateWorkflowFolder }),
        ...(type == RESOURCE_TYPE.MODULE_FOLDERS && { ...initialPermissionStateModuleFolder }),
        ...(type == RESOURCE_TYPE.DATA_SOURCE_FOLDERS && { ...initialPermissionStateDataSourceFolder }),
        ...(type == RESOURCE_TYPE.TOOLJET_DB_TABLES && { action: initialPermissionStateTjdb }),
        resourcesToAdd: resourcesToAdd,
      },
    };
    groupPermissionV2Service
      .createGranularPermission(this.props.groupPermissionId, body)
      .then(() => {
        posthogHelper.captureEvent('click_add_app_button', {
          workspace_id:
            authenticationService?.currentUserValue?.organization_id ||
            authenticationService?.currentSessionValue?.current_organization_id,
          group_id: this.props.groupPermissionId,
        });
        this.fetchGranularPermissions(this.props.groupPermissionId);
        this.closeAddPermissionModal();
        toast.success('Permission created successfully!');
      })
      .catch(({ error }) => {
        this.closeAddPermissionModal();
        if (error?.error) {
          this.props.updateParentState({
            showEditRoleErrorModal: true,
            errorTitle: error?.title ? error?.title : 'Cannot add granular permissions',
            errorMessage: error.error,
            errorIconName: 'usergear',
            errorListItems: error.data,
          });
          return;
        }
        toast.error(error, {
          style: {
            maxWidth: '500px',
          },
        });
      });
    // .then(())
  };

  openEditPermissionModal = (granularPermission) => {
    if (this.isGroupAdminReadOnly()) return;
    const fixedState = {
      currentEditingPermissions: granularPermission,
      showAddPermissionModal: true,
      modalType: 'edit',
      isAll: !!granularPermission.isAll,
      isCustom: !granularPermission.isAll,
      newPermissionName: granularPermission.name,
      hasChanges: false,
    };
    if (granularPermission.type === 'data_source') {
      const currentDs = granularPermission?.dataSourcesGroupPermission?.groupDataSources;
      const dataSourcesGroupPermission = granularPermission?.dataSourcesGroupPermission;
      this.setState({
        ...fixedState,
        modalTitle: `Edit data source permissions`,
        initialPermissionStateDs: {
          canUse: dataSourcesGroupPermission?.canUse,
          canConfigure: dataSourcesGroupPermission?.canConfigure,
          canRunQuery: dataSourcesGroupPermission?.canRunQuery ?? true,
        },
        resourceType: RESOURCE_TYPE.DATA_SOURCES,
        selectedResources:
          currentDs?.length > 0
            ? currentDs?.map(({ dataSource }) => {
                return {
                  name: dataSource.name,
                  value: dataSource.id,
                  label: dataSource.name,
                };
              })
            : [],
        initialState: {
          type: RESOURCE_TYPE.DATA_SOURCES,
          initialPermissionStateDs: {
            canUse: dataSourcesGroupPermission?.canUse,
            canConfigure: dataSourcesGroupPermission?.canConfigure,
            canRunQuery: dataSourcesGroupPermission?.canRunQuery ?? true,
          },
          isAll: !!granularPermission.isAll,
          newPermissionName: granularPermission?.name,
          selectedResources:
            currentDs?.length > 0
              ? currentDs?.map(({ dataSource }) => {
                  return {
                    name: dataSource.name,
                    value: dataSource.id,
                    label: dataSource.name,
                  };
                })
              : [],
        },
      });
    } else if (
      granularPermission.type === RESOURCE_TYPE.APPS ||
      granularPermission.type === RESOURCE_TYPE.WORKFLOWS ||
      granularPermission.type === RESOURCE_TYPE.MODULES
    ) {
      const currentApps = granularPermission?.appsGroupPermissions?.groupApps;
      const appsGroupPermission = granularPermission?.appsGroupPermissions;
      const selectedResources =
        currentApps?.length > 0
          ? currentApps?.map(({ app }) => {
              return {
                name: app.name,
                value: app.id,
                label: app.name,
              };
            })
          : [];

      const selectedEnvironments = [];
      const ENVIRONMENT_OPTIONS = [
        { label: 'Development', value: 'canAccessDevelopment', key: 'canAccessDevelopment' },
        { label: 'Staging', value: 'canAccessStaging', key: 'canAccessStaging' },
        { label: 'Production', value: 'canAccessProduction', key: 'canAccessProduction' },
        { label: 'Released app', value: 'canAccessReleased', key: 'canAccessReleased' },
      ];

      ENVIRONMENT_OPTIONS.forEach((env) => {
        if (appsGroupPermission[env.key]) {
          selectedEnvironments.push(env);
        }
      });

      // canEdit and canView are mutually exclusive; if both are true in DB (data
      // migration bug), treat canEdit as the authoritative value and clear canView.
      const normalizedCanView = appsGroupPermission.canView && !appsGroupPermission.canEdit;
      this.setState({
        ...fixedState,
        modalTitle: `Edit ${granularPermission.type} permissions`,
        resourceType: granularPermission.type,
        initialPermissionState: {
          canEdit: appsGroupPermission.canEdit,
          canView: normalizedCanView,
          hideFromDashboard: appsGroupPermission.hideFromDashboard,
        },
        selectedResources: selectedResources,
        selectedEnvironments: selectedEnvironments,
        initialState: {
          type: granularPermission.type,
          initialPermissionState: {
            canEdit: appsGroupPermission?.canEdit,
            canView: normalizedCanView,
            hideFromDashboard: appsGroupPermission?.hideFromDashboard,
          },
          isAll: !!granularPermission.isAll,
          newPermissionName: granularPermission?.name,
          selectedResources: selectedResources,
          selectedEnvironments: selectedEnvironments,
        },
      });
    } else if (granularPermission.type === RESOURCE_TYPE.FOLDERS) {
      const foldersGroupPermission = granularPermission?.foldersGroupPermissions;
      const currentFolders = foldersGroupPermission?.groupFolders;
      const selectedResources =
        currentFolders?.length > 0
          ? currentFolders?.map(({ folder }) => {
              return {
                name: folder.name,
                value: folder.id,
                label: folder.name,
              };
            })
          : [];

      this.setState({
        ...fixedState,
        modalTitle: `Edit folder permissions`,
        resourceType: RESOURCE_TYPE.FOLDERS,
        initialPermissionStateFolder: {
          canEditFolder: foldersGroupPermission?.canEditFolder,
          canEditApps: foldersGroupPermission?.canEditApps,
          canViewApps: foldersGroupPermission?.canViewApps,
        },
        selectedResources: selectedResources,
        initialState: {
          type: RESOURCE_TYPE.FOLDERS,
          initialPermissionStateFolder: {
            canEditFolder: foldersGroupPermission?.canEditFolder,
            canEditApps: foldersGroupPermission?.canEditApps,
            canViewApps: foldersGroupPermission?.canViewApps,
          },
          isAll: !!granularPermission.isAll,
          newPermissionName: granularPermission?.name,
          selectedResources: selectedResources,
        },
      });
    } else if (granularPermission.type === RESOURCE_TYPE.WORKFLOW_FOLDERS) {
      const foldersGroupPermission = granularPermission?.foldersGroupPermissions;
      const currentFolders = foldersGroupPermission?.groupFolders;
      const selectedResources =
        currentFolders?.length > 0
          ? currentFolders?.map(({ folder }) => {
              return {
                name: folder.name,
                value: folder.id,
                label: folder.name,
              };
            })
          : [];

      this.setState({
        ...fixedState,
        modalTitle: `Edit workflow folder permissions`,
        resourceType: RESOURCE_TYPE.WORKFLOW_FOLDERS,
        initialPermissionStateWorkflowFolder: {
          canEditFolder: foldersGroupPermission?.canEditFolder,
          canEditApps: foldersGroupPermission?.canEditApps,
          canViewApps: foldersGroupPermission?.canViewApps,
        },
        selectedResources: selectedResources,
        initialState: {
          type: RESOURCE_TYPE.WORKFLOW_FOLDERS,
          initialPermissionStateWorkflowFolder: {
            canEditFolder: foldersGroupPermission?.canEditFolder,
            canEditApps: foldersGroupPermission?.canEditApps,
            canViewApps: foldersGroupPermission?.canViewApps,
          },
          isAll: !!granularPermission.isAll,
          newPermissionName: granularPermission?.name,
          selectedResources: selectedResources,
        },
      });
    } else if (granularPermission.type === RESOURCE_TYPE.MODULE_FOLDERS) {
      const foldersGroupPermission = granularPermission?.foldersGroupPermissions;
      const currentFolders = foldersGroupPermission?.groupFolders;
      const selectedResources =
        currentFolders?.length > 0
          ? currentFolders?.map(({ folder }) => {
              return {
                name: folder.name,
                value: folder.id,
                label: folder.name,
              };
            })
          : [];

      this.setState({
        ...fixedState,
        modalTitle: `Edit module folder permissions`,
        resourceType: RESOURCE_TYPE.MODULE_FOLDERS,
        initialPermissionStateModuleFolder: {
          canEditFolder: foldersGroupPermission?.canEditFolder,
          canEditApps: foldersGroupPermission?.canEditApps,
          canViewApps: foldersGroupPermission?.canViewApps,
        },
        selectedResources: selectedResources,
        initialState: {
          type: RESOURCE_TYPE.MODULE_FOLDERS,
          initialPermissionStateModuleFolder: {
            canEditFolder: foldersGroupPermission?.canEditFolder,
            canEditApps: foldersGroupPermission?.canEditApps,
            canViewApps: foldersGroupPermission?.canViewApps,
          },
          isAll: !!granularPermission.isAll,
          newPermissionName: granularPermission?.name,
          selectedResources: selectedResources,
        },
      });
    } else if (granularPermission.type === RESOURCE_TYPE.TOOLJET_DB_TABLES) {
      const row = granularPermission?.[TOOLJET_DB.groupPermissionKey] ?? {};
      const permissionState = { canEdit: !!row.canEdit, canUse: !!row.canUse, canRunQuery: row.canRunQuery ?? true };
      const selectedResources = TOOLJET_DB.picks(row).map(TOOLJET_DB.toOption);
      this.setState({
        ...fixedState,
        modalTitle: 'Edit ToolJet Database permissions',
        resourceType: RESOURCE_TYPE.TOOLJET_DB_TABLES,
        initialPermissionStateTjdb: permissionState,
        selectedResources,
        initialState: {
          type: RESOURCE_TYPE.TOOLJET_DB_TABLES,
          initialPermissionStateTjdb: permissionState,
          isAll: !!granularPermission.isAll,
          newPermissionName: granularPermission?.name,
          selectedResources,
        },
      });
    } else if (granularPermission.type === RESOURCE_TYPE.DATA_SOURCE_FOLDERS) {
      const foldersGroupPermission = granularPermission?.foldersGroupPermissions;
      const currentFolders = foldersGroupPermission?.groupFolders;
      const selectedResources =
        currentFolders?.length > 0
          ? currentFolders?.map(({ folder }) => {
              return {
                name: folder.name,
                value: folder.id,
                label: folder.name,
              };
            })
          : [];

      this.setState({
        ...fixedState,
        modalTitle: `Edit data source folder permissions`,
        resourceType: RESOURCE_TYPE.DATA_SOURCE_FOLDERS,
        initialPermissionStateDataSourceFolder: {
          canEditFolder: foldersGroupPermission?.canEditFolder,
          canEditApps: foldersGroupPermission?.canEditApps,
          canViewApps: foldersGroupPermission?.canViewApps,
          canRunQuery: foldersGroupPermission?.canRunQuery,
        },
        selectedResources: selectedResources,
        initialState: {
          type: RESOURCE_TYPE.DATA_SOURCE_FOLDERS,
          initialPermissionStateDataSourceFolder: {
            canEditFolder: foldersGroupPermission?.canEditFolder,
            canEditApps: foldersGroupPermission?.canEditApps,
            canViewApps: foldersGroupPermission?.canViewApps,
            canRunQuery: foldersGroupPermission?.canRunQuery,
          },
          isAll: !!granularPermission.isAll,
          newPermissionName: granularPermission?.name,
          selectedResources: selectedResources,
        },
      });
    }
  };

  renderResourcePermissions = (props) => {
    const { permissions, currentGroupPermission, isEditable } = props;
    const { type } = permissions;

    switch (type) {
      case RESOURCE_TYPE.APPS:
        return (
          <AppResourcePermissions
            updateOnlyGranularPermissions={this.updateOnlyGranularPermissions}
            permissions={permissions}
            currentGroupPermission={currentGroupPermission}
            openEditPermissionModal={this.openEditPermissionModal}
            isEditable={isEditable}
            key={permissions.id}
          />
        );
      case RESOURCE_TYPE.DATA_SOURCES:
        return (
          <DataSourceResourcePermissions
            updateOnlyGranularPermissions={this.updateOnlyGranularPermissions}
            permissions={permissions}
            currentGroupPermission={currentGroupPermission}
            openEditPermissionModal={this.openEditPermissionModal}
            isEditable={isEditable}
            key={permissions.id}
          />
        );
      case RESOURCE_TYPE.TOOLJET_DB_TABLES:
        return (
          <DataSourceResourcePermissions
            variant={ACCESS_LEVEL_VARIANTS.tooljetDb}
            updateOnlyGranularPermissions={this.updateOnlyGranularPermissions}
            permissions={permissions}
            currentGroupPermission={currentGroupPermission}
            openEditPermissionModal={this.openEditPermissionModal}
            isEditable={isEditable}
            key={permissions.id}
          />
        );
      case RESOURCE_TYPE.WORKFLOWS:
        return (
          <WorkflowResourcePermissions
            updateOnlyGranularPermissions={this.updateOnlyGranularPermissions}
            permissions={permissions}
            currentGroupPermission={currentGroupPermission}
            openEditPermissionModal={this.openEditPermissionModal}
            isEditable={isEditable}
            key={permissions.id}
          />
        );
      case RESOURCE_TYPE.FOLDERS:
        return (
          <FolderResourcePermissions
            updateOnlyGranularPermissions={this.updateOnlyGranularPermissions}
            permissions={permissions}
            currentGroupPermission={currentGroupPermission}
            openEditPermissionModal={this.openEditPermissionModal}
            isEditable={isEditable}
            key={permissions.id}
          />
        );
      case RESOURCE_TYPE.MODULES:
        return (
          <ModuleResourcePermissions
            updateOnlyGranularPermissions={this.updateOnlyGranularPermissions}
            permissions={permissions}
            currentGroupPermission={currentGroupPermission}
            openEditPermissionModal={this.openEditPermissionModal}
            isEditable={isEditable}
            key={permissions.id}
          />
        );
      case RESOURCE_TYPE.WORKFLOW_FOLDERS:
        return (
          <WorkflowFolderResourcePermissions
            updateOnlyGranularPermissions={this.updateOnlyGranularPermissions}
            permissions={permissions}
            currentGroupPermission={currentGroupPermission}
            openEditPermissionModal={this.openEditPermissionModal}
            isEditable={isEditable}
            key={permissions.id}
          />
        );
      case RESOURCE_TYPE.MODULE_FOLDERS:
        return (
          <ModuleFolderResourcePermissions
            updateOnlyGranularPermissions={this.updateOnlyGranularPermissions}
            permissions={permissions}
            currentGroupPermission={currentGroupPermission}
            openEditPermissionModal={this.openEditPermissionModal}
            isEditable={isEditable}
            key={permissions.id}
          />
        );
      case RESOURCE_TYPE.DATA_SOURCE_FOLDERS:
        return (
          <DataSourceFolderResourcePermissions
            updateOnlyGranularPermissions={this.updateOnlyGranularPermissions}
            permissions={permissions}
            currentGroupPermission={currentGroupPermission}
            openEditPermissionModal={this.openEditPermissionModal}
            isEditable={isEditable}
            key={permissions.id}
          />
        );
      default:
        return null;
    }
  };

  getAddableResources = (resourceType) => {
    switch (resourceType) {
      case RESOURCE_TYPE.APPS:
        return this.state.addableApps;
      case RESOURCE_TYPE.DATA_SOURCES:
        return this.state.addableDs;
      case RESOURCE_TYPE.TOOLJET_DB_TABLES:
        return this.state.addableTooljetDbTables;
      case RESOURCE_TYPE.WORKFLOWS:
        return this.state.addableWorkflows;
      case RESOURCE_TYPE.FOLDERS:
        return this.state.addableFolders;
      case RESOURCE_TYPE.MODULES:
        return this.state.addableModules;
      case RESOURCE_TYPE.WORKFLOW_FOLDERS:
        return this.state.addableWorkflowFolders;
      case RESOURCE_TYPE.MODULE_FOLDERS:
        return this.state.addableModuleFolders;
      case RESOURCE_TYPE.DATA_SOURCE_FOLDERS:
        return this.state.addableDataSourceFolders;
      default:
        return [];
    }
  };

  updateOnlyGranularPermissions = (permission, actions = {}, allowRoleChange) => {
    const body = {
      actions: actions,
      allowRoleChange,
    };
    groupPermissionV2Service
      .updateGranularPermission(permission, body)
      .then(() => {
        this.fetchGranularPermissions(this.props.groupPermissionId);
        this.closeAddPermissionModal();
        toast.success('Permission updated successfully');
      })
      .catch(({ error, statusCode }) => {
        if (error?.type) {
          this.setState({
            showAutoRoleChangeModal: true,
            autoRoleChangeModalMessage: error?.error,
            autoRoleChangeModalList: error?.data,
            autoRoleChangeMessageType: error?.type,
            updateParam: actions,
            updatingPermission: permission,
            updateType: 'ONLY_PERMISSIONS',
          });
          return;
        }
        if (statusCode !== 451) {
          this.props.updateParentState({
            showEditRoleErrorModal: true,
            errorTitle: error?.title ? error?.title : 'Cannot update the permissions',
            errorMessage: error.error,
            errorIconName: 'usergear',
            errorListItems: error.data,
            showAddPermissionModal: false,
          });
        }
      });
  };

  updateGranularPermissions = (allowRoleChange) => {
    const {
      currentEditingPermissions,
      newPermissionName,
      isAll,
      initialPermissionState,
      initialPermissionStateDs,
      initialPermissionStateFolder,
      initialPermissionStateWorkflowFolder,
      initialPermissionStateModuleFolder,
      initialPermissionStateDataSourceFolder,
      initialPermissionStateTjdb,
      selectedEnvironments,
    } = this.state;
    const type = currentEditingPermissions.type;
    let currentResource;
    if (type === RESOURCE_TYPE.APPS || type === RESOURCE_TYPE.WORKFLOWS || type === RESOURCE_TYPE.MODULES) {
      currentResource = currentEditingPermissions?.appsGroupPermissions?.groupApps?.map((app) => app.app.id) ?? [];
    } else if (
      type === RESOURCE_TYPE.FOLDERS ||
      type === RESOURCE_TYPE.WORKFLOW_FOLDERS ||
      type === RESOURCE_TYPE.MODULE_FOLDERS ||
      type === RESOURCE_TYPE.DATA_SOURCE_FOLDERS
    ) {
      currentResource = currentEditingPermissions?.foldersGroupPermissions?.groupFolders?.map((f) => f.folder.id) ?? [];
    } else if (type === RESOURCE_TYPE.TOOLJET_DB_TABLES) {
      currentResource = TOOLJET_DB.picks(currentEditingPermissions?.[TOOLJET_DB.groupPermissionKey]).map(
        TOOLJET_DB.pickId
      );
    } else {
      currentResource =
        currentEditingPermissions?.dataSourcesGroupPermission?.groupDataSources?.map((ds) => ds.dataSource.id) ?? [];
    }
    const selectedResourceEnitities = this.getSelectedResources();
    const selectedResource = selectedResourceEnitities
      .filter((res) => !res?.isAllField)
      ?.map((resource) => resource.value);
    const resourcesToAdd = selectedResource
      ?.filter((item) => !currentResource.includes(item))
      .map((id) => {
        if (type === RESOURCE_TYPE.APPS || type === RESOURCE_TYPE.WORKFLOWS || type === RESOURCE_TYPE.MODULES)
          return {
            appId: id,
          };
        else if (
          type === RESOURCE_TYPE.FOLDERS ||
          type === RESOURCE_TYPE.WORKFLOW_FOLDERS ||
          type === RESOURCE_TYPE.MODULE_FOLDERS ||
          type === RESOURCE_TYPE.DATA_SOURCE_FOLDERS
        ) {
          return {
            folderId: id,
          };
        } else if (type === RESOURCE_TYPE.TOOLJET_DB_TABLES) {
          return TOOLJET_DB.toResourceItem(id);
        } else {
          return {
            dataSourceId: id,
          };
        }
      });
    const resourceItemsToDelete = currentResource?.filter((item) => !selectedResource?.includes(item));
    let groupResToDelete;
    if (type === RESOURCE_TYPE.APPS || type === RESOURCE_TYPE.WORKFLOWS || type === RESOURCE_TYPE.MODULES) {
      groupResToDelete = currentEditingPermissions?.appsGroupPermissions?.groupApps?.filter((groupApp) =>
        resourceItemsToDelete?.includes(groupApp.appId)
      );
    } else if (
      type === RESOURCE_TYPE.FOLDERS ||
      type === RESOURCE_TYPE.WORKFLOW_FOLDERS ||
      type === RESOURCE_TYPE.MODULE_FOLDERS ||
      type === RESOURCE_TYPE.DATA_SOURCE_FOLDERS
    ) {
      groupResToDelete = currentEditingPermissions?.foldersGroupPermissions?.groupFolders?.filter((groupFolder) =>
        resourceItemsToDelete?.includes(groupFolder.folderId)
      );
    } else if (type === RESOURCE_TYPE.TOOLJET_DB_TABLES) {
      groupResToDelete = TOOLJET_DB.picks(currentEditingPermissions?.[TOOLJET_DB.groupPermissionKey]).filter((pick) =>
        resourceItemsToDelete?.includes(TOOLJET_DB.pickId(pick))
      );
    } else {
      groupResToDelete = currentEditingPermissions?.dataSourcesGroupPermission?.groupDataSources?.filter((groupDs) =>
        resourceItemsToDelete?.includes(groupDs.dataSourceId)
      );
    }
    const resourcesToDelete = groupResToDelete?.map(({ id }) => {
      return {
        id,
      };
    });

    const environmentPermissions = {};
    if (type === RESOURCE_TYPE.APPS || type === RESOURCE_TYPE.WORKFLOWS || type === RESOURCE_TYPE.MODULES) {
      const envKeys = selectedEnvironments.filter((env) => !env.isAllField).map((env) => env.value);
      environmentPermissions.canAccessDevelopment = envKeys.includes('canAccessDevelopment');
      environmentPermissions.canAccessStaging = envKeys.includes('canAccessStaging');
      environmentPermissions.canAccessProduction = envKeys.includes('canAccessProduction');
      environmentPermissions.canAccessReleased = envKeys.includes('canAccessReleased');
    }

    let actions;
    if (type === RESOURCE_TYPE.APPS || type === RESOURCE_TYPE.WORKFLOWS || type === RESOURCE_TYPE.MODULES) {
      actions = { ...initialPermissionState, ...environmentPermissions };
    } else if (type === RESOURCE_TYPE.FOLDERS) {
      actions = initialPermissionStateFolder;
    } else if (type === RESOURCE_TYPE.WORKFLOW_FOLDERS) {
      actions = initialPermissionStateWorkflowFolder;
    } else if (type === RESOURCE_TYPE.MODULE_FOLDERS) {
      actions = initialPermissionStateModuleFolder;
    } else if (type === RESOURCE_TYPE.DATA_SOURCE_FOLDERS) {
      actions = initialPermissionStateDataSourceFolder;
    } else if (type === RESOURCE_TYPE.TOOLJET_DB_TABLES) {
      actions = initialPermissionStateTjdb;
    } else {
      actions = initialPermissionStateDs;
    }

    const body = {
      name: newPermissionName,
      isAll: isAll,
      actions,
      resourcesToAdd: isAll ? [] : resourcesToAdd,
      resourcesToDelete: isAll ? [] : resourcesToDelete,
      allowRoleChange,
    };

    groupPermissionV2Service
      .updateGranularPermission(currentEditingPermissions, body)
      .then(() => {
        this.fetchGranularPermissions(this.props.groupPermissionId);
        this.closeAddPermissionModal();
        toast.success('Permission updated successfully');
      })
      .catch(({ error }) => {
        if (error?.type) {
          this.setState({
            showEditRoleErrorModal: false,
            showAutoRoleChangeModal: true,
            autoRoleChangeModalMessage: error?.error,
            autoRoleChangeModalList: error?.data,
            autoRoleChangeMessageType: error?.type,
            updateType: '',
            showAddPermissionModal: false,
            hasChanges: false,
          });
          return;
        }
        toast.error(error, {
          style: {
            maxWidth: '500px',
          },
        });
        this.closeAddPermissionModal();
      });
  };

  showPermissionText = (groupPermission) => {
    const text =
      groupPermission.name === 'admin'
        ? 'Admin has all permissions. This is not editable'
        : 'End-user can only have permission to view apps';
    return (
      <div className="manage-granular-permissions-info">
        <p
          className="tj-text-xsm"
          style={{ display: 'flex', alignItems: 'center', gap: '4px' }}
          data-cy="helper-text-admin-app-access"
        >
          <SolidIcon name="informationcircle" fill="var(--slate8)" /> {text}
          <a
            style={{ margin: '0', padding: '0', textDecoration: 'underline', color: '#3E63DD' }}
            href="https://docs.tooljet.com/docs/user-management/role-based-access/user-roles#permissions-for-user-roles"
            target="_blank"
            rel="noopener noreferrer"
          >
            read documentation
          </a>{' '}
          to know more !
        </p>
      </div>
    );
  };

  openAddPermissionModal = (resourceType) => {
    if (this.isGroupAdminReadOnly()) return;
    // Don't pre-select builder-only environments if group has end-users
    const hasEndUsers = this.props.hasEndUsers;
    const defaultEnvironments = hasEndUsers
      ? [{ label: 'Released app', value: 'canAccessReleased', key: 'canAccessReleased' }]
      : [
          { label: 'Development', value: 'canAccessDevelopment', key: 'canAccessDevelopment' },
          { label: 'Staging', value: 'canAccessStaging', key: 'canAccessStaging' },
          { label: 'Released app', value: 'canAccessReleased', key: 'canAccessReleased' },
        ];

    // Groups with end-users cannot hold builder-level data source access; only query-run restriction
    const isEndUserGroup = this.props?.groupPermission?.name === 'end-user' || hasEndUsers;
    this.setState((prevState) => ({
      // "ToolJet Database" is a product name, so it keeps its capitals.
      modalTitle: `Add ${
        resourceType === RESOURCE_TYPE.TOOLJET_DB_TABLES
          ? RESOURCE_NAME_MAPPING[resourceType]
          : RESOURCE_NAME_MAPPING[resourceType].toLowerCase()
      } permissions`,
      resourceType,
      showAddPermissionModal: true,
      initialPermissionState: { ...prevState.initialPermissionState, canView: true },
      initialPermissionStateDs: { ...prevState.initialPermissionStateDs, canUse: !isEndUserGroup, canRunQuery: true },
      initialPermissionStateTjdb: { ...TOOLJET_DB.emptyState, canUse: !isEndUserGroup },
      initialPermissionStateFolder: { ...prevState.initialPermissionStateFolder, canViewApps: true },
      initialPermissionStateWorkflowFolder: { ...prevState.initialPermissionStateWorkflowFolder, canViewApps: true },
      initialPermissionStateModuleFolder: { ...prevState.initialPermissionStateModuleFolder, canViewApps: true },
      isAll: true,
      selectedEnvironments: defaultEnvironments,
    }));
  };

  closeAddPermissionModal = () => {
    this.setState({
      currentEditingPermissions: null,
      modalTitle: 'Add apps permissions',
      showAddPermissionModal: false,
      modalType: 'add',
      isAll: false,
      isCustom: false,
      newPermissionName: '',
      initialPermissionState: {
        canEdit: false,
        canView: false,
        hideFromDashboard: false,
      },
      initialPermissionStateDs: {
        canUse: false,
        canConfigure: false,
        canRunQuery: true,
      },
      initialPermissionStateFolder: {
        canEditFolder: false,
        canEditApps: false,
        canViewApps: false,
      },
      initialPermissionStateWorkflowFolder: {
        canEditFolder: false,
        canEditApps: false,
        canViewApps: false,
      },
      initialPermissionStateModuleFolder: {
        canEditFolder: false,
        canEditApps: false,
        canViewApps: false,
      },
      initialPermissionStateTjdb: TOOLJET_DB.emptyState,
      selectedResources: [],
      selectedEnvironments: [],
      resourceType: '',
      hasChanges: false,
    });
  };

  setSelectedResources = (values) => {
    this.setState({ selectedResources: values }, () => {
      const hasChanges = this.hasStateChanged(this.state);
      this.setState({ hasChanges });
    });
  };

  handleAutoRoleChangeModalClose = () => {
    this.setState({
      showAutoRoleChangeModal: false,
      autoRoleChangeModalMessage: '',
      autoRoleChangeModalList: [],
      autoRoleChangeMessageType: '',
      updateParam: {},
      isLoading: false,
      updatingPermission: {},
      updateType: '',
    });
  };
  handleConfirmAutoRoleChangeGroupUpdate = () => {
    this.updateGranularPermissions(true);
    this.handleAutoRoleChangeModalClose();
  };

  hasStateChanged = (newState) => {
    const { type } = this.state.initialState;

    const selectedItems = this.state.initialState?.selectedResources;
    const newSelectedItems = newState.selectedResources;
    const accessLevelVariant = ACCESS_LEVEL_VARIANT_BY_TYPE[type];
    const newPermissionState = newState.initialPermissionState;

    const permissionStateChanged = accessLevelVariant
      ? accessLevelChanged(
          accessLevelVariant,
          this.state.initialState[accessLevelVariant.stateKey],
          newState[accessLevelVariant.stateKey]
        )
      : this.state.initialState.initialPermissionState?.canEdit !== newPermissionState?.canEdit ||
        newPermissionState?.canView !== this.state.initialState.initialPermissionState?.canView ||
        newPermissionState?.hideFromDashboard !== this.state.initialState.initialPermissionState?.hideFromDashboard;

    const selectedItemsChanged = JSON.stringify(selectedItems) !== JSON.stringify(newSelectedItems);
    const isAllChanged = this.state.initialState.isAll !== newState.isAll;
    const selectedEnvironmentsChanged =
      JSON.stringify(this.state.initialState?.selectedEnvironments) !== JSON.stringify(newState.selectedEnvironments);

    if (newState.isAll === false && newSelectedItems?.length === 0) {
      return false;
    }

    const permissionNameChanged = this.state.initialState?.newPermissionName !== newState?.newPermissionName;

    return (
      permissionStateChanged ||
      selectedItemsChanged ||
      isAllChanged ||
      permissionNameChanged ||
      selectedEnvironmentsChanged
    );
  };

  updateState = (stateUpdater) => {
    this.setState(
      (prevState) => {
        const newState = stateUpdater(prevState);
        return newState;
      },
      () => {
        const hasChanges = this.hasStateChanged(this.state);
        this.setState({ hasChanges });
      }
    );
  };

  handleConfirmAutoRoleChangeOnlyGroupUpdate = () => {
    const { updateParam, updatingPermission } = this.state;
    this.updateOnlyGranularPermissions(updatingPermission, updateParam, true);
    this.handleAutoRoleChangeModalClose();
  };

  isGroupAdminReadOnly = () => {
    const s = authenticationService.currentSessionValue;
    return !!s?.is_group_admin && !s?.admin;
  };

  getIsEditable = (isBasicPlan, isFeatureEnabled) => {
    if (isBasicPlan && isFeatureEnabled) {
      throw new Error('Invalid State: Basic plan should not have access to granular permissions feature');
    }

    if (this.isGroupAdminReadOnly()) return false;

    return !isBasicPlan && isFeatureEnabled;
  };

  render() {
    const {
      showAddPermissionModal,
      isCustom,
      granularPermissions,
      isLoading,
      modalTitle,
      modalType,
      newPermissionName,
      showAutoRoleChangeModal,
      autoRoleChangeModalList,
      autoRoleChangeMessageType,
      updateType,
      deleteConfirmationModal,
      deletingPermissions,
      resourceType,
      hasChanges,
    } = this.state;

    const { addableDs = [], resourcesOptions } = this.props;

    const currentGroupPermission = this.props?.groupPermission;

    const isRoleGroup = currentGroupPermission.name == 'admin';
    const showPermissionInfo = currentGroupPermission.name == 'admin' || currentGroupPermission.name == 'end-user';
    // Adding a data-source permission that grants nothing (no builder access, no restriction) is a no-op; block it.
    // Edit left alone: legacy all-false end-user rows must stay editable (resource list).
    const addingVariant = modalType === 'add' && ACCESS_LEVEL_VARIANT_BY_TYPE[resourceType];
    const addingState = addingVariant && this.state[addingVariant.stateKey];
    const isEmptyAccessLevelPermission =
      !!addingVariant &&
      !addingState?.canUse &&
      !addingState?.[addingVariant.fullAccess.key] &&
      addingState?.canRunQuery !== false;
    const addPermissionTooltipMessage = !newPermissionName
      ? 'Please input permissions name'
      : isCustom && this.getSelectedResources().length === 0
        ? 'Please select apps or select all apps option'
        : isEmptyAccessLevelPermission
          ? 'Select an access level or restrict query run'
          : '';
    const isBasicPlan = this.props.isBasicPlan;
    const disableEditUpdate = currentGroupPermission.name == 'end-user' || isBasicPlan;

    return (
      <div>
        <ConfirmDialog
          show={deleteConfirmationModal}
          message={'This permission will be permanently deleted. Do you want to continue?'}
          confirmButtonLoading={deletingPermissions}
          onConfirm={() => this.deleteGranularPermissions()}
          onCancel={() => {
            this.setState({ deleteConfirmationModal: false, deletingPermissions: false });
          }}
          darkMode={this.props.darkMode}
        />
        <ChangeRoleModal
          showAutoRoleChangeModal={showAutoRoleChangeModal}
          autoRoleChangeModalList={autoRoleChangeModalList}
          autoRoleChangeMessageType={autoRoleChangeMessageType}
          handleAutoRoleChangeModalClose={this.handleAutoRoleChangeModalClose}
          handleConfirmation={
            updateType === 'ONLY_PERMISSIONS'
              ? this.handleConfirmAutoRoleChangeOnlyGroupUpdate
              : this.handleConfirmAutoRoleChangeGroupUpdate
          }
          darkMode={this.props.darkMode}
          isLoading={isLoading}
        />
        {showAddPermissionModal && (
          <AddEditResourcePermissionsModal
            handleClose={this.closeAddPermissionModal}
            handleConfirm={
              modalType === 'add'
                ? this.createGranularPermissions
                : () => {
                    this.updateGranularPermissions();
                  }
            }
            updateParentState={this.updateState}
            resourceType={resourceType}
            currentState={this.state}
            show={showAddPermissionModal}
            title={
              <div className="my-3 permission-manager-title" data-cy="modal-title">
                <span className="font-weight-500">
                  <SolidIcon
                    name={
                      resourceType === RESOURCE_TYPE.APPS
                        ? 'apps'
                        : resourceType === RESOURCE_TYPE.MODULES
                          ? 'modules'
                          : resourceType === RESOURCE_TYPE.WORKFLOWS
                            ? 'workflows'
                            : resourceType === RESOURCE_TYPE.TOOLJET_DB_TABLES
                              ? 'table'
                              : 'datasource'
                    }
                    fill="var(--slate8)"
                  />
                </span>
                <div className="tj-text-md font-weight-500 modal-name" data-cy="modal-title">
                  {modalTitle}
                </div>
                {modalType === 'edit' && !isRoleGroup && (
                  <div className="delete-icon-cont">
                    <ButtonSolid
                      leftIcon="delete"
                      iconWidth="15px"
                      className="icon-class"
                      variant="tertiary"
                      onClick={() => {
                        this.setState({
                          deleteConfirmationModal: true,
                          showAddPermissionModal: false,
                        });
                      }}
                      data-cy="delete-button"
                    />
                  </div>
                )}
              </div>
            }
            confirmBtnProps={{
              title: `${modalType === 'edit' ? 'Update' : 'Add'}`,
              iconLeft: 'plus',
              disabled:
                (modalType === 'add' && !newPermissionName) ||
                (modalType === 'edit' && !hasChanges) ||
                (isCustom && this.getSelectedResources().length === 0) ||
                isEmptyAccessLevelPermission,
              tooltipMessage: addPermissionTooltipMessage,
            }}
            disableBuilderLevelUpdate={disableEditUpdate}
            selectedApps={this.getSelectedResources()}
            setSelectedApps={(values) => this.setSelectedResources(values)}
            addableApps={this.getAddableResources(resourceType)}
            selectedEnvironments={this.state.selectedEnvironments}
            setSelectedEnvironments={(values) => {
              this.setState({ selectedEnvironments: values }, () => {
                const hasChanges = this.hasStateChanged(this.state);
                this.setState({ hasChanges });
              });
            }}
            darkMode={this.props.darkMode}
            groupName={currentGroupPermission.name}
            groupType={currentGroupPermission.type}
            isBuilderLevel={currentGroupPermission.isBuilderLevel}
            hasEndUsers={this.props.hasEndUsers}
            isBasicPlan={isBasicPlan}
          />
        )}
        {this.state.showEmptyResourceContainer && !isLoading ? (
          <div className="empty-container">
            <div className="icon-container" data-cy="empty-page-svg">
              <SolidIcon name="granularaccess" />
            </div>
            <p className="my-2 tj-text-md font-weight-500" data-cy="empty-page-title">
              No permissions added yet
            </p>
            <p className="tj-text-xsm mb-2" data-cy="empty-page-info-text">
              Add assets to configure granular, asset-level permissions for this user group
            </p>
            <div className="menu">
              <AddResourcePermissionsMenu
                openAddPermissionModal={this.openAddPermissionModal}
                resourcesOptions={resourcesOptions}
                currentGroupPermission={currentGroupPermission}
                darkMode={this.props.darkMode}
                isEditable={this.getIsEditable(isBasicPlan, this.props.isFeatureEnabled)}
              />
            </div>
          </div>
        ) : (
          <>
            {showPermissionInfo && this.showPermissionText(currentGroupPermission)}
            <div className="manage-granular-permission-header">
              <p data-cy="name-header" className="tj-text-xsm">
                {'Name'}
              </p>
              <p data-cy="permissions-header" className="tj-text-xsm">
                {'Permission'}
              </p>
              <p data-cy="environment-header" className="tj-text-xsm">
                {'Environment'}
              </p>
              <p data-cy="resource-header" className="tj-text-xsm">
                {'Resource'}
              </p>
            </div>
            <div className={showPermissionInfo ? 'permission-body-one' : 'permission-body-two'}>
              {isLoading ? (
                <div
                  className="d-flex justify-content-center align-items-center"
                  style={{ height: 'calc(100vh - 470px)' }}
                >
                  <Spinner variant="primary" />
                </div>
              ) : (
                <>
                  {[...granularPermissions]
                    .sort((a, b) => {
                      // Define the desired order: Apps, Modules, Data Sources, Workflows, Folders
                      const order = [
                        RESOURCE_TYPE.APPS,
                        RESOURCE_TYPE.MODULES,
                        RESOURCE_TYPE.DATA_SOURCES,
                        RESOURCE_TYPE.TOOLJET_DB_TABLES,
                        RESOURCE_TYPE.WORKFLOWS,
                        RESOURCE_TYPE.FOLDERS,
                        RESOURCE_TYPE.WORKFLOW_FOLDERS,
                        RESOURCE_TYPE.MODULE_FOLDERS,
                        RESOURCE_TYPE.DATA_SOURCE_FOLDERS,
                      ];
                      return order.indexOf(a.type) - order.indexOf(b.type);
                    })
                    .map((permissions) => {
                      return this.renderResourcePermissions({
                        permissions,
                        currentGroupPermission,
                        isEditable: this.getIsEditable(isBasicPlan, this.props.isFeatureEnabled),
                      });
                    })}
                </>
              )}
            </div>
          </>
        )}
        {!this.state.showEmptyResourceContainer && (
          <div className="side-button-cont">
            <AddResourcePermissionsMenu
              openAddPermissionModal={this.openAddPermissionModal}
              resourcesOptions={resourcesOptions}
              currentGroupPermission={currentGroupPermission}
              isEditable={this.getIsEditable(isBasicPlan, this.props.isFeatureEnabled)}
              darkMode={this.props.darkMode}
            />
          </div>
        )}
      </div>
    );
  }
}

export default withTranslation()(BaseManageGranularAccess);
