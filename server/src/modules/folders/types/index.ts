import { FEATURE_KEY } from '../constants';
import { MODULES } from '@modules/app/constants/modules';
import { FeatureConfig } from '@modules/app/types';
interface Features {
  [FEATURE_KEY.CREATE_FOLDER]: FeatureConfig;
  [FEATURE_KEY.UPDATE_FOLDER]: FeatureConfig;
  [FEATURE_KEY.DELETE_FOLDER]: FeatureConfig;
  [FEATURE_KEY.CREATE_APP_FOLDER_V2]: FeatureConfig;
  [FEATURE_KEY.LIST_APP_FOLDERS_V2]: FeatureConfig;
  [FEATURE_KEY.GET_APP_FOLDER_V2]: FeatureConfig;
  [FEATURE_KEY.UPDATE_APP_FOLDER_V2]: FeatureConfig;
  [FEATURE_KEY.DELETE_APP_FOLDER_V2]: FeatureConfig;
  [FEATURE_KEY.CREATE_MODULE_FOLDER_V2]: FeatureConfig;
  [FEATURE_KEY.LIST_MODULE_FOLDERS_V2]: FeatureConfig;
  [FEATURE_KEY.GET_MODULE_FOLDER_V2]: FeatureConfig;
  [FEATURE_KEY.UPDATE_MODULE_FOLDER_V2]: FeatureConfig;
  [FEATURE_KEY.DELETE_MODULE_FOLDER_V2]: FeatureConfig;
  [FEATURE_KEY.CREATE_WORKFLOW_FOLDER_V2]: FeatureConfig;
  [FEATURE_KEY.LIST_WORKFLOW_FOLDERS_V2]: FeatureConfig;
  [FEATURE_KEY.GET_WORKFLOW_FOLDER_V2]: FeatureConfig;
  [FEATURE_KEY.UPDATE_WORKFLOW_FOLDER_V2]: FeatureConfig;
  [FEATURE_KEY.DELETE_WORKFLOW_FOLDER_V2]: FeatureConfig;
}

export interface FeaturesConfig {
  [MODULES.FOLDER]: Features;
}
