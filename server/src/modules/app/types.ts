import { LICENSE_FIELD } from '@modules/licensing/constants';
import { MODULES } from './constants/modules';
import { UserPermissions } from '@modules/ability/types';
import { User } from '@entities/user.entity';
import { FEATURE_KEY } from './constants';
import { AuditRouteSpec } from '@modules/audit-logs/events/types';

export interface UserAllPermissions {
  userPermission: UserPermissions;
  superAdmin: boolean;
  isAdmin: boolean;
  isBuilder: boolean;
  isEndUser: boolean;
  user: User;
  resource: ResourceDetails[];
}

export interface FeatureConfig {
  license?: LICENSE_FIELD;
  auditLogsKey?: string;
  // Further action types this feature's endpoints write (set as `actionType` on the audit payload), listed in the audit log filter.
  auditLogsKeys?: string[];
  skipAuditLogs?: boolean;
  isPublic?: boolean;
  isSuperAdminFeature?: boolean;
  shouldNotSkipPublicApp?: boolean;
  allowFailedAuditLogs?: boolean;
  audit?: AuditRouteSpec;
}

export interface ResourceDetails {
  resourceType: MODULES;
  resourceId?: string;
}

interface Features {
  [FEATURE_KEY.HEALTH]: FeatureConfig;
  [FEATURE_KEY.ROOT]: FeatureConfig;
  [FEATURE_KEY.MIGRATION_STATUS]: FeatureConfig;
  [FEATURE_KEY.MIGRATION_RUNS]: FeatureConfig;
  [FEATURE_KEY.CLI_COMPATIBILITY]: FeatureConfig;
}

export interface FeaturesConfig {
  [MODULES.ROOT]: Features;
}
