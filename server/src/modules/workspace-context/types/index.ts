import { FEATURE_KEY } from '../constants';
import { MODULES } from '@modules/app/constants/modules';
import { FeatureConfig } from '@modules/app/types';

interface Features {
  [FEATURE_KEY.GET]: FeatureConfig;
}

export interface FeaturesConfig {
  [MODULES.WORKSPACE_CONTEXT]: Features;
}
