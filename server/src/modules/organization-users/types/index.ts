import { FEATURE_KEY } from '../constants';
import { FeatureConfig } from '@modules/app/types';
import { MODULES } from '@modules/app/constants/modules';
import { User } from '@entities/user.entity';
import { USER_ROLE } from '@modules/group-permissions/constants';

interface Features {
  [FEATURE_KEY.SUGGEST_USERS]: FeatureConfig;
  [FEATURE_KEY.USER_ARCHIVE_ALL]: FeatureConfig;
  [FEATURE_KEY.USER_ARCHIVE]: FeatureConfig;
  [FEATURE_KEY.USER_INVITE]: FeatureConfig;
  [FEATURE_KEY.VIEW_ALL_USERS]: FeatureConfig;
  [FEATURE_KEY.USER_UNARCHIVE]: FeatureConfig;
  [FEATURE_KEY.USER_UNARCHIVE_ALL]: FeatureConfig;
  [FEATURE_KEY.USER_UPDATE]: FeatureConfig;
  [FEATURE_KEY.USER_BULK_UPLOAD]: FeatureConfig;
  [FEATURE_KEY.UPDATE_USER_V2]: FeatureConfig;
  [FEATURE_KEY.ARCHIVE_USER_V2]: FeatureConfig;
  [FEATURE_KEY.UNARCHIVE_USER_V2]: FeatureConfig;
  [FEATURE_KEY.CREATE_WORKSPACE_USER_V2]: FeatureConfig;
  [FEATURE_KEY.BULK_CREATE_WORKSPACE_USERS_V2]: FeatureConfig;
  [FEATURE_KEY.LIST_WORKSPACE_USERS_V2]: FeatureConfig;
  [FEATURE_KEY.GET_WORKSPACE_USER_V2]: FeatureConfig;
  [FEATURE_KEY.LIST_WORKSPACE_USER_GROUPS_V2]: FeatureConfig;
  [FEATURE_KEY.UPDATE_WORKSPACE_USER_V2]: FeatureConfig;
  [FEATURE_KEY.BULK_UPDATE_WORKSPACE_USERS_V2]: FeatureConfig;
  [FEATURE_KEY.ARCHIVE_WORKSPACE_USER_V2]: FeatureConfig;
  [FEATURE_KEY.UNARCHIVE_WORKSPACE_USER_V2]: FeatureConfig;
}

export interface FeaturesConfig {
  [MODULES.ORGANIZATION_USER]: Features;
}

export type FetchUserResponse = {
  email: string;
  firstName: string;
  lastName: string;
  name: string;
  id: string;
  status: string;
  invitationToken?: string;
  accountSetupToken?: string;
  userMetadata?: any;
  userId?: string;
  role?: string;
  avatarId?: string;
  groups?: any;
  roleGroup?: any;
  adminGroups?: { id: string; name: string }[];
};

export type UserFilterOptions = { searchText?: string; status?: string };

export type WorkspaceMemberQuery = {
  organizationId: string;
  search?: string;
  status?: string;
  role?: USER_ROLE;
  page: number;
  perPage: number;
};

export type InvitedUserType = Partial<User> & {
  invitedOrganizationId?: string;
  organizationStatus?: string;
  organizationUserSource?: string;
  orgUserInvitationTokenExpiry?: Date | null;
};

// External API v2 create: the user joins active with this password, without an invitation or email.
export type DirectActivation = { password: string; activate: true };

export type RoleUpdate = {
  role: USER_ROLE;
  // Undefined leaves custom groups as they are; an array replaces them.
  addGroups?: string[];
  adminId: string;
};
