import { FEATURE_KEY } from './index';
import { MODULES } from '@modules/app/constants/modules';
import { FeaturesConfig } from '../types';
import { LICENSE_FIELD } from '@modules/licensing/constants';

export const FEATURES: FeaturesConfig = {
  [MODULES.APP]: {
    // Public-app skip covers reads/run only; mutations keep the permission check.
    [FEATURE_KEY.CREATE]: { shouldNotSkipPublicApp: true },
    [FEATURE_KEY.UPDATE]: { shouldNotSkipPublicApp: true },
    [FEATURE_KEY.APP_PUBLIC_UPDATE]: {
      auditLogsKey: 'APP_PUBLIC_UPDATE',
      shouldNotSkipPublicApp: true,
    },
    [FEATURE_KEY.UPDATE_ICON]: {
      auditLogsKey: FEATURE_KEY.UPDATE,
      shouldNotSkipPublicApp: true,
    },
    [FEATURE_KEY.DELETE]: { shouldNotSkipPublicApp: true },
    [FEATURE_KEY.GET]: {},
    [FEATURE_KEY.VALIDATE_PRIVATE_APP_ACCESS]: { shouldNotSkipPublicApp: true },
    [FEATURE_KEY.VALIDATE_RELEASED_APP_ACCESS]: {},
    [FEATURE_KEY.GET_ASSOCIATED_TABLES]: {},
    [FEATURE_KEY.GET_ONE]: {},
    [FEATURE_KEY.GET_BY_SLUG]: {},
    [FEATURE_KEY.RELEASE]: {
      auditLogsKey: 'APP_RELEASE',
      shouldNotSkipPublicApp: true,
    },
    [FEATURE_KEY.GET_APP_AUTHENTICATION_CONFIG]: {},
    [FEATURE_KEY.CREATE_APP_V2]: {
      license: LICENSE_FIELD.EXTERNAL_API,
      skipAuditLogs: true,
      shouldNotSkipPublicApp: true,
      audit: { action: 'app.created', target: { type: 'app', id: 'response.id' } },
    },
    [FEATURE_KEY.LIST_APPS_V2]: {
      license: LICENSE_FIELD.EXTERNAL_API,
      skipAuditLogs: true,
      shouldNotSkipPublicApp: true,
      audit: { skip: 'read' },
    },
    [FEATURE_KEY.GET_APP_V2]: {
      license: LICENSE_FIELD.EXTERNAL_API,
      skipAuditLogs: true,
      shouldNotSkipPublicApp: true,
      audit: { skip: 'read' },
    },
    [FEATURE_KEY.UPDATE_APP_V2]: {
      license: LICENSE_FIELD.EXTERNAL_API,
      skipAuditLogs: true,
      shouldNotSkipPublicApp: true,
      audit: { action: 'app.updated', target: { type: 'app', id: 'params.appIdentifier' } },
    },
    [FEATURE_KEY.DELETE_APP_V2]: {
      license: LICENSE_FIELD.EXTERNAL_API,
      skipAuditLogs: true,
      shouldNotSkipPublicApp: true,
      audit: { action: 'app.deleted', target: { type: 'app', id: 'params.appIdentifier' }, after: 'none' },
    },
    [FEATURE_KEY.LIST_WORKFLOWS_V2]: {
      license: LICENSE_FIELD.EXTERNAL_API,
      skipAuditLogs: true,
      shouldNotSkipPublicApp: true,
      audit: { skip: 'read' },
    },
    [FEATURE_KEY.GET_WORKFLOW_V2]: {
      license: LICENSE_FIELD.EXTERNAL_API,
      skipAuditLogs: true,
      shouldNotSkipPublicApp: true,
      audit: { skip: 'read' },
    },
    [FEATURE_KEY.UPDATE_WORKFLOW_V2]: {
      license: LICENSE_FIELD.EXTERNAL_API,
      skipAuditLogs: true,
      shouldNotSkipPublicApp: true,
      audit: { action: 'workflow.updated', target: { type: 'workflow', id: 'params.workflowIdentifier' } },
    },
    [FEATURE_KEY.DELETE_WORKFLOW_V2]: {
      license: LICENSE_FIELD.EXTERNAL_API,
      skipAuditLogs: true,
      shouldNotSkipPublicApp: true,
      audit: {
        action: 'workflow.deleted',
        target: { type: 'workflow', id: 'params.workflowIdentifier' },
        after: 'none',
      },
    },
    [FEATURE_KEY.RELEASE_APP_VERSION_V2]: {
      license: LICENSE_FIELD.EXTERNAL_API,
      skipAuditLogs: true,
      shouldNotSkipPublicApp: true,
      audit: {
        action: 'app_version.released',
        target: { type: 'app_version', id: 'params.versionIdentifier' },
        after: 'reload',
      },
    },
    [FEATURE_KEY.RELEASE_MODULE_VERSION_V2]: {
      license: LICENSE_FIELD.EXTERNAL_API,
      skipAuditLogs: true,
      shouldNotSkipPublicApp: true,
      audit: {
        action: 'module_version.released',
        target: { type: 'module_version', id: 'params.versionIdentifier' },
        after: 'reload',
      },
    },
    [FEATURE_KEY.RELEASE_WORKFLOW_VERSION_V2]: {
      license: LICENSE_FIELD.EXTERNAL_API,
      skipAuditLogs: true,
      shouldNotSkipPublicApp: true,
      audit: {
        action: 'workflow_version.released',
        target: { type: 'workflow_version', id: 'params.versionIdentifier' },
        after: 'reload',
      },
    },
  },
};
