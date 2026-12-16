import { FEATURE_KEY, REVIEW_AUDIT_KEYS } from './index';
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
    // Compare, reviews and AI-turn snapshots are on trial and Pro and above.
    // Compare itself is a read. The review endpoints that share this feature write their own action types.
    [FEATURE_KEY.COMPARE]: {
      license: LICENSE_FIELD.VERSION_REVIEW,
      shouldNotSkipPublicApp: true,
      auditLogsKeys: [
        REVIEW_AUDIT_KEYS.OPENED,
        REVIEW_AUDIT_KEYS.REREQUESTED,
        REVIEW_AUDIT_KEYS.CLOSED,
        REVIEW_AUDIT_KEYS.REOPENED,
        REVIEW_AUDIT_KEYS.MERGED_WITHOUT_APPROVAL,
        REVIEW_AUDIT_KEYS.APPROVALS_RESET,
        REVIEW_AUDIT_KEYS.REVIEWERS_CHANGED,
        REVIEW_AUDIT_KEYS.INVALIDATED,
      ],
    },
    // One endpoint records an approval, a request for changes or a dismissal.
    [FEATURE_KEY.REVIEW_APPROVE]: {
      license: LICENSE_FIELD.VERSION_REVIEW,
      shouldNotSkipPublicApp: true,
      auditLogsKey: REVIEW_AUDIT_KEYS.APPROVED,
      auditLogsKeys: [REVIEW_AUDIT_KEYS.CHANGES_REQUESTED, REVIEW_AUDIT_KEYS.DISMISSED],
    },
    [FEATURE_KEY.REVIEW_OVERRIDE]: {
      license: LICENSE_FIELD.VERSION_REVIEW,
      shouldNotSkipPublicApp: true,
      auditLogsKey: REVIEW_AUDIT_KEYS.OVERRIDE,
    },
    // Undo an AI turn. A public app must not widen who can rewrite its draft.
    [FEATURE_KEY.SNAPSHOT_RESTORE]: {
      license: LICENSE_FIELD.VERSION_REVIEW,
      shouldNotSkipPublicApp: true,
      auditLogsKey: 'APP_UPDATE',
    },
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
    // Promoting, and reading what a promote would need (missing tables): a public app must not widen who may do either.
    [FEATURE_KEY.PROMOTE]: {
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
