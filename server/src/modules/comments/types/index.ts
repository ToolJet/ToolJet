import { FeatureConfig } from '@modules/app/types';
import { MODULES } from '@modules/app/constants/modules';
import { FEATURE_KEY } from '../constants';

type Features = Record<FEATURE_KEY, FeatureConfig>;

export interface FeaturesConfig {
  [MODULES.APP_COMMENTS]: Features;
}
