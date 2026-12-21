export enum OrganizationConstantType {
  GLOBAL = 'Global',
  SECRET = 'Secret',
  SERVER = 'Server',
}

export enum FEATURE_KEY {
  GET_DECRYPTED_CONSTANTS = 'get_decrypted', // For fetching organization constants with decrypted secret values
  GET_PUBLIC = 'get_public', // For fetching public constants
  GET_FROM_APP = 'get_from_app', // Fetch constants by app slug
  GET_FROM_ENVIRONMENT = 'get_from_environment', // Fetch constants by environment
  CREATE = 'create', // Create new organization constants
  UPDATE = 'update', // Update existing organization constants
  DELETE = 'delete', // Delete organization constants
  GET_SECRETS = 'get_secrets', //Get all secrets
  CREATE_CONSTANT_V2 = 'CREATE_CONSTANT_V2',
  LIST_CONSTANTS_V2 = 'LIST_CONSTANTS_V2',
  GET_CONSTANT_V2 = 'GET_CONSTANT_V2',
  UPDATE_CONSTANT_V2 = 'UPDATE_CONSTANT_V2',
  DELETE_CONSTANT_V2 = 'DELETE_CONSTANT_V2',
}

export const CONSTANTS_V2_FEATURE_KEYS = [
  FEATURE_KEY.CREATE_CONSTANT_V2,
  FEATURE_KEY.LIST_CONSTANTS_V2,
  FEATURE_KEY.GET_CONSTANT_V2,
  FEATURE_KEY.UPDATE_CONSTANT_V2,
  FEATURE_KEY.DELETE_CONSTANT_V2,
];
