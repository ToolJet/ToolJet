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
