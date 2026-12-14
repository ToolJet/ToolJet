import { FEATURE_KEY } from '.';
import { MODULES } from '@modules/app/constants/modules';
import { LICENSE_FIELD } from '@modules/licensing/constants';
import { FeaturesConfig } from '../types';

export const FEATURES: FeaturesConfig = {
  [MODULES.MODULES]: {
    [FEATURE_KEY.CREATE_MODULE]: {
      license: LICENSE_FIELD.MODULES,
      auditLogsKey: 'MODULE_CREATE',
    },
    [FEATURE_KEY.DELETE_MODULE]: {
      license: LICENSE_FIELD.MODULES,
      auditLogsKey: 'MODULE_DELETE',
    },
    [FEATURE_KEY.UPDATE_MODULE]: {
      license: LICENSE_FIELD.MODULES,
      auditLogsKey: 'MODULE_UPDATE',
    },
    [FEATURE_KEY.IMPORT_MODULE]: {
      license: LICENSE_FIELD.MODULES,
    },
    [FEATURE_KEY.EXPORT_MODULE]: {
      license: LICENSE_FIELD.MODULES,
    },
    [FEATURE_KEY.CLONE_MODULE]: {
      license: LICENSE_FIELD.MODULES,
    },
    [FEATURE_KEY.CREATE_MODULE_V2]: {
      license: LICENSE_FIELD.EXTERNAL_API,
      skipAuditLogs: true,
      shouldNotSkipPublicApp: true,
      audit: { action: 'module.created', target: { type: 'module', id: 'response.id' } },
    },
    [FEATURE_KEY.LIST_MODULES_V2]: {
      license: LICENSE_FIELD.EXTERNAL_API,
      skipAuditLogs: true,
      shouldNotSkipPublicApp: true,
      audit: { skip: 'read' },
    },
    [FEATURE_KEY.GET_MODULE_V2]: {
      license: LICENSE_FIELD.EXTERNAL_API,
      skipAuditLogs: true,
      shouldNotSkipPublicApp: true,
      audit: { skip: 'read' },
    },
    [FEATURE_KEY.UPDATE_MODULE_V2]: {
      license: LICENSE_FIELD.EXTERNAL_API,
      skipAuditLogs: true,
      shouldNotSkipPublicApp: true,
      audit: { action: 'module.updated', target: { type: 'module', id: 'params.moduleIdentifier' } },
    },
    [FEATURE_KEY.DELETE_MODULE_V2]: {
      license: LICENSE_FIELD.EXTERNAL_API,
      skipAuditLogs: true,
      shouldNotSkipPublicApp: true,
      audit: { action: 'module.deleted', target: { type: 'module', id: 'params.moduleIdentifier' }, after: 'none' },
    },
    [FEATURE_KEY.IMPORT_MODULE_V2]: {
      license: LICENSE_FIELD.EXTERNAL_API,
      skipAuditLogs: true,
      shouldNotSkipPublicApp: true,
      audit: { action: 'module.imported', target: { type: 'module', id: 'response.id' }, captureBefore: false },
    },
    [FEATURE_KEY.EXPORT_MODULE_V2]: {
      license: LICENSE_FIELD.EXTERNAL_API,
      skipAuditLogs: true,
      shouldNotSkipPublicApp: true,
      audit: { skip: 'read' },
    },
  },
};
