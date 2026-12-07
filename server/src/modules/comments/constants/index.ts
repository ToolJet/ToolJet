export enum FEATURE_KEY {
  LIST_THREADS = 'list_threads',
  GET_THREAD = 'get_thread',
  CREATE_THREAD = 'create_thread',
  UPDATE_THREAD_STATUS = 'update_thread_status',
  UPDATE_THREAD_ANCHOR = 'update_thread_anchor',
  DELETE_THREAD = 'delete_thread',
  CREATE_COMMENT = 'create_comment',
  UPDATE_COMMENT = 'update_comment',
  DELETE_COMMENT = 'delete_comment',
}

/** What users with view access to the app may do: read threads, nothing else. */
export const READ_FEATURES = [FEATURE_KEY.LIST_THREADS, FEATURE_KEY.GET_THREAD];

/** What users with edit access to the app may do. Author-only rules (editing a comment) are checked in the service. */
export const ALL_FEATURES = Object.values(FEATURE_KEY);
