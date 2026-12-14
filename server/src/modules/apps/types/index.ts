import { FEATURE_KEY } from '../constants';
import { FeatureConfig } from '@modules/app/types';
import { MODULES } from '@modules/app/constants/modules';

interface Features {
  [FEATURE_KEY.CREATE]: FeatureConfig;
  [FEATURE_KEY.UPDATE]: FeatureConfig;
  [FEATURE_KEY.UPDATE_ICON]: FeatureConfig;
  [FEATURE_KEY.DELETE]: FeatureConfig;
  [FEATURE_KEY.GET]: FeatureConfig;
  [FEATURE_KEY.VALIDATE_PRIVATE_APP_ACCESS]: FeatureConfig;
  [FEATURE_KEY.VALIDATE_RELEASED_APP_ACCESS]: FeatureConfig;
  [FEATURE_KEY.APP_PUBLIC_UPDATE]: FeatureConfig;
  [FEATURE_KEY.GET_ASSOCIATED_TABLES]: FeatureConfig;
  [FEATURE_KEY.GET_ONE]: FeatureConfig;
  [FEATURE_KEY.GET_BY_SLUG]: FeatureConfig;
  [FEATURE_KEY.RELEASE]: FeatureConfig;
  [FEATURE_KEY.GET_APP_AUTHENTICATION_CONFIG]: FeatureConfig;
  [FEATURE_KEY.CREATE_APP_V2]: FeatureConfig;
  [FEATURE_KEY.LIST_APPS_V2]: FeatureConfig;
  [FEATURE_KEY.GET_APP_V2]: FeatureConfig;
  [FEATURE_KEY.UPDATE_APP_V2]: FeatureConfig;
  [FEATURE_KEY.DELETE_APP_V2]: FeatureConfig;
  [FEATURE_KEY.LIST_WORKFLOWS_V2]: FeatureConfig;
  [FEATURE_KEY.GET_WORKFLOW_V2]: FeatureConfig;
  [FEATURE_KEY.UPDATE_WORKFLOW_V2]: FeatureConfig;
  [FEATURE_KEY.DELETE_WORKFLOW_V2]: FeatureConfig;
  [FEATURE_KEY.RELEASE_APP_VERSION_V2]: FeatureConfig;
  [FEATURE_KEY.RELEASE_MODULE_VERSION_V2]: FeatureConfig;
  [FEATURE_KEY.RELEASE_WORKFLOW_VERSION_V2]: FeatureConfig;
}

export interface FeaturesConfig {
  [MODULES.APP]: Features;
}

export interface AppResourceMappings {
  dataQueryMapping: Record<string, string>;
  componentsMapping: Record<string, string>;
}

export interface SessionAppData {
  organizationId: string;
  isPublic: boolean;
  isReleased: boolean;
}
