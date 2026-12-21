import { FEATURE_KEY } from './index';
import { MODULES } from '@modules/app/constants/modules';
import { FeaturesConfig } from '../types';
import { FeatureConfig } from '@modules/app/types';
import { LICENSE_FIELD } from '@modules/licensing/constants';

const v2 = (audit: FeatureConfig['audit']): FeatureConfig => ({
  license: LICENSE_FIELD.EXTERNAL_API,
  skipAuditLogs: true,
  audit,
});

export const FEATURES: FeaturesConfig = {
  [MODULES.ORGANIZATION_CONSTANT]: {
    [FEATURE_KEY.GET_PUBLIC]: {},
    [FEATURE_KEY.GET_FROM_APP]: {},
    [FEATURE_KEY.GET_FROM_ENVIRONMENT]: {},
    [FEATURE_KEY.CREATE]: {},
    [FEATURE_KEY.UPDATE]: {},
    [FEATURE_KEY.DELETE]: {},
    [FEATURE_KEY.GET_SECRETS]: {},
    [FEATURE_KEY.GET_DECRYPTED_CONSTANTS]: {},
    [FEATURE_KEY.CREATE_CONSTANT_V2]: v2({
      action: 'constant.created',
      target: { type: 'constant', id: 'response.id' },
    }),
    [FEATURE_KEY.LIST_CONSTANTS_V2]: v2({ skip: 'read' }),
    [FEATURE_KEY.GET_CONSTANT_V2]: v2({ skip: 'read' }),
    // Secrets are compared by fingerprint, which only a reload has: the response masks them.
    [FEATURE_KEY.UPDATE_CONSTANT_V2]: v2({
      action: 'constant.updated',
      target: { type: 'constant', id: 'params.constantId' },
      after: 'reload',
    }),
    [FEATURE_KEY.DELETE_CONSTANT_V2]: v2({
      action: 'constant.deleted',
      target: { type: 'constant', id: 'params.constantId' },
      after: 'none',
    }),
  },
};
