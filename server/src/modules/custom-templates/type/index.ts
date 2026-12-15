import { FEATURE_KEY } from '../constants';
import { MODULES } from '@modules/app/constants/modules';
import { FeatureConfig } from '@modules/app/types';

interface Features {
  [FEATURE_KEY.LIST_CUSTOM_TEMPLATES]: FeatureConfig;
  [FEATURE_KEY.CREATE_CUSTOM_TEMPLATE]: FeatureConfig;
  [FEATURE_KEY.UPDATE_CUSTOM_TEMPLATE]: FeatureConfig;
  [FEATURE_KEY.DELETE_CUSTOM_TEMPLATE]: FeatureConfig;
  [FEATURE_KEY.CREATE_APP_FROM_CUSTOM_TEMPLATE]: FeatureConfig;
  [FEATURE_KEY.GET_CUSTOM_TEMPLATE_DEFAULT_NAME]: FeatureConfig;
  [FEATURE_KEY.LIST_CUSTOM_TEMPLATE_PLUGINS]: FeatureConfig;
  [FEATURE_KEY.GET_TEMPLATE_APPLY_MODE]: FeatureConfig;
  [FEATURE_KEY.APPLY_TEMPLATE_TO_APP]: FeatureConfig;
}

export interface FeaturesConfig {
  [MODULES.CUSTOM_TEMPLATES]: Features;
}
