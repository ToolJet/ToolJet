export enum FEATURE_KEY {
  EXECUTE_WORKFLOW = 'execute_workflow',
  EXECUTE_WORKFLOW_FROM_APP = 'execute_workflow_from_app',
  WORKFLOW_EXECUTION_STATUS = 'workflow_execution_status',
  WORKFLOW_EXECUTION_DETAILS = 'workflow_execution_details',
  LIST_WORKFLOW_EXECUTIONS = 'list_workflow_executions',
  FETCH_EXECUTION_LOGS = 'fetch_execution_logs',
  FETCH_EXECUTION_NODES = 'fetch_execution_nodes',
  PREVIEW_QUERY_NODE = 'preview_query_node',

  CREATE_WORKFLOW_SCHEDULE = 'create_workflow_schedule',
  LIST_WORKFLOW_SCHEDULES = 'list_workflow_schedules',
  FIND_WORKFLOW_SCHEDULE = 'find_workflow_schedule',
  UPDATE_SCHEDULED_WORKFLOW = 'update_scheduled_workflow',
  ACTIVATE_SCHEDULED_WORKFLOW = 'activate_scheduled_workflow',
  REMOVE_SCHEDULED_WORKFLOW = 'remove_scheduled_workflow',

  WEBHOOK_TRIGGER_WORKFLOW = 'webhook_trigger_workflow',
  UPDATE_WORKFLOW_WEBHOOK_DETAILS = 'update_workflow_webhook_details',

  CREATE_WORKFLOW = 'create_workflow',
  WORKFLOW_PACKAGES = 'workflow_packages',
  TERMINATE_WORKFLOW_EXECUTION = 'terminate_workflow_execution',
  WORKFLOW_EXECUTION_STATE = 'workflow_execution_state',
  HUMAN_IN_THE_LOOP = 'human_in_the_loop',
  LIST_APPROVAL_REQUESTS = 'list_approval_requests',
  LIST_WORKSPACE_EXECUTIONS = 'list_workspace_executions',
  LIST_WORKFLOW_CONSUMERS = 'list_workflow_consumers',
  LIST_AGENT_MODELS = 'list_agent_models',
  AGENT_SKILLS = 'agent_skills',
  AGENT_EVALS = 'agent_evals',
}

// Queue and job name constants
export const WORKFLOW_SCHEDULE_QUEUE = 'workflow-schedule-queue';
export const WORKFLOW_EXECUTION_QUEUE = 'workflow-execution-queue';
export const SCHEDULE_JOB = 'workflow-scheduler-job';
export const EXECUTION_JOB = 'workflow-execution-job';
/** A node preview a builder's request waits for (enqueue-and-wait); same queue and workers as runs. */
export const PREVIEW_NODE_JOB = 'workflow-preview-node-job';

export const WORKFLOW_APPROVAL_TIMEOUT_QUEUE = 'workflow-approval-timeout-queue';
export const APPROVAL_DEADLINE_JOB = 'approval-deadline-job';
export const APPROVAL_REMINDER_JOB = 'approval-reminder-job';

/** Agent node eval runs; one job per run, keyed by the run id. */
export const AGENT_EVALS_QUEUE = 'agent-evals';
export const AGENT_EVAL_RUN_JOB = 'agent-eval-run';

export const WORKFLOW_EXECUTION_STATUS = {
  TRIGGERED: 'workflow_execution_triggered',
  RUNNING: 'workflow_execution_running',
  COMPLETED: 'workflow_execution_completed',
  ERROR: 'workflow_execution_error',
  TERMINATED: 'workflow_execution_terminated',
  WAITING: 'workflow_execution_waiting',
};

/** Values of WorkflowExecution.status (the run row), not job progress events. */
export const WORKFLOW_RUN_STATUS = {
  SUCCESS: 'success',
  FAILURE: 'failure',
  TERMINATED: 'terminated',
  WAITING: 'waiting',
  WAITING_FOR_DELAY: 'waiting_for_delay',
} as const;

export type WorkflowRunStatus = (typeof WORKFLOW_RUN_STATUS)[keyof typeof WORKFLOW_RUN_STATUS];

// Re-export types from types module for backward compatibility
export { WORKFLOW_TRIGGER_TYPE } from '../types';
export type { WorkflowTriggerType, ExecutionMetadata } from '../types';

// Re-export queue configuration constants
export * from './queue-config';
