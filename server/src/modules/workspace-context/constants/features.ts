import { MODULES } from '@modules/app/constants/modules';
import { FEATURE_KEY } from './index';
import { FeaturesConfig } from '../types';

export const FEATURES: FeaturesConfig = {
  [MODULES.WORKSPACE_CONTEXT]: {
    [FEATURE_KEY.GET]: {},
  },
};
