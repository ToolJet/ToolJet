import { Readable } from 'stream';
import { FEATURE_KEY } from '../constants';
import { FeatureConfig } from '@modules/app/types';
import { MODULES } from '@modules/app/constants/modules';

export interface FeaturesConfig {
  [MODULES.STORAGE]: Record<FEATURE_KEY, FeatureConfig>;
}

/** Workspace-wide upload rules. `connected` is true once every environment has object storage. */
export interface StorageSettingsView {
  allowedTypes: string[];
  maxFileBytes: number;
  connected: boolean;
}

export interface StorageSettingsInput {
  allowedTypes?: string[];
  maxFileBytes?: number;
}

/** A key with more access than Storage needs, found by the connection test. Saving still works with `acceptWarnings`. */
export type StorageConnectionWarning = 'LISTS_ALL_BUCKETS' | 'ROOT_KEY';

export interface StorageEnvironmentConnectionInput {
  environmentId: string;
  /** Use the default environment's connection and files. Not allowed on the default environment itself. */
  sharesProduction?: boolean;
  endpoint?: string | null;
  region?: string;
  bucket?: string;
  prefix?: string;
  accessKeyId?: string;
  secretAccessKey?: string;
  forcePathStyle?: boolean;
  /**
   * Copy the key pair and endpoint from this data source's saved values for the same environment, on the server. The
   * request's own key, secret, endpoint and URL style are then ignored; bucket, region and folder stay the request's.
   */
  fromDataSourceId?: string;
}

/** What one environment of a data source would give a Storage connection, or why it can't. Never the secret. */
export type StorageConnectionSourceEnvironmentView =
  | {
      environmentId: string;
      usable: true;
      endpoint: string | null;
      region: string | null;
      bucket: string | null;
      accessKeyId: string;
      forcePathStyle: boolean;
    }
  | { environmentId: string; usable: false; reason: string };

/** A data source of this workspace that a Storage connection can be filled from. */
export interface StorageConnectionSourceView {
  id: string;
  name: string;
  kind: string;
  environments: StorageConnectionSourceEnvironmentView[];
}

export interface StorageConnectionInput {
  environments: StorageEnvironmentConnectionInput[];
  acceptWarnings?: boolean;
}

export interface StorageEnvironmentConnectionView {
  environmentId: string;
  name: string;
  isDefault: boolean;
  configured: boolean;
  sharesProduction: boolean;
  endpoint: string | null;
  region: string | null;
  bucket: string | null;
  prefix: string;
  accessKeyId: string | null;
  forcePathStyle: boolean;
  /** Public links recorded for this environment: what a change of its bucket, folder or sharing would end. */
  publicFiles: number;
  /** When this environment's connection was last saved, which is when it last passed the test (ISO). */
  savedAt: string | null;
}

/** One saved connection, tested as setup tests it. `message` says which step failed. */
export interface StorageConnectionTestResult {
  environmentId: string;
  ok: boolean;
  message?: string;
}

/** What the connection test found at the top level of an environment's bucket. */
export interface StorageFoundFiles {
  environmentId: string;
  folders: number;
  files: number;
  /** More than one listing page: the counts are a floor. */
  more: boolean;
}

export interface StorageConnectionView {
  connected: boolean;
  environments: StorageEnvironmentConnectionView[];
  /** Only after a save. */
  found?: StorageFoundFiles[];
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
  environmentId?: string;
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
    environment_id?: string;
    saved_options?: { allowAnonymous?: boolean };
  };
}
