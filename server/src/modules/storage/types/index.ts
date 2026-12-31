import { Readable } from 'stream';
import { FEATURE_KEY } from '../constants';
import { FeatureConfig } from '@modules/app/types';
import { MODULES } from '@modules/app/constants/modules';

export interface FeaturesConfig {
  [MODULES.STORAGE]: Record<FEATURE_KEY, FeatureConfig>;
}

/** Workspace-wide upload rules. `connected` is true once the workspace has object storage. */
export interface StorageSettingsView {
  allowedTypes: string[];
  maxFileBytes: number;
  /** Refuse a ZIP that holds a program, another archive or a password. Not a virus scan. */
  blockRiskyArchives: boolean;
  connected: boolean;
}

export interface StorageSettingsInput {
  allowedTypes?: string[];
  maxFileBytes?: number;
  blockRiskyArchives?: boolean;
}

/** A key with more access than Storage needs, found by the connection test. Saving still works with `acceptWarnings`. */
export type StorageConnectionWarning = 'LISTS_ALL_BUCKETS' | 'ROOT_KEY';

/** The workspace's object storage. A blank or absent secret keeps the saved one. */
export interface StorageConnectionInput {
  endpoint?: string | null;
  region?: string;
  bucket?: string;
  prefix?: string;
  accessKeyId?: string;
  secretAccessKey?: string;
  forcePathStyle?: boolean;
  /**
   * Copy the key pair and endpoint from this data source's saved values for the default environment, on the server.
   * The request's own key, secret, endpoint and URL style are then ignored; bucket, region and folder stay the request's.
   */
  fromDataSourceId?: string;
  acceptWarnings?: boolean;
}

/**
 * A data source of this workspace and what its default environment would give a Storage connection, or why it can't.
 * Never the secret.
 */
export type StorageConnectionSourceView = { id: string; name: string; kind: string } & (
  | {
      usable: true;
      endpoint: string | null;
      region: string | null;
      bucket: string | null;
      accessKeyId: string;
      forcePathStyle: boolean;
    }
  | { usable: false; reason: string }
);

/** The saved connection, tested as setup tests it. `message` says which step failed. */
export interface StorageConnectionTestResult {
  ok: boolean;
  message?: string;
}

/** What the connection test found at the top level of the bucket. */
export interface StorageFoundFiles {
  folders: number;
  files: number;
  /** More than one listing page: the counts are a floor. */
  more: boolean;
}

/** The connection without its secret. Every field but `connected` and `publicFiles` is empty until connected. */
export interface StorageConnectionView {
  connected: boolean;
  endpoint: string | null;
  region: string | null;
  bucket: string | null;
  prefix: string;
  accessKeyId: string | null;
  forcePathStyle: boolean;
  /** Public links recorded: what a change of bucket, endpoint or folder would end. */
  publicFiles: number;
  /** When the connection was last saved, which is when it last passed the test (ISO). */
  savedAt: string | null;
  /** Only after a save. */
  found?: StorageFoundFiles;
}

/** A file in the bucket. `key` is its full path in ToolJet (without the connection's prefix). */
export interface StorageFileView {
  key: string;
  name: string;
  size: number;
  updatedAt: string;
  isPublic: boolean;
  publicUrl?: string;
  /** When the file was made public (ISO). Only on public files. */
  publicSince?: string;
}

export interface StorageFolderView {
  name: string;
  /** Ends with `/`. */
  prefix: string;
}

export interface StorageFilePage {
  prefix: string;
  folders: StorageFolderView[];
  files: StorageFileView[];
  nextCursor: string | null;
}

export interface StorageListOptions {
  prefix?: string;
  cursor?: string;
  limit?: number;
  /** Every file under the prefix, not one folder level (the data source's list). */
  recursive?: boolean;
}

export interface StorageFilePutInput {
  key: string;
  bytes: Buffer;
  overwrite?: boolean;
}

export interface StorageFileUpdateInput {
  key: string;
  newKey?: string;
  isPublic?: boolean;
}

/** Files picked one by one and folders picked whole. */
export interface StorageSelection {
  keys?: string[];
  prefixes?: string[];
}

export interface StorageFileContent {
  meta: { key: string; size: number; contentType: string; updatedAt: Date };
  data: Readable;
}

/** A link's file, or `notModified` when the caller's ETag still matches (no bytes read). */
export type StorageLinkContent = StorageFileContent | { meta: StorageFileContent['meta']; notModified: true };

/** A query's options after `{{ }}` resolution. Values come from the browser, so every field is checked before use. */
export interface StorageQueryOptions {
  operation?: string;
  key?: unknown;
  prefix?: unknown;
  limit?: unknown;
  cursor?: unknown;
  /** A File Picker file: base64 bytes, with or without a `data:<type>;base64,` prefix. */
  file?: { base64Data?: unknown; name?: unknown } | unknown;
  overwrite?: unknown;
  isPublic?: unknown;
}

/**
 * What the run path passes to the data source. `saved_options` is read from the saved query before its `{{ }}` are
 * resolved, so the anonymous opt-in never comes from the browser.
 */
export interface StorageQueryContext {
  user?: { id?: string };
  app?: {
    id?: string;
    organization_id?: string;
    saved_options?: { allowAnonymous?: boolean };
  };
}
