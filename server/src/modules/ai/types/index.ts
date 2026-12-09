import { FEATURE_KEY } from '../constants';
import { FeatureConfig } from '@modules/app/types';
import { MODULES } from '@modules/app/constants/modules';

interface Features {
  [FEATURE_KEY.PING]: FeatureConfig;
  [FEATURE_KEY.VERIFY_ATTACHMENT_ACCESS]: FeatureConfig;
  [FEATURE_KEY.FETCH_ZERO_STATE]: FeatureConfig;
  [FEATURE_KEY.SEND_USER_MESSAGE]: FeatureConfig;
  [FEATURE_KEY.SEND_DOCS_MESSAGE]: FeatureConfig;
  [FEATURE_KEY.APPROVE_PRD]: FeatureConfig;
  [FEATURE_KEY.REWIND_STEP]: FeatureConfig;
  [FEATURE_KEY.REGENERATE_MESSAGE]: FeatureConfig;
  [FEATURE_KEY.VOTE_MESSAGE]: FeatureConfig;
  [FEATURE_KEY.GET_CREDITS_BALANCE]: FeatureConfig;
  [FEATURE_KEY.LIST_CONVERSATIONS]: FeatureConfig;
  [FEATURE_KEY.CREATE_CONVERSATION]: FeatureConfig;
  [FEATURE_KEY.GET_CONVERSATION]: FeatureConfig;
  [FEATURE_KEY.UPDATE_KEY]: FeatureConfig;
  [FEATURE_KEY.GET_KEY_SETTINGS]: FeatureConfig;
  [FEATURE_KEY.AUTO_SORT_QUERIES]: FeatureConfig;
  [FEATURE_KEY.FIX_WITH_AI]: FeatureConfig;
  [FEATURE_KEY.COPILOT]: FeatureConfig;
  [FEATURE_KEY.GET_THREAD_TOKEN_USAGE]: FeatureConfig;
  [FEATURE_KEY.GET_LLM_PREFERENCE]: FeatureConfig;
  [FEATURE_KEY.UPDATE_LLM_PREFERENCE]: FeatureConfig;
  [FEATURE_KEY.GET_CREDITS_USAGE]: FeatureConfig;
  [FEATURE_KEY.GET_MY_CREDITS]: FeatureConfig;
  [FEATURE_KEY.UPDATE_CREDIT_LIMITS]: FeatureConfig;
  [FEATURE_KEY.MANAGE_MCP_SERVERS]: FeatureConfig;
  [FEATURE_KEY.CONNECT_MCP_SERVER]: FeatureConfig;
}

export interface FeaturesConfig {
  [MODULES.AI]: Features;
}
