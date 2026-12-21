import { GroupPermissions } from '@entities/group_permissions.entity';
import { FEATURE_KEY, GROUP_PERMISSIONS_TYPE, USER_ROLE } from '../constants';
import { FeatureConfig } from '@modules/app/types';
import { MODULES } from '@modules/app/constants/modules';

export interface CreateDefaultGroupObject {
  type?: GROUP_PERMISSIONS_TYPE;
  name: string;
  appCreate?: boolean;
  appDelete?: boolean;
  workflowCreate?: boolean;
  workflowDelete?: boolean;
  folderCreate?: boolean;
  folderDelete?: boolean;
  moduleCreate?: boolean;
  moduleDelete?: boolean;
  workflowFolderCreate?: boolean;
  workflowFolderDelete?: boolean;
  moduleFolderCreate?: boolean;
  moduleFolderDelete?: boolean;
  orgConstantCRUD?: boolean;
  tjdbCRUD?: boolean;
  dataSourceCreate?: boolean;
  dataSourceDelete?: boolean;
}

export interface GranularPermissionQuerySearchParam {
  [key: string]: SearchParamItem | boolean | string | number;
  name?: SearchParamItem;
  type?: string;
  groupId?: string;
  filterDataSource?: boolean;
}
interface SearchParamItem {
  value: string;
  useLike: boolean;
}

export interface GetUsersResponse {
  groupPermissions: GroupPermissions[];
  length: number;
}

export interface UpdateGroupObject {
  id: string;
  organizationId: string;
}

export interface AddUserRoleObject {
  role: USER_ROLE;
  userId: string;
}

interface Features {
  [FEATURE_KEY.ADD_GROUP_USER]: FeatureConfig;
  [FEATURE_KEY.CREATE]: FeatureConfig;
  [FEATURE_KEY.DELETE]: FeatureConfig;
  [FEATURE_KEY.DELETE_GROUP_USER]: FeatureConfig;
  [FEATURE_KEY.DUPLICATE]: FeatureConfig;
  [FEATURE_KEY.GET_ADDABLE_USERS]: FeatureConfig;
  [FEATURE_KEY.GET_ONE]: FeatureConfig;
  [FEATURE_KEY.GET_ALL]: FeatureConfig;
  [FEATURE_KEY.UPDATE]: FeatureConfig;
  [FEATURE_KEY.GET_ALL_GROUP_USER]: FeatureConfig;
  [FEATURE_KEY.DELETE_GRANULAR_APP_PERMISSIONS]: FeatureConfig;
  [FEATURE_KEY.DELETE_GRANULAR_DATA_PERMISSIONS]: FeatureConfig;
  [FEATURE_KEY.CREATE_GRANULAR_APP_PERMISSIONS]: FeatureConfig;
  [FEATURE_KEY.CREATE_GRANULAR_DATA_PERMISSIONS]: FeatureConfig;
  [FEATURE_KEY.GET_ALL_GRANULAR_PERMISSIONS]: FeatureConfig;
  [FEATURE_KEY.GET_ADDABLE_APPS]: FeatureConfig;
  [FEATURE_KEY.UPDATE_GRANULAR_APP_PERMISSIONS]: FeatureConfig;
  [FEATURE_KEY.UPDATE_GRANULAR_DATA_PERMISSIONS]: FeatureConfig;
  [FEATURE_KEY.GET_ADDABLE_DS]: FeatureConfig;
  [FEATURE_KEY.USER_ROLE_CHANGE]: FeatureConfig;
  [FEATURE_KEY.CREATE_GRANULAR_FOLDER_PERMISSIONS]: FeatureConfig;
  [FEATURE_KEY.UPDATE_GRANULAR_FOLDER_PERMISSIONS]: FeatureConfig;
  [FEATURE_KEY.DELETE_GRANULAR_FOLDER_PERMISSIONS]: FeatureConfig;
  [FEATURE_KEY.GET_ADDABLE_FOLDERS]: FeatureConfig;
  [FEATURE_KEY.CREATE_GRANULAR_WORKFLOW_FOLDER_PERMISSIONS]: FeatureConfig;
  [FEATURE_KEY.UPDATE_GRANULAR_WORKFLOW_FOLDER_PERMISSIONS]: FeatureConfig;
  [FEATURE_KEY.DELETE_GRANULAR_WORKFLOW_FOLDER_PERMISSIONS]: FeatureConfig;
  [FEATURE_KEY.GET_ADDABLE_WORKFLOW_FOLDERS]: FeatureConfig;
  [FEATURE_KEY.CREATE_GRANULAR_MODULE_FOLDER_PERMISSIONS]: FeatureConfig;
  [FEATURE_KEY.UPDATE_GRANULAR_MODULE_FOLDER_PERMISSIONS]: FeatureConfig;
  [FEATURE_KEY.DELETE_GRANULAR_MODULE_FOLDER_PERMISSIONS]: FeatureConfig;
  [FEATURE_KEY.GET_ADDABLE_MODULE_FOLDERS]: FeatureConfig;
  [FEATURE_KEY.CREATE_GRANULAR_DATA_SOURCE_FOLDER_PERMISSIONS]: FeatureConfig;
  [FEATURE_KEY.UPDATE_GRANULAR_DATA_SOURCE_FOLDER_PERMISSIONS]: FeatureConfig;
  [FEATURE_KEY.DELETE_GRANULAR_DATA_SOURCE_FOLDER_PERMISSIONS]: FeatureConfig;
  [FEATURE_KEY.GET_ADDABLE_DATA_SOURCE_FOLDERS]: FeatureConfig;
  [FEATURE_KEY.ASSIGN_GROUP_ADMIN]: FeatureConfig;
  [FEATURE_KEY.REVOKE_GROUP_ADMIN]: FeatureConfig;
  [FEATURE_KEY.GET_GROUP_ADMINS]: FeatureConfig;
  [FEATURE_KEY.GET_ADDABLE_ADMINS]: FeatureConfig;
  [FEATURE_KEY.CREATE_GROUP_V2]: FeatureConfig;
  [FEATURE_KEY.LIST_GROUPS_V2]: FeatureConfig;
  [FEATURE_KEY.GET_GROUP_V2]: FeatureConfig;
  [FEATURE_KEY.UPDATE_GROUP_V2]: FeatureConfig;
  [FEATURE_KEY.DELETE_GROUP_V2]: FeatureConfig;
  [FEATURE_KEY.ADD_GROUP_USER_V2]: FeatureConfig;
  [FEATURE_KEY.BULK_ADD_GROUP_USERS_V2]: FeatureConfig;
  [FEATURE_KEY.LIST_GROUP_USERS_V2]: FeatureConfig;
  [FEATURE_KEY.REMOVE_GROUP_USER_V2]: FeatureConfig;
}

export interface FeaturesConfig {
  [MODULES.GROUP_PERMISSIONS]: Features;
}
