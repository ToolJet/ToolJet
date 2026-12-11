import { FEATURE_KEY } from '../constants';
import { MODULES } from '@modules/app/constants/modules';
import { FeatureConfig } from '@modules/app/types';

interface Features {
  [FEATURE_KEY.LIST_CUSTOM_TEMPLATES]: FeatureConfig;
  [FEATURE_KEY.CREATE_CUSTOM_TEMPLATE]: FeatureConfig;
  [FEATURE_KEY.UPDATE_CUSTOM_TEMPLATE]: FeatureConfig;
  [FEATURE_KEY.DELETE_CUSTOM_TEMPLATE]: FeatureConfig;
}

export interface FeaturesConfig {
  [MODULES.CUSTOM_TEMPLATES]: Features;
}
