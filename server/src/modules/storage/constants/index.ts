export enum FEATURE_KEY {
  GET_SETTINGS = 'GET_SETTINGS',
  UPDATE_SETTINGS = 'UPDATE_SETTINGS',
  GET_CONNECTION = 'GET_CONNECTION',
  SAVE_CONNECTION = 'SAVE_CONNECTION',
  DELETE_CONNECTION = 'DELETE_CONNECTION',
  LIST_FILES = 'LIST_FILES',
  UPLOAD_FILE = 'UPLOAD_FILE',
  DOWNLOAD_FILE = 'DOWNLOAD_FILE',
  UPDATE_FILE = 'UPDATE_FILE',
  DELETE_FILES = 'DELETE_FILES',
  SET_FILES_PUBLIC = 'SET_FILES_PUBLIC',
  PUBLIC_DOWNLOAD = 'PUBLIC_DOWNLOAD',
  SIGNED_DOWNLOAD = 'SIGNED_DOWNLOAD',
}

/** The only file types Storage accepts for uploads, detected from the file's bytes. The upload rules narrow this set. */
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

/** Allowed until an admin changes the upload rules. Admins opt in to SVG, which can carry scripts, and ZIP, which can hold any file. */
export const DEFAULT_FILE_TYPES: StorageFileType[] = STORAGE_FILE_TYPES.filter((t) => t !== 'svg' && t !== 'zip');

const MB = 1024 * 1024;
/** The per-file upload limit until an admin changes it. */
export const DEFAULT_MAX_FILE_BYTES = 10 * MB;
/** The highest per-file limit: uploads are held in server memory while they are checked. */
export const MAX_FILE_BYTES_CEILING = 100 * MB;
export const MIN_FILE_BYTES_LIMIT = 1 * MB;
