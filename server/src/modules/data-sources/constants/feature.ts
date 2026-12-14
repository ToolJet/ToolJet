import { FEATURE_KEY } from './index';
import { MODULES } from '@modules/app/constants/modules';
import { FeaturesConfig } from '../types';
import { LICENSE_FIELD } from '@modules/licensing/constants';

export const FEATURES: FeaturesConfig = {
  [MODULES.GLOBAL_DATA_SOURCE]: {
    [FEATURE_KEY.GET]: {},
    [FEATURE_KEY.CREATE]: {
      auditLogsKey: 'DATA_SOURCE_CREATE',
    },
    [FEATURE_KEY.UPDATE]: {
      auditLogsKey: 'DATA_SOURCE_UPDATE',
    },
    [FEATURE_KEY.DELETE]: {
      auditLogsKey: 'DATA_SOURCE_DELETE',
    },
    [FEATURE_KEY.GET_BY_ENVIRONMENT]: {},
    [FEATURE_KEY.TEST_CONNECTION]: {},
    [FEATURE_KEY.TEST_CONNECTION_SAMPLE_DB]: {},
    [FEATURE_KEY.SCOPE_CHANGE]: {},
    [FEATURE_KEY.GET_OAUTH2_BASE_URL]: {},
    [FEATURE_KEY.AUTHORIZE]: {},
    [FEATURE_KEY.GET_FOR_APP]: {
      shouldNotSkipPublicApp: true,
    },
    [FEATURE_KEY.QUERIES_LINKED_TO_DATASOURCE]: {},
    [FEATURE_KEY.QUERIES_DATASOURCE_LINKED_TO_MARKETPLACE_PLUGIN]: {},
    [FEATURE_KEY.VALIDATE_OPTIONS]: {},
    [FEATURE_KEY.LIST_DATA_SOURCES_V2]: {
      license: LICENSE_FIELD.EXTERNAL_API,
      skipAuditLogs: true,
      audit: { skip: 'read' },
    },
    [FEATURE_KEY.GET_DATA_SOURCE_V2]: {
      license: LICENSE_FIELD.EXTERNAL_API,
      skipAuditLogs: true,
      audit: { skip: 'read' },
    },
    [FEATURE_KEY.LIST_DATA_SOURCE_QUERIES_V2]: {
      license: LICENSE_FIELD.EXTERNAL_API,
      skipAuditLogs: true,
      audit: { skip: 'read' },
    },
    [FEATURE_KEY.TEST_DATA_SOURCE_CONNECTION_V2]: {
      license: LICENSE_FIELD.EXTERNAL_API,
      skipAuditLogs: true,
      audit: { skip: 'not a write' },
    },
  },
};
