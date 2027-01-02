import type { WorkspaceAuthentication } from '@modules/mcp-oauth/protocol';
import { FeatureConfig } from '@modules/app/types';
import { FEATURE_KEY } from '../constants';
import { MODULES } from '@modules/app/constants/modules';
import { PersonalAccessTokenScope } from '@modules/external-apis/constants';

export type JWTPayload = {
  sessionId: string;
  username: string;
  sub: string;
  organizationId?: string;
  organizationIds?: Array<string>;
  isPasswordLogin: boolean;
  isSSOLogin: boolean;
  ssoOrganizationId?: string;
  /* SSO provider (SSOType) that authenticated this session; absent on sessions issued before it was recorded */
  ssoType?: string;
  invitedOrganizationId?: string;
  isPATLogin?: boolean;
  token?: string;
  appId?: string;
  patScope?: PersonalAccessTokenScope;
  workspaceAuthentication?: WorkspaceAuthentication;
  oauthGrantId?: string;
  oauthTokenId?: string;
  oauthAppId?: string;
  aud?: string;
  tj_api_source?: string;
  /* The app an AI builder session was minted for; scopes its library calls */
  aiAppId?: string;
  /* The session's expiry is absolute: activity does not extend it */
  fixedExpiry?: boolean;
  /* Set on synthetic tokens minted for admin API key (TJ_ADMIN_API_KEY) authentication */
  isAdminApiKeyAuth?: boolean;
};

export type BranchResolution = {
  branchId: string | null;
  explicit: boolean;
};

interface Features {
  [FEATURE_KEY.LOG_OUT]: FeatureConfig;
  [FEATURE_KEY.GET_INVITED_USER_SESSION]: FeatureConfig;
  [FEATURE_KEY.GET_USER_SESSION]: FeatureConfig;
}

export interface FeaturesConfig {
  [MODULES.SESSION]: Features;
}
