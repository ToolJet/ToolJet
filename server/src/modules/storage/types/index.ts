import { MODULES } from '@modules/app/constants/modules';
import { FeatureConfig } from '@modules/app/types';
import { FEATURE_KEY, StorageFileType } from '../constants';

export interface FeaturesConfig {
  [MODULES.STORAGE]: Record<FEATURE_KEY, FeatureConfig>;
}

/** Usage of one environment. Files belong to one environment; bucket definitions are shared. */
export interface StorageEnvironmentUsage {
  environmentId: string;
  name: string;
  usedBytes: number;
  fileCount: number;
}

export interface StorageSettingsView {
  /** The effective quota: the workspace's own, else TOOLJET_STORAGE_DEFAULT_QUOTA_MB, else null (unlimited). */
  quotaBytes: number | null;
  /** All environments together; this is what the quota counts. */
  usedBytes: number;
  fileCount: number;
  /** The per-file upload limit in bytes (TOOLJET_STORAGE_MAX_FILE_SIZE_MB, default 10 MB). */
  maxFileBytes: number;
  byEnvironment: StorageEnvironmentUsage[];
}

export interface StorageSettingsInput {
  quotaBytes: number | null;
}

export interface StorageBucketView {
  id: string;
  name: string;
  defaultPublic: boolean;
  allowedTypes: StorageFileType[];
  /** Files and bytes in the environment the list was asked for. */
  fileCount: number;
  sizeBytes: number;
  createdAt: Date;
  updatedAt: Date;
}

export interface StorageBucketCreateInput {
  name: string;
  defaultPublic?: boolean;
  allowedTypes?: StorageFileType[];
}

export interface StorageBucketUpdateInput {
  defaultPublic?: boolean;
  allowedTypes?: StorageFileType[];
}

export interface StorageBucketDeleteOptions {
  /** Required to delete a bucket that still holds files in any environment. */
  force?: boolean;
}

export interface StorageBucketListQuery {
  environmentId?: string;
}

/** One file's metadata. The bytes are never part of it. */
export interface StorageObjectView {
  id: string;
  bucketId: string;
  environmentId: string;
  key: string;
  size: number;
  /** The MIME type detected from the file's bytes. */
  contentType: string;
  isPublic: boolean;
  publicUrl: string | null;
  /** NULL for anonymous uploads or a deleted user. */
  uploadedBy: string | null;
  createdAt: Date;
  updatedAt: Date;
}

/** An upload. The bucket is given by id (Storage page) or by name (data source). */
export interface StorageObjectPutInput {
  bucketId?: string;
  bucketName?: string;
  /** The workspace's default environment when omitted. */
  environmentId?: string;
  key: string;
  bytes: Buffer;
  uploadedBy: string | null;
  overwrite: boolean;
}

export interface StorageObjectListOptions {
  prefix?: string;
  search?: string;
  cursor?: string;
  limit?: number;
}

export interface StorageObjectPage {
  objects: StorageObjectView[];
  nextCursor: string | null;
}

export interface StorageObjectContent {
  meta: StorageObjectView;
  data: Buffer;
}

/** A change to one file: a new key (builder+), a new public status (admin only), or both. At least one is required. */
export interface StorageObjectUpdateInput {
  key?: string;
  isPublic?: boolean;
}

/** Who is acting, for the checks the ability guard can't make per field (only an admin may change public status). */
export interface StorageActor {
  userId?: string;
  isAdmin: boolean;
}

export interface StorageObjectListQuery extends StorageObjectListOptions {
  environmentId?: string;
}
