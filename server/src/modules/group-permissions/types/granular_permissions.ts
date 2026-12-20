import { GranularPermissions } from '@entities/granular_permissions.entity';
import { ResourceType } from '../constants';
import { CreateGranularPermissionDto, UpdateGranularPermissionDto } from '../dto/granular-permissions';
import { GroupPermissions } from '@entities/group_permissions.entity';
import { APP_TYPES } from '@modules/apps/constants';

export interface AddableResourceItem {
  name: string;
  id: string;
  type?: APP_TYPES;
}
type CreateResourcePermissionMap = {
  [ResourceType.APP]: CreateAppsPermissionsObject;
  [ResourceType.DATA_SOURCE]: CreateDataSourcePermissionsObject;
  [ResourceType.WORKFLOWS]: CreateWorkflowPermissionsObject;
  [ResourceType.FOLDER]: CreateFolderPermissionsObject;
  // Modules reuse the apps permission shape (Edit→canEdit, Build-with→canView).
  [ResourceType.MODULE]: CreateAppsPermissionsObject;
  [ResourceType.WORKFLOW_FOLDER]: CreateFolderPermissionsObject;
  [ResourceType.MODULE_FOLDER]: CreateFolderPermissionsObject;
  [ResourceType.DATA_SOURCE_FOLDER]: CreateFolderPermissionsObject;
};

export type CreateResourcePermissionObject<T extends ResourceType> = CreateResourcePermissionMap[T];

export interface CreateBaseAppsPermissionsObject {
  canEdit?: boolean;
  canView?: boolean;
  appType?: APP_TYPES;
  resourcesToAdd?: GranularPermissionAddResourceItems<ResourceType.APP | ResourceType.WORKFLOWS>;
}
export interface CreateAppsPermissionsObject extends CreateBaseAppsPermissionsObject {
  hideFromDashboard?: boolean;
  canAccessDevelopment?: boolean;
  canAccessStaging?: boolean;
  canAccessProduction?: boolean;
  canAccessReleased?: boolean;
  resourcesToAdd?: GranularPermissionAddResourceItems<ResourceType.APP>;
}

export interface CreateWorkflowPermissionsObject extends CreateBaseAppsPermissionsObject {
  resourcesToAdd?: GranularPermissionAddResourceItems<ResourceType.WORKFLOWS>;
}

export interface CreateDataSourcePermissionsObject {
  action?: DataSourcesGroupPermissionsActions;
  resourcesToAdd?: GranularPermissionAddResourceItems<ResourceType.DATA_SOURCE>;
}

export interface CreateFolderPermissionsObject {
  canEditFolder?: boolean;
  canEditApps?: boolean;
  canViewApps?: boolean;
  // Data-source folders only: false restricts query-run on the folder's data sources. Ignored for
  // app/workflow/module folders. Defaults true.
  canRunQuery?: boolean;
  // Default true; data source folders ignore canAccessReleased.
  canAccessDevelopment?: boolean;
  canAccessStaging?: boolean;
  canAccessProduction?: boolean;
  canAccessReleased?: boolean;
  resourcesToAdd?: GranularPermissionAddResourceItems<ResourceType.FOLDER>;
}

export interface DataSourcesGroupPermissionsActions {
  canConfigure: boolean;
  canUse: boolean;
  canRunQuery?: boolean;
  canAccessDevelopment?: boolean;
  canAccessStaging?: boolean;
  canAccessProduction?: boolean;
}

export interface CreateGranularPermissionObject {
  createGranularPermissionDto: CreateGranularPermissionDto;
  organizationId: string;
}

type ResourceToPermissionItemMap = {
  [ResourceType.APP]: AppsPermissionAddResourceItem[];
  [ResourceType.DATA_SOURCE]: DataSourcesPermissionResourceItem[];
  [ResourceType.WORKFLOWS]: WorkflowsPermissionAddResourceItem[];
  [ResourceType.FOLDER]: FolderPermissionAddResourceItem[];
  [ResourceType.MODULE]: AppsPermissionAddResourceItem[];
  [ResourceType.WORKFLOW_FOLDER]: FolderPermissionAddResourceItem[];
  [ResourceType.MODULE_FOLDER]: FolderPermissionAddResourceItem[];
  [ResourceType.DATA_SOURCE_FOLDER]: FolderPermissionAddResourceItem[];
};

export type GranularPermissionAddResourceItems<T extends ResourceType> = ResourceToPermissionItemMap[T];

interface BaseAppsPermissionAddResourceItem {
  appId: string;
}

export type AppsPermissionAddResourceItem = BaseAppsPermissionAddResourceItem;

export type WorkflowsPermissionAddResourceItem = BaseAppsPermissionAddResourceItem;

interface BaseAppsGroupPermissionsActions {
  canEdit: boolean;
  canView: boolean;
}

interface BaseAppsPermissionAddResourceItem {
  appId: string;
}

export interface DataSourcesPermissionResourceItem {
  dataSourceId: string;
}

export interface FolderPermissionAddResourceItem {
  folderId: string;
}

export interface AppsGroupPermissionsActions extends BaseAppsGroupPermissionsActions {
  hideFromDashboard: boolean;
  canAccessDevelopment?: boolean;
  canAccessStaging?: boolean;
  canAccessProduction?: boolean;
  canAccessReleased?: boolean;
}

export type WorkflowsGroupPermissionsActions = BaseAppsGroupPermissionsActions;

export interface FoldersGroupPermissionsActions {
  canEditFolder: boolean;
  canEditApps: boolean;
  canViewApps: boolean;
  // Data-source folders only: false restricts query-run on the folder's data sources. Optional so
  // app/workflow/module folder updates need not send it.
  canRunQuery?: boolean;
  // Default true; data source folders ignore canAccessReleased.
  canAccessDevelopment?: boolean;
  canAccessStaging?: boolean;
  canAccessProduction?: boolean;
  canAccessReleased?: boolean;
}

export interface ResourcePermissionMetaData {
  granularPermissions: GranularPermissions;
  organizationId: string;
}

export interface ResourceCreateValidation {
  organizationId: string;
  groupId: string;
  isBuilderPermissions: boolean;
}

export interface UpdateGranularPermissionObject {
  group?: GroupPermissions;
  organizationId: string;
  updateGranularPermissionDto: UpdateGranularPermissionDto<any>;
}

export interface UpdateResourceGroupPermissionsObject<
  T extends
    | ResourceType.APP
    | ResourceType.DATA_SOURCE
    | ResourceType.WORKFLOWS
    | ResourceType.FOLDER
    | ResourceType.MODULE
    | ResourceType.WORKFLOW_FOLDER
    | ResourceType.MODULE_FOLDER
    | ResourceType.DATA_SOURCE_FOLDER,
> {
  group: GroupPermissions;
  granularPermissions: GranularPermissions;
  actions: ResourceGroupActions<T>;
  resourcesToAdd: GranularPermissionAddResourceItems<T>;
  resourcesToDelete: GranularPermissionDeleteResourceItems;
  allowRoleChange?: boolean;
}

export type GranularPermissionDeleteResourceItems = GranularPermissionDeleteResourceItem[];

export interface GranularPermissionDeleteResourceItem {
  id: string;
}

type ResourceActionMap = {
  [ResourceType.APP]: AppsGroupPermissionsActions;
  [ResourceType.DATA_SOURCE]: DataSourcesGroupPermissionsActions;
  [ResourceType.WORKFLOWS]: WorkflowsGroupPermissionsActions;
  [ResourceType.FOLDER]: FoldersGroupPermissionsActions;
  [ResourceType.MODULE]: AppsGroupPermissionsActions;
  [ResourceType.WORKFLOW_FOLDER]: FoldersGroupPermissionsActions;
  [ResourceType.MODULE_FOLDER]: FoldersGroupPermissionsActions;
  [ResourceType.DATA_SOURCE_FOLDER]: FoldersGroupPermissionsActions;
};

export type ResourceGroupActions<T extends ResourceType> = ResourceActionMap[T];

export interface ValidateResourceAction {
  isBuilderPermissions: boolean;
  isEnvironmentPermissions?: boolean;
  organizationId: string;
  groupId: string;
}
