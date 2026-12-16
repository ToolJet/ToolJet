import { FEATURE_KEY } from './index';
import { MODULES } from '@modules/app/constants/modules';
import { FeaturesConfig } from '../types';
import { LICENSE_FIELD } from '@modules/licensing/constants';

export const FEATURES: FeaturesConfig = {
  [MODULES.WORKFLOWS]: {
    [FEATURE_KEY.EXECUTE_WORKFLOW]: {
      auditLogsKey: 'EXECUTE_WORKFLOW',
      skipAuditLogs: true,
    },

    [FEATURE_KEY.EXECUTE_WORKFLOW_FROM_APP]: {
      auditLogsKey: 'EXECUTE_WORKFLOW',
      skipAuditLogs: true,
    },
    [FEATURE_KEY.WORKFLOW_EXECUTION_STATUS]: {},
    [FEATURE_KEY.WORKFLOW_EXECUTION_DETAILS]: {}, //Basic plan users can access worfklows
    [FEATURE_KEY.LIST_WORKFLOW_EXECUTIONS]: {},
    [FEATURE_KEY.FETCH_EXECUTION_LOGS]: {},
    [FEATURE_KEY.FETCH_EXECUTION_NODES]: {},
    [FEATURE_KEY.PREVIEW_QUERY_NODE]: {
      auditLogsKey: 'PREVIEW_QUERY_NODE',
    },

    [FEATURE_KEY.CREATE_WORKFLOW_SCHEDULE]: {},
    [FEATURE_KEY.LIST_WORKFLOW_SCHEDULES]: {},
    [FEATURE_KEY.FIND_WORKFLOW_SCHEDULE]: {},
    [FEATURE_KEY.UPDATE_SCHEDULED_WORKFLOW]: {},
    [FEATURE_KEY.ACTIVATE_SCHEDULED_WORKFLOW]: {},
    [FEATURE_KEY.REMOVE_SCHEDULED_WORKFLOW]: {},

    [FEATURE_KEY.WEBHOOK_TRIGGER_WORKFLOW]: {
      auditLogsKey: 'WEBHOOK_TRIGGER_WORKFLOW',
      allowFailedAuditLogs: true,
      skipAuditLogs: true,
    },
    [FEATURE_KEY.UPDATE_WORKFLOW_WEBHOOK_DETAILS]: {},

    [FEATURE_KEY.CREATE_WORKFLOW]: {
      auditLogsKey: 'CREATE_WORKFLOW',
    },
    [FEATURE_KEY.CREATE_WORKFLOW_V2]: {
      license: LICENSE_FIELD.EXTERNAL_API,
      skipAuditLogs: true,
      shouldNotSkipPublicApp: true,
      audit: { action: 'workflow.created', target: { type: 'workflow', id: 'response.id' } },
    },

    [FEATURE_KEY.WORKFLOW_PACKAGES]: {
      auditLogsKey: 'WORKFLOW_PACKAGES',
    },

    [FEATURE_KEY.TERMINATE_WORKFLOW_EXECUTION]: {},
    [FEATURE_KEY.WORKFLOW_EXECUTION_STATE]: {},
    // The approvals service writes the resolve entry itself (with the decision metadata); the key
    // only makes it selectable in the audit log action filter.
    [FEATURE_KEY.HUMAN_IN_THE_LOOP]: {
      auditLogsKey: 'WORKFLOW_APPROVAL_RESOLVED',
      skipAuditLogs: true,
    },
    [FEATURE_KEY.LIST_APPROVAL_REQUESTS]: {},
    [FEATURE_KEY.LIST_WORKSPACE_EXECUTIONS]: {},
    [FEATURE_KEY.LIST_WORKFLOW_CONSUMERS]: {},
  },
};
