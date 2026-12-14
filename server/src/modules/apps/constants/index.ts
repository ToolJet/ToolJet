export enum FEATURE_KEY {
  CREATE = 'APP_CREATE',
  UPDATE = 'APP_UPDATE',
  UPDATE_ICON = 'updateIcon',
  DELETE = 'APP_DELETE',
  GET = 'get',
  VALIDATE_PRIVATE_APP_ACCESS = 'validate_private_app_access',
  VALIDATE_RELEASED_APP_ACCESS = 'validate_released_app_access',
  GET_ASSOCIATED_TABLES = 'get_associated_tables',
  GET_ONE = 'get_one',
  GET_BY_SLUG = 'APP_VIEW',
  RELEASE = 'release',
  APP_PUBLIC_UPDATE = 'app_public_update',
  GET_APP_AUTHENTICATION_CONFIG = 'get_app_authentication_config',
  GET_RESTRICTED_ACCESS_INFO = 'get_restricted_access_info',
  CREATE_APP_V2 = 'CREATE_APP_V2',
  LIST_APPS_V2 = 'LIST_APPS_V2',
  GET_APP_V2 = 'GET_APP_V2',
  UPDATE_APP_V2 = 'UPDATE_APP_V2',
  DELETE_APP_V2 = 'DELETE_APP_V2',
  LIST_WORKFLOWS_V2 = 'LIST_WORKFLOWS_V2',
  GET_WORKFLOW_V2 = 'GET_WORKFLOW_V2',
  UPDATE_WORKFLOW_V2 = 'UPDATE_WORKFLOW_V2',
  DELETE_WORKFLOW_V2 = 'DELETE_WORKFLOW_V2',
  RELEASE_APP_VERSION_V2 = 'RELEASE_APP_VERSION_V2',
  RELEASE_MODULE_VERSION_V2 = 'RELEASE_MODULE_VERSION_V2',
  RELEASE_WORKFLOW_VERSION_V2 = 'RELEASE_WORKFLOW_VERSION_V2',
}

export enum APP_TYPES {
  FRONT_END = 'front-end',
  WORKFLOW = 'workflow',
  MODULE = 'module',
}

// The v2 path parameter that names a resource of each type.
export const V2_APP_IDENTIFIER_PARAM: Record<APP_TYPES, string> = {
  [APP_TYPES.FRONT_END]: 'appIdentifier',
  [APP_TYPES.MODULE]: 'moduleIdentifier',
  [APP_TYPES.WORKFLOW]: 'workflowIdentifier',
};

export const APPS_PAGE_SIZE = 9;

export enum LayoutDimensionUnits {
  COUNT = 'count',
  PERCENT = 'percent',
}

export const RELEASE_VERSION_V2_FEATURES: Record<APP_TYPES, FEATURE_KEY> = {
  [APP_TYPES.FRONT_END]: FEATURE_KEY.RELEASE_APP_VERSION_V2,
  [APP_TYPES.MODULE]: FEATURE_KEY.RELEASE_MODULE_VERSION_V2,
  [APP_TYPES.WORKFLOW]: FEATURE_KEY.RELEASE_WORKFLOW_VERSION_V2,
};

// The dashboard's release key also grants releasing a version through External API v2.
export const RELEASE_KEYS = [FEATURE_KEY.RELEASE, ...Object.values(RELEASE_VERSION_V2_FEATURES)];
