export enum FEATURE_KEY {
  SUGGEST_USERS = 'suggest_users',
  USER_INVITE = 'user_invite',
  USER_BULK_UPLOAD = 'user_bulk_upload',
  USER_ARCHIVE = 'user_archive',
  USER_ARCHIVE_ALL = 'user_archive_all',
  USER_UNARCHIVE_ALL = 'user_unarchive_all',
  USER_UPDATE = 'user_update',
  USER_UNARCHIVE = 'user_unarchive',
  VIEW_ALL_USERS = 'view_all_users',

  UPDATE_USER_V2 = 'UPDATE_USER_V2',
  ARCHIVE_USER_V2 = 'ARCHIVE_USER_V2',
  UNARCHIVE_USER_V2 = 'UNARCHIVE_USER_V2',
}

export const MAX_ROW_COUNT = 500;

export const MAX_CLOUD_WORKSPACES_PER_USER = 5;
