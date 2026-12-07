import { MODULES } from '@modules/app/constants/modules';
import { LICENSE_FIELD } from '@modules/licensing/constants';
import { FeaturesConfig } from '../types';
import { FEATURE_KEY } from '.';

// Comments are collaboration data of builders: a public app must not open them to anyone with the link.
const licensed = { license: LICENSE_FIELD.VALID, shouldNotSkipPublicApp: true };

export const FEATURES: FeaturesConfig = {
  [MODULES.APP_COMMENTS]: {
    [FEATURE_KEY.LIST_THREADS]: licensed,
    [FEATURE_KEY.GET_THREAD]: licensed,
    [FEATURE_KEY.CREATE_THREAD]: licensed,
    [FEATURE_KEY.UPDATE_THREAD_STATUS]: licensed,
    [FEATURE_KEY.UPDATE_THREAD_ANCHOR]: licensed,
    [FEATURE_KEY.DELETE_THREAD]: licensed,
    [FEATURE_KEY.CREATE_COMMENT]: licensed,
    [FEATURE_KEY.UPDATE_COMMENT]: licensed,
    [FEATURE_KEY.DELETE_COMMENT]: licensed,
    [FEATURE_KEY.LIST_PEOPLE]: licensed,
  },
};
