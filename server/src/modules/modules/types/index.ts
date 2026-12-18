import { FEATURE_KEY } from '../constants';
import { MODULES } from '@modules/app/constants/modules';
import { FeatureConfig } from '@modules/app/types';
interface Features {
  [FEATURE_KEY.CREATE_MODULE]: FeatureConfig;
  [FEATURE_KEY.DELETE_MODULE]: FeatureConfig;
  [FEATURE_KEY.UPDATE_MODULE]: FeatureConfig;
  [FEATURE_KEY.IMPORT_MODULE]: FeatureConfig;
  [FEATURE_KEY.EXPORT_MODULE]: FeatureConfig;
  [FEATURE_KEY.CLONE_MODULE]: FeatureConfig;
  [FEATURE_KEY.LIST_MODULE_DEPENDENTS]: FeatureConfig;
}

export interface FeaturesConfig {
  [MODULES.MODULES]: Features;
}
