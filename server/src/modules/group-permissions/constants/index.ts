import { CreateDefaultGroupObject } from '../types';
import { CreateResourcePermissionObject } from '../types/granular_permissions';
import { UserPermissions } from '@modules/ability/types';

export enum GROUP_PERMISSIONS_TYPE {
  DEFAULT = 'default',
  CUSTOM_GROUP = 'custom',
}

export enum USER_ROLE {
  END_USER = 'end-user',
  ADMIN = 'admin',
  BUILDER = 'builder',
}

export const roleGroupFor = (p: UserPermissions): USER_ROLE =>
  p.isAdmin ? USER_ROLE.ADMIN : p.isEndUser ? USER_ROLE.END_USER : USER_ROLE.BUILDER;

export const HUMANIZED_USER_LIST = ['End-user', 'Builder', 'Admin'];

// Tiebreak for getUserRole() when a user holds several DEFAULT groups: elevate, never demote.
export const USER_ROLE_PRECEDENCE: USER_ROLE[] = [USER_ROLE.ADMIN, USER_ROLE.BUILDER, USER_ROLE.END_USER];

export enum ResourceType {
  APP = 'app',
  DATA_SOURCE = 'data_source',
  WORKFLOWS = 'workflow',
  FOLDER = 'folder',
  MODULE = 'module',
  WORKFLOW_FOLDER = 'workflow_folder',
  MODULE_FOLDER = 'module_folder',
  DATA_SOURCE_FOLDER = 'data_source_folder',
}

export const DEFAULT_GROUP_PERMISSIONS = {
  ADMIN: {
    name: USER_ROLE.ADMIN,
    type: GROUP_PERMISSIONS_TYPE.DEFAULT,
    appCreate: true,
    appDelete: true,
    folderCreate: true,
    folderDelete: true,
    workflowFolderCreate: true,
    workflowFolderDelete: true,
    workflowCreate: true,
    workflowDelete: true,
    moduleCreate: true,
    moduleDelete: true,
    moduleFolderCreate: true,
    moduleFolderDelete: true,
    dataSourceFolderCreate: true,
    dataSourceFolderDelete: true,
    orgConstantCRUD: true,
    tjdbCRUD: true,
    dataSourceCreate: true,
    dataSourceDelete: true,
    isBuilderLevel: true,
    appPromote: true,
    appRelease: true,
    modulePromote: true,
    moduleRelease: true,
    patCreate: true,
    patRevoke: true,
  },
  BUILDER: {
    name: USER_ROLE.BUILDER,
    type: GROUP_PERMISSIONS_TYPE.DEFAULT,
    appCreate: true,
    appDelete: true,
    folderCreate: true,
    folderDelete: true,
    workflowFolderCreate: true,
    workflowFolderDelete: true,
    workflowCreate: true,
    workflowDelete: true,
    moduleCreate: true,
    moduleDelete: true,
    moduleFolderCreate: true,
    moduleFolderDelete: true,
    dataSourceFolderCreate: true,
    dataSourceFolderDelete: true,
    orgConstantCRUD: true,
    tjdbCRUD: true,
    dataSourceCreate: true,
    dataSourceDelete: true,
    isBuilderLevel: true,
    appPromote: true,
    appRelease: true,
    modulePromote: true,
    moduleRelease: true,
    patCreate: true,
    patRevoke: true,
  },
  END_USER: {
    name: USER_ROLE.END_USER,
    type: GROUP_PERMISSIONS_TYPE.DEFAULT,
    appCreate: false,
    appDelete: false,
    workflowCreate: false,
    workflowDelete: false,
    folderCreate: false,
    folderDelete: false,
    workflowFolderCreate: false,
    workflowFolderDelete: false,
    orgConstantCRUD: false,
    tjdbCRUD: false,
    dataSourceCreate: false,
    dataSourceDelete: false,
    isBuilderLevel: false,
    appPromote: false,
    appRelease: false,
    modulePromote: false,
    moduleRelease: false,
    patCreate: false,
    patRevoke: false,
  },
} as Record<string, CreateDefaultGroupObject>;

export const DEFAULT_RESOURCE_PERMISSIONS = {
  [USER_ROLE.ADMIN]: {
    [ResourceType.APP]: {
      canEdit: true,
      canView: false,
      hideFromDashboard: false,
      canAccessDevelopment: true,
      canAccessStaging: true,
      canAccessProduction: true,
      canAccessReleased: true,
    },
    [ResourceType.DATA_SOURCE]: {
      action: {
        canConfigure: true,
        canUse: false,
      },
    },
    [ResourceType.WORKFLOWS]: {
      canEdit: true,
      canView: false,
    },
    [ResourceType.FOLDER]: {
      // Radio button selection: Admin has "Edit folder" permission
      // Only set the selected permission level to true; implied permissions are derived at runtime
      canEditFolder: true,
      canEditApps: false,
      canViewApps: false,
    },
    [ResourceType.MODULE]: {
      canEdit: true,
      canView: false,
    },
    [ResourceType.WORKFLOW_FOLDER]: {
      // Radio button selection: Admin has "Edit folder" permission
      // Only set the selected permission level to true; implied permissions are derived at runtime
      canEditFolder: true,
      canEditApps: false,
      canViewApps: false,
    },
    [ResourceType.MODULE_FOLDER]: {
      canEditFolder: true,
      canEditApps: false,
      canViewApps: false,
    },
    [ResourceType.DATA_SOURCE_FOLDER]: {
      canEditFolder: true,
      canEditApps: false,
      canViewApps: false,
    },
  },
  [USER_ROLE.END_USER]: {
    [ResourceType.APP]: {
      canEdit: false,
      canView: true,
      hideFromDashboard: false,
      canAccessDevelopment: false,
      canAccessStaging: false,
      canAccessProduction: false,
      canAccessReleased: true,
    },
    [ResourceType.WORKFLOWS]: {
      canEdit: false,
      canView: true,
    },
    [ResourceType.FOLDER]: {
      canEditFolder: false,
      canEditApps: false,
      canViewApps: true,
      canAccessDevelopment: false,
      canAccessStaging: false,
      canAccessProduction: false,
      canAccessReleased: true,
    },
    [ResourceType.WORKFLOW_FOLDER]: {
      canEditFolder: false,
      canEditApps: false,
      canViewApps: true,
    },
  },
  [USER_ROLE.BUILDER]: {
    [ResourceType.APP]: {
      canEdit: true,
      canView: false,
      hideFromDashboard: false,
      canAccessDevelopment: true,
      canAccessStaging: true,
      canAccessProduction: false,
      canAccessReleased: true,
    },
    [ResourceType.DATA_SOURCE]: {
      action: {
        canConfigure: true,
        canUse: false,
        canAccessDevelopment: true,
        canAccessStaging: true,
        canAccessProduction: false,
      },
    },
    [ResourceType.WORKFLOWS]: {
      canEdit: true,
      canView: false,
    },
    [ResourceType.FOLDER]: {
      canEditFolder: true,
      canEditApps: false,
      canViewApps: false,
      canAccessDevelopment: true,
      canAccessStaging: true,
      canAccessProduction: false,
      canAccessReleased: true,
    },
    [ResourceType.MODULE]: {
      canEdit: true,
      canView: false,
      canAccessDevelopment: true,
      canAccessStaging: true,
      canAccessProduction: false,
      canAccessReleased: true,
    },
    [ResourceType.WORKFLOW_FOLDER]: {
      canEditFolder: true,
      canEditApps: false,
      canViewApps: false,
    },
    [ResourceType.MODULE_FOLDER]: {
      canEditFolder: true,
      canEditApps: false,
      canViewApps: false,
      canAccessDevelopment: true,
      canAccessStaging: true,
      canAccessProduction: false,
      canAccessReleased: true,
    },
    [ResourceType.DATA_SOURCE_FOLDER]: {
      canEditFolder: true,
      canEditApps: false,
      canViewApps: false,
      canAccessDevelopment: true,
      canAccessStaging: true,
      canAccessProduction: false,
    },
  },
} as Record<USER_ROLE, Record<ResourceType, CreateResourcePermissionObject<any>>>;

export enum FEATURE_KEY {
  CREATE = 'create',
  GET_ONE = 'get_a_group',
  GET_ALL = 'get_all_groups',
  UPDATE = 'update',
  DELETE = 'delete',
  DUPLICATE = 'duplicate',
  ADD_GROUP_USER = 'add_group_user',
  GET_ALL_GROUP_USER = 'get_all_group_user',
  DELETE_GROUP_USER = 'delete_group_user',
  GET_ADDABLE_USERS = 'get_addable_group_user',
  GET_ADDABLE_APPS = 'get_addable_apps',
  GET_ADDABLE_DS = 'get_addable_ds',
  CREATE_GRANULAR_APP_PERMISSIONS = 'create_granular_app_permissions',
  CREATE_GRANULAR_DATA_PERMISSIONS = 'create_granular_data_permissions',
  GET_ALL_GRANULAR_PERMISSIONS = 'get_all_granular_permissions',
  UPDATE_GRANULAR_APP_PERMISSIONS = 'update_granular_app_permissions',
  UPDATE_GRANULAR_DATA_PERMISSIONS = 'update_granular_data_permissions',
  DELETE_GRANULAR_APP_PERMISSIONS = 'delete_granular_app_permissions',
  DELETE_GRANULAR_DATA_PERMISSIONS = 'delete_granular_data_permissions',
  CREATE_GRANULAR_FOLDER_PERMISSIONS = 'create_granular_folder_permissions',
  UPDATE_GRANULAR_FOLDER_PERMISSIONS = 'update_granular_folder_permissions',
  DELETE_GRANULAR_FOLDER_PERMISSIONS = 'delete_granular_folder_permissions',
  GET_ADDABLE_FOLDERS = 'get_addable_folders',
  GET_ADDABLE_WORKFLOW_FOLDERS = 'get_addable_workflow_folders',
  CREATE_GRANULAR_WORKFLOW_FOLDER_PERMISSIONS = 'create_granular_workflow_folder_permissions',
  UPDATE_GRANULAR_WORKFLOW_FOLDER_PERMISSIONS = 'update_granular_workflow_folder_permissions',
  DELETE_GRANULAR_WORKFLOW_FOLDER_PERMISSIONS = 'delete_granular_workflow_folder_permissions',
  GET_ADDABLE_MODULE_FOLDERS = 'get_addable_module_folders',
  CREATE_GRANULAR_MODULE_FOLDER_PERMISSIONS = 'create_granular_module_folder_permissions',
  UPDATE_GRANULAR_MODULE_FOLDER_PERMISSIONS = 'update_granular_module_folder_permissions',
  DELETE_GRANULAR_MODULE_FOLDER_PERMISSIONS = 'delete_granular_module_folder_permissions',
  GET_ADDABLE_DATA_SOURCE_FOLDERS = 'get_addable_data_source_folders',
  CREATE_GRANULAR_DATA_SOURCE_FOLDER_PERMISSIONS = 'create_granular_data_source_folder_permissions',
  UPDATE_GRANULAR_DATA_SOURCE_FOLDER_PERMISSIONS = 'update_granular_data_source_folder_permissions',
  DELETE_GRANULAR_DATA_SOURCE_FOLDER_PERMISSIONS = 'delete_granular_data_source_folder_permissions',
  USER_ROLE_CHANGE = 'change_user_role',
  ASSIGN_GROUP_ADMIN = 'assign_group_admin',
  REVOKE_GROUP_ADMIN = 'revoke_group_admin',
  GET_GROUP_ADMINS = 'get_group_admins',
  GET_ADDABLE_ADMINS = 'get_addable_admins',
}
