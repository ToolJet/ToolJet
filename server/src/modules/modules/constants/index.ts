export enum FEATURE_KEY {
  CREATE_MODULE = 'create-module',
  DELETE_MODULE = 'delete-module',
  UPDATE_MODULE = 'update-module',
  IMPORT_MODULE = 'import-module',
  EXPORT_MODULE = 'export-module',
  CLONE_MODULE = 'clone-module',
  CREATE_MODULE_V2 = 'CREATE_MODULE_V2',
  LIST_MODULES_V2 = 'LIST_MODULES_V2',
  GET_MODULE_V2 = 'GET_MODULE_V2',
  UPDATE_MODULE_V2 = 'UPDATE_MODULE_V2',
  DELETE_MODULE_V2 = 'DELETE_MODULE_V2',
  IMPORT_MODULE_V2 = 'IMPORT_MODULE_V2',
  EXPORT_MODULE_V2 = 'EXPORT_MODULE_V2',
}

/**
 * Audit log action types for module version operations.
 * Used by version/app services to override the default APP_* audit keys
 * when the operation targets a module.
 */
export const MODULE_VERSION_AUDIT_KEYS: Record<string, string> = {
  CREATE: 'MODULE_VERSION_CREATE',
  DELETE: 'MODULE_VERSION_DELETE',
  SAVE: 'MODULE_VERSION_SAVE',
  PROMOTE: 'MODULE_VERSION_PROMOTE',
  RELEASE: 'MODULE_VERSION_RELEASE',
};
