import { FEATURE_KEY } from '.';
import { FeaturesConfig } from '../type';
import { MODULES } from '@modules/app/constants/modules';

export const FEATURES: FeaturesConfig = {
  [MODULES.CUSTOM_TEMPLATES]: {
    [FEATURE_KEY.LIST_CUSTOM_TEMPLATES]: {},
    [FEATURE_KEY.CREATE_CUSTOM_TEMPLATE]: {},
    [FEATURE_KEY.UPDATE_CUSTOM_TEMPLATE]: {},
    [FEATURE_KEY.DELETE_CUSTOM_TEMPLATE]: {},
    [FEATURE_KEY.CREATE_APP_FROM_CUSTOM_TEMPLATE]: {},
    [FEATURE_KEY.GET_CUSTOM_TEMPLATE_DEFAULT_NAME]: {},
    [FEATURE_KEY.LIST_CUSTOM_TEMPLATE_PLUGINS]: {},
  },
};
