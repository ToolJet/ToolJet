export enum FEATURE_KEY {
  GET_SETTINGS = 'GET_SETTINGS',
  UPDATE_SETTINGS = 'UPDATE_SETTINGS',
  LIST_BUCKETS = 'LIST_BUCKETS',
  CREATE_BUCKET = 'CREATE_BUCKET',
  UPDATE_BUCKET = 'UPDATE_BUCKET',
  DELETE_BUCKET = 'DELETE_BUCKET',
  LIST_OBJECTS = 'LIST_OBJECTS',
  UPLOAD_OBJECT = 'UPLOAD_OBJECT',
  DOWNLOAD_OBJECT = 'DOWNLOAD_OBJECT',
  UPDATE_OBJECT = 'UPDATE_OBJECT',
  DELETE_OBJECT = 'DELETE_OBJECT',
  PUBLIC_DOWNLOAD = 'PUBLIC_DOWNLOAD',
  SIGNED_DOWNLOAD = 'SIGNED_DOWNLOAD',
}

/** The only file types Storage accepts, detected from the file's bytes. A bucket may narrow this set, never widen it. */
export const STORAGE_FILE_TYPES = [
  'pdf',
  'png',
  'jpeg',
  'gif',
  'webp',
  'heic',
  'avif',
  'csv',
  'txt',
  'json',
  'xlsx',
  'docx',
  'pptx',
  'svg',
  'md',
  'zip',
] as const;
export type StorageFileType = (typeof STORAGE_FILE_TYPES)[number];

/**
 * What a new bucket allows when none are given. Admins opt in to SVG, which can carry scripts, and ZIP, which can hold
 * any file at all.
 */
export const DEFAULT_BUCKET_FILE_TYPES: StorageFileType[] = STORAGE_FILE_TYPES.filter(
  (t) => t !== 'svg' && t !== 'zip'
);

export const BUCKET_NAME_PATTERN = /^[a-z0-9][a-z0-9-]{1,61}[a-z0-9]$/;
