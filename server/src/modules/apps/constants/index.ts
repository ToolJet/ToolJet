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
}

export enum APP_TYPES {
  FRONT_END = 'front-end',
  WORKFLOW = 'workflow',
  MODULE = 'module',
}

export const APPS_PAGE_SIZE = 9;

// Names, not hex: the dashboard maps each to a theme token (`--list-icon-<name>`).
export const APP_ICON_COLORS = ['purple', 'green', 'indigo', 'yellow', 'pink', 'blue', 'red'] as const;
export type AppIconColor = (typeof APP_ICON_COLORS)[number];

export enum LayoutDimensionUnits {
  COUNT = 'count',
  PERCENT = 'percent',
}

// The icons new apps rotate through (lucide names), in the order product picked them.
export const APP_ICONS = [
  'blocks',
  'briefcase-business',
  'file-text',
  'layers',
  'folder-up',
  'grid-2x2',
  'store',
  'send',
  'rows-3',
  'globe',
  'share-2',
  'shield-check',
  'sun',
  'table-2',
  'house',
  'grip-vertical',
] as const;
