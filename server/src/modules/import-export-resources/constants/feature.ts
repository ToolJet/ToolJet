import { FEATURE_KEY } from './index';
import { MODULES } from '@modules/app/constants/modules';
import { FeaturesConfig } from '../types';
import { LICENSE_FIELD } from '@modules/licensing/constants';

export const FEATURES: FeaturesConfig = {
  [MODULES.IMPORT_EXPORT_RESOURCES]: {
    [FEATURE_KEY.APP_RESOURCE_EXPORT]: {
      auditLogsKey: 'APP_EXPORT',
    },
    [FEATURE_KEY.APP_RESOURCE_IMPORT]: {
      auditLogsKey: 'APP_IMPORT',
    },
    [FEATURE_KEY.APP_RESOURCE_CLONE]: {
      auditLogsKey: 'APP_CLONE',
    },
    [FEATURE_KEY.IMPORT_APP_V2]: {
      license: LICENSE_FIELD.EXTERNAL_API,
      skipAuditLogs: true,
      shouldNotSkipPublicApp: true,
      audit: { action: 'app.imported', target: { type: 'app', id: 'response.id' }, captureBefore: false },
    },
    [FEATURE_KEY.EXPORT_APP_V2]: {
      license: LICENSE_FIELD.EXTERNAL_API,
      skipAuditLogs: true,
      shouldNotSkipPublicApp: true,
      audit: { skip: 'read' },
    },
    [FEATURE_KEY.IMPORT_WORKFLOW_V2]: {
      license: LICENSE_FIELD.EXTERNAL_API,
      skipAuditLogs: true,
      shouldNotSkipPublicApp: true,
      audit: { action: 'workflow.imported', target: { type: 'workflow', id: 'response.id' }, captureBefore: false },
    },
    [FEATURE_KEY.EXPORT_WORKFLOW_V2]: {
      license: LICENSE_FIELD.EXTERNAL_API,
      skipAuditLogs: true,
      shouldNotSkipPublicApp: true,
      audit: { skip: 'read' },
    },
  },
};
