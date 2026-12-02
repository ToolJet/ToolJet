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
] as const;
export type StorageFileType = (typeof STORAGE_FILE_TYPES)[number];

/** What a new bucket allows when none are given: everything but SVG, which can carry scripts, so admins opt in. */
export const DEFAULT_BUCKET_FILE_TYPES: StorageFileType[] = STORAGE_FILE_TYPES.filter((t) => t !== 'svg');

/** 3 to 63 characters: lower-case letters, digits and hyphens, starting and ending with a letter or digit. */
export const BUCKET_NAME_PATTERN = /^[a-z0-9][a-z0-9-]{1,61}[a-z0-9]$/;
