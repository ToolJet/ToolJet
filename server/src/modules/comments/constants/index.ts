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
  LIST_PEOPLE = 'list_people',
}

export const ANCHOR_TYPES = ['component', 'code', 'canvas'] as const;
export const THREAD_STATUSES = ['open', 'resolved'] as const;

export const COMMENT_BODY_MAX_LENGTH = 10000;
export const MENTIONS_MAX = 50;
/** How many people a mention search returns. */
export const PEOPLE_MAX = 10;

/** What users with view access to the app may do: read threads, nothing else. */
export const READ_FEATURES = [FEATURE_KEY.LIST_THREADS, FEATURE_KEY.GET_THREAD];

/** What users with edit access to the app may do. Author-only rules (editing a comment) are checked in the service. */
export const ALL_FEATURES = Object.values(FEATURE_KEY);
