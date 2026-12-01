export enum AppEnvironmentActions {
  VERSION_DELETED = 'version_deleted',
  ENVIROMENT_CHANGED = 'environment_changed',
}

export enum FEATURE_KEY {
  INIT = 'INIT', // For the init method
  POST_ACTION = 'POST_ACTION', // For the environmentActions method
  GET_ALL = 'GET_ALL', // For the index method (fetching all environments)
  GET_DEFAULT = 'GET_DEFAULT', // For the getDefaultEnvironment method
  GET_VERSIONS_BY_ENVIRONMENT = 'GET_VERSIONS_BY_ENVIRONMENT', // For the getVersionsByEnvironment method
  CREATE = 'CREATE', // For the create method
  UPDATE = 'UPDATE', // For the update method
  DELETE = 'DELETE', // For the delete method
  GET_BY_ID = 'GET_BY_ID', // For the getEnvironmentById method
  GET_SETUP = 'GET_SETUP',
  UPDATE_SETUP = 'UPDATE_SETUP',
}

// Copies ToolJet database tables into a newly enabled environment; the EE queue service and processor run it.
export const TJDB_ENV_SEED_QUEUE = 'tjdb-env-seed-queue';
export const TJDB_ENV_SEED_JOB = 'tjdb-env-seed';

export const PRODUCTION_DISABLED_MESSAGE = 'Production is disabled for this workspace, so nothing can be released.';
