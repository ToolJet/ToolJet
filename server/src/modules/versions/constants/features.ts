import { FEATURE_KEY } from './index';
import { MODULES } from '@modules/app/constants/modules';
import { FeaturesConfig } from '../types';
import { LICENSE_FIELD } from '@modules/licensing/constants';

const V2_FEATURE = {
  license: LICENSE_FIELD.EXTERNAL_API,
  skipAuditLogs: true,
  shouldNotSkipPublicApp: true,
};

export const FEATURES: FeaturesConfig = {
  [MODULES.VERSION]: {
    // Public-app skip covers reads only; mutations keep the permission check.
    [FEATURE_KEY.GET]: {},
    [FEATURE_KEY.GET_ONE]: {},
    [FEATURE_KEY.CREATE]: {
      auditLogsKey: 'APP_UPDATE',
      shouldNotSkipPublicApp: true,
    },
    [FEATURE_KEY.DELETE]: {
      auditLogsKey: 'APP_UPDATE',
      shouldNotSkipPublicApp: true,
    },
    [FEATURE_KEY.UPDATE]: {
      auditLogsKey: 'APP_UPDATE',
      shouldNotSkipPublicApp: true,
    },
    [FEATURE_KEY.UPDATE_SETTINGS]: {
      auditLogsKey: 'APP_UPDATE',
      shouldNotSkipPublicApp: true,
    },
    [FEATURE_KEY.PROMOTE]: {
      license: LICENSE_FIELD.VALID,
      auditLogsKey: 'APP_PROMOTE',
      shouldNotSkipPublicApp: true,
    },
    [FEATURE_KEY.CREATE_COMPONENTS]: { shouldNotSkipPublicApp: true },
    [FEATURE_KEY.UPDATE_COMPONENTS]: { shouldNotSkipPublicApp: true },
    [FEATURE_KEY.UPDATE_COMPONENT_LAYOUT]: { shouldNotSkipPublicApp: true },
    [FEATURE_KEY.DELETE_COMPONENTS]: { shouldNotSkipPublicApp: true },
    [FEATURE_KEY.CREATE_PAGES]: { shouldNotSkipPublicApp: true },
    [FEATURE_KEY.CLONE_PAGES]: { shouldNotSkipPublicApp: true },
    [FEATURE_KEY.CLONE_GROUP]: { shouldNotSkipPublicApp: true },
    [FEATURE_KEY.UPDATE_PAGES]: { shouldNotSkipPublicApp: true },
    [FEATURE_KEY.DELETE_PAGE]: { shouldNotSkipPublicApp: true },
    [FEATURE_KEY.REORDER_PAGES]: { shouldNotSkipPublicApp: true },
    [FEATURE_KEY.GET_EVENTS]: {},
    [FEATURE_KEY.CREATE_EVENT]: { shouldNotSkipPublicApp: true },
    [FEATURE_KEY.UPDATE_EVENT]: { shouldNotSkipPublicApp: true },
    [FEATURE_KEY.DELETE_EVENT]: { shouldNotSkipPublicApp: true },
    [FEATURE_KEY.APP_VERSION_CREATE]: { shouldNotSkipPublicApp: true },
    [FEATURE_KEY.APP_VERSION_DELETE]: { shouldNotSkipPublicApp: true },
    [FEATURE_KEY.APP_VERSION_UPDATE]: { shouldNotSkipPublicApp: true },
    [FEATURE_KEY.APP_DRAFT_VERSION_CREATE]: { shouldNotSkipPublicApp: true },
    [FEATURE_KEY.CREATE_APP_VERSION_V2]: {
      ...V2_FEATURE,
      audit: { action: 'app_version.created', target: { type: 'app_version', id: 'response.id' } },
    },
    [FEATURE_KEY.LIST_APP_VERSIONS_V2]: {
      ...V2_FEATURE,
      audit: { skip: 'read' },
    },
    [FEATURE_KEY.GET_APP_VERSION_V2]: {
      ...V2_FEATURE,
      audit: { skip: 'read' },
    },
    [FEATURE_KEY.UPDATE_APP_VERSION_V2]: {
      ...V2_FEATURE,
      audit: { action: 'app_version.updated', target: { type: 'app_version', id: 'params.versionIdentifier' } },
    },
    [FEATURE_KEY.DELETE_APP_VERSION_V2]: {
      ...V2_FEATURE,
      audit: {
        action: 'app_version.deleted',
        target: { type: 'app_version', id: 'params.versionIdentifier' },
        after: 'none',
      },
    },
    [FEATURE_KEY.SAVE_APP_VERSION_V2]: {
      ...V2_FEATURE,
      audit: {
        action: 'app_version.saved',
        target: { type: 'app_version', id: 'params.versionIdentifier' },
        after: 'reload',
      },
    },
    [FEATURE_KEY.PROMOTE_APP_VERSION_V2]: {
      ...V2_FEATURE,
      audit: {
        action: 'app_version.promoted',
        target: { type: 'app_version', id: 'params.versionIdentifier' },
        after: 'reload',
      },
    },
    [FEATURE_KEY.CREATE_MODULE_VERSION_V2]: {
      ...V2_FEATURE,
      audit: { action: 'module_version.created', target: { type: 'module_version', id: 'response.id' } },
    },
    [FEATURE_KEY.LIST_MODULE_VERSIONS_V2]: {
      ...V2_FEATURE,
      audit: { skip: 'read' },
    },
    [FEATURE_KEY.GET_MODULE_VERSION_V2]: {
      ...V2_FEATURE,
      audit: { skip: 'read' },
    },
    [FEATURE_KEY.UPDATE_MODULE_VERSION_V2]: {
      ...V2_FEATURE,
      audit: { action: 'module_version.updated', target: { type: 'module_version', id: 'params.versionIdentifier' } },
    },
    [FEATURE_KEY.DELETE_MODULE_VERSION_V2]: {
      ...V2_FEATURE,
      audit: {
        action: 'module_version.deleted',
        target: { type: 'module_version', id: 'params.versionIdentifier' },
        after: 'none',
      },
    },
    [FEATURE_KEY.SAVE_MODULE_VERSION_V2]: {
      ...V2_FEATURE,
      audit: {
        action: 'module_version.saved',
        target: { type: 'module_version', id: 'params.versionIdentifier' },
        after: 'reload',
      },
    },
    [FEATURE_KEY.PROMOTE_MODULE_VERSION_V2]: {
      ...V2_FEATURE,
      audit: {
        action: 'module_version.promoted',
        target: { type: 'module_version', id: 'params.versionIdentifier' },
        after: 'reload',
      },
    },
    [FEATURE_KEY.CREATE_WORKFLOW_VERSION_V2]: {
      ...V2_FEATURE,
      audit: { action: 'workflow_version.created', target: { type: 'workflow_version', id: 'response.id' } },
    },
    [FEATURE_KEY.LIST_WORKFLOW_VERSIONS_V2]: {
      ...V2_FEATURE,
      audit: { skip: 'read' },
    },
    [FEATURE_KEY.GET_WORKFLOW_VERSION_V2]: {
      ...V2_FEATURE,
      audit: { skip: 'read' },
    },
    [FEATURE_KEY.UPDATE_WORKFLOW_VERSION_V2]: {
      ...V2_FEATURE,
      audit: {
        action: 'workflow_version.updated',
        target: { type: 'workflow_version', id: 'params.versionIdentifier' },
      },
    },
    [FEATURE_KEY.DELETE_WORKFLOW_VERSION_V2]: {
      ...V2_FEATURE,
      audit: {
        action: 'workflow_version.deleted',
        target: { type: 'workflow_version', id: 'params.versionIdentifier' },
        after: 'none',
      },
    },
    [FEATURE_KEY.SAVE_WORKFLOW_VERSION_V2]: {
      ...V2_FEATURE,
      audit: {
        action: 'workflow_version.saved',
        target: { type: 'workflow_version', id: 'params.versionIdentifier' },
        after: 'reload',
      },
    },
    [FEATURE_KEY.PROMOTE_WORKFLOW_VERSION_V2]: {
      ...V2_FEATURE,
      audit: {
        action: 'workflow_version.promoted',
        target: { type: 'workflow_version', id: 'params.versionIdentifier' },
        after: 'reload',
      },
    },
  },
};
