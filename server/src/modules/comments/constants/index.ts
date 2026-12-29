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
export const COMMENT_SEARCH_MAX_LENGTH = 200;
export const ANCHOR_INDEX_MAX = 100000;
/** A canvas anchor's offsetY is pixels from the canvas top; the other anchors' offsets are percentages (0-100). */
export const CANVAS_OFFSET_Y_MAX = 1000000;
export const MENTIONS_MAX = 50;
/** How many people a mention search returns. */
export const PEOPLE_MAX = 10;

/** What users with edit access to the app may do; others get nothing. Author-only rules (editing a comment) are checked in the service. */
export const ALL_FEATURES = Object.values(FEATURE_KEY);
