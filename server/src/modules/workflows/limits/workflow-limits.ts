// Defaults, then plan (run timeout only), then env; 0/''/NaN → fallback, never unbounded.

export interface WorkflowLimits {
  run: {
    timeoutSeconds: number;
    maxNodes: number;
    maxDepth: number;
    maxChildren: number;
    maxLoopIterations: number;
    maxFilterItems: number;
    maxLogEntries: number;
    maxLogBytes: number;
    maxNodeResultBytes: number;
    maxStateBytes: number;
    /** A data-source response a workflow query may receive (HTTP plugins stop reading past it). */
    maxResponseBytes: number;
    /** 0 = none: a step may use its run's remaining time. */
    stepTimeoutMs: number;
    /** How long a sync request waits for a worker on top of the run timeout before answering 202. */
    syncQueueWaitSeconds: number;
  };
  trigger: { maxPayloadBytes: number };
  ratesPerMinute: {
    anonymousPerWorkflow: number;
    anonymousPerWorkspace: number;
    appPerUserPerWorkflow: number;
    webhookPerWorkflow: number;
    editorPerUser: number;
    anonymousPerInstance: number;
    approvalLinkPerLink: number;
    rebuildsPerUser: number;
    outboundPerWorkspace: number;
  };
  concurrency: {
    activeRunsPerWorkspace: number;
    queuedRunsPerWorkspace: number;
    waitingSyncRequestsPerPod: number;
    /** Python processes one pod runs at once; more wait for a free slot. */
    pythonProcessesPerPod: number;
    bundleBuildsPerPod: number;
    activeRunsPerInstance: number;
    queuedRunsPerInstance: number;
    /** How long a run may wait in the queue for a free slot before it fails. */
    maxQueueWaitSeconds: number;
    streamsPerRun: number;
    streamsPerPod: number;
    tooljetDbQueriesPerWorkspace: number;
  };
  waiting: { maxWaitingRunsPerWorkspace: number };
  notifications: { perWorkspacePerHour: number };
  schedules: {
    maxPerWorkflow: number;
    maxPerWorkspace: number;
    /** Each schedule's runs start a fixed 0..N seconds after their time, spreading bursts. */
    jitterMaxSeconds: number;
  };
  /** Daily/monthly execution caps used when the plan's value is '', null or missing. */
  quotaDefaults: {
    workspaceDailyExecutions: number;
    workspaceMonthlyExecutions: number;
    instanceDailyExecutions: number;
    instanceMonthlyExecutions: number;
  };
}

const MB = 1024 * 1024;

export const DEFAULT_WORKFLOW_LIMITS: WorkflowLimits = Object.freeze({
  run: {
    timeoutSeconds: 60,
    maxNodes: 1000,
    maxDepth: 5,
    maxChildren: 50,
    maxLoopIterations: 1000,
    maxFilterItems: 10000,
    maxLogEntries: 1000,
    maxLogBytes: 1 * MB,
    maxNodeResultBytes: 5 * MB,
    maxStateBytes: 20 * MB,
    maxResponseBytes: 10 * MB,
    stepTimeoutMs: 0,
    syncQueueWaitSeconds: 30,
  },
  trigger: { maxPayloadBytes: 1 * MB },
  ratesPerMinute: {
    anonymousPerWorkflow: 30,
    anonymousPerWorkspace: 120,
    appPerUserPerWorkflow: 60,
    webhookPerWorkflow: 100,
    editorPerUser: 60,
    anonymousPerInstance: 600,
    approvalLinkPerLink: 20,
    rebuildsPerUser: 10,
    outboundPerWorkspace: 600,
  },
  concurrency: {
    activeRunsPerWorkspace: 10,
    queuedRunsPerWorkspace: 200,
    waitingSyncRequestsPerPod: 100,
    pythonProcessesPerPod: 4,
    bundleBuildsPerPod: 2,
    activeRunsPerInstance: 200,
    queuedRunsPerInstance: 5000,
    maxQueueWaitSeconds: 1800,
    streamsPerRun: 5,
    streamsPerPod: 1000,
    tooljetDbQueriesPerWorkspace: 5,
  },
  waiting: { maxWaitingRunsPerWorkspace: 500 },
  notifications: { perWorkspacePerHour: 200 },
  schedules: { maxPerWorkflow: 20, maxPerWorkspace: 200, jitterMaxSeconds: 30 },
  quotaDefaults: {
    workspaceDailyExecutions: 500,
    workspaceMonthlyExecutions: 10000,
    instanceDailyExecutions: 25000,
    instanceMonthlyExecutions: 50000,
  },
}) as WorkflowLimits;

type Section = keyof WorkflowLimits;
type LimitPath = { [S in Section]: `${S}.${Extract<keyof WorkflowLimits[S], string>}` }[Section];

/** The env var that overrides each limit. The run timeout keeps its existing name. */
export const WORKFLOW_LIMIT_ENV_VARS: Record<LimitPath, string> = {
  'run.timeoutSeconds': 'WORKFLOW_TIMEOUT_SECONDS',
  'run.maxNodes': 'WORKFLOW_LIMIT_MAX_NODES',
  'run.maxDepth': 'WORKFLOW_LIMIT_MAX_DEPTH',
  'run.maxChildren': 'WORKFLOW_LIMIT_MAX_CHILDREN',
  'run.maxLoopIterations': 'WORKFLOW_LIMIT_MAX_LOOP_ITERATIONS',
  'run.maxFilterItems': 'WORKFLOW_LIMIT_MAX_FILTER_ITEMS',
  'run.maxLogEntries': 'WORKFLOW_LIMIT_MAX_LOG_ENTRIES',
  'run.maxLogBytes': 'WORKFLOW_LIMIT_MAX_LOG_BYTES',
  'run.maxNodeResultBytes': 'WORKFLOW_LIMIT_MAX_NODE_RESULT_BYTES',
  'run.maxStateBytes': 'WORKFLOW_LIMIT_MAX_STATE_BYTES',
  'run.maxResponseBytes': 'WORKFLOW_LIMIT_MAX_RESPONSE_BYTES',
  'run.stepTimeoutMs': 'WORKFLOW_LIMIT_STEP_TIMEOUT_MS',
  'run.syncQueueWaitSeconds': 'WORKFLOW_LIMIT_SYNC_QUEUE_WAIT_SECONDS',
  'trigger.maxPayloadBytes': 'WORKFLOW_LIMIT_MAX_PAYLOAD_BYTES',
  'ratesPerMinute.anonymousPerWorkflow': 'WORKFLOW_LIMIT_ANONYMOUS_RUNS_PER_WORKFLOW_PER_MINUTE',
  'ratesPerMinute.anonymousPerWorkspace': 'WORKFLOW_LIMIT_ANONYMOUS_RUNS_PER_WORKSPACE_PER_MINUTE',
  'ratesPerMinute.appPerUserPerWorkflow': 'WORKFLOW_LIMIT_APP_RUNS_PER_USER_PER_WORKFLOW_PER_MINUTE',
  'ratesPerMinute.webhookPerWorkflow': 'WORKFLOW_LIMIT_WEBHOOK_RUNS_PER_WORKFLOW_PER_MINUTE',
  'ratesPerMinute.editorPerUser': 'WORKFLOW_LIMIT_EDITOR_RUNS_PER_USER_PER_MINUTE',
  'ratesPerMinute.anonymousPerInstance': 'WORKFLOW_LIMIT_ANONYMOUS_RUNS_PER_INSTANCE_PER_MINUTE',
  'ratesPerMinute.approvalLinkPerLink': 'WORKFLOW_LIMIT_APPROVAL_LINK_REQUESTS_PER_LINK_PER_MINUTE',
  'ratesPerMinute.rebuildsPerUser': 'WORKFLOW_LIMIT_BUNDLE_REBUILDS_PER_USER_PER_MINUTE',
  'ratesPerMinute.outboundPerWorkspace': 'WORKFLOW_LIMIT_OUTBOUND_REQUESTS_PER_WORKSPACE_PER_MINUTE',
  'concurrency.activeRunsPerWorkspace': 'WORKFLOW_LIMIT_ACTIVE_RUNS_PER_WORKSPACE',
  'concurrency.queuedRunsPerWorkspace': 'WORKFLOW_LIMIT_QUEUED_RUNS_PER_WORKSPACE',
  'concurrency.waitingSyncRequestsPerPod': 'WORKFLOW_LIMIT_WAITING_SYNC_REQUESTS_PER_POD',
  'concurrency.pythonProcessesPerPod': 'WORKFLOW_LIMIT_PYTHON_PROCESSES_PER_POD',
  'concurrency.bundleBuildsPerPod': 'WORKFLOW_LIMIT_BUNDLE_BUILDS_PER_POD',
  'concurrency.activeRunsPerInstance': 'WORKFLOW_LIMIT_ACTIVE_RUNS_PER_INSTANCE',
  'concurrency.queuedRunsPerInstance': 'WORKFLOW_LIMIT_QUEUED_RUNS_PER_INSTANCE',
  'concurrency.maxQueueWaitSeconds': 'WORKFLOW_LIMIT_MAX_QUEUE_WAIT_SECONDS',
  'concurrency.streamsPerRun': 'WORKFLOW_LIMIT_STREAMS_PER_RUN',
  'concurrency.streamsPerPod': 'WORKFLOW_LIMIT_STREAMS_PER_POD',
  'concurrency.tooljetDbQueriesPerWorkspace': 'WORKFLOW_LIMIT_TOOLJET_DB_QUERIES_PER_WORKSPACE',
  'waiting.maxWaitingRunsPerWorkspace': 'WORKFLOW_LIMIT_MAX_WAITING_RUNS_PER_WORKSPACE',
  'notifications.perWorkspacePerHour': 'WORKFLOW_LIMIT_NOTIFICATIONS_PER_WORKSPACE_PER_HOUR',
  'schedules.maxPerWorkflow': 'WORKFLOW_LIMIT_MAX_SCHEDULES_PER_WORKFLOW',
  'schedules.maxPerWorkspace': 'WORKFLOW_LIMIT_MAX_SCHEDULES_PER_WORKSPACE',
  'schedules.jitterMaxSeconds': 'WORKFLOW_LIMIT_SCHEDULE_JITTER_SECONDS',
  'quotaDefaults.workspaceDailyExecutions': 'WORKFLOW_LIMIT_DEFAULT_WORKSPACE_DAILY_EXECUTIONS',
  'quotaDefaults.workspaceMonthlyExecutions': 'WORKFLOW_LIMIT_DEFAULT_WORKSPACE_MONTHLY_EXECUTIONS',
  'quotaDefaults.instanceDailyExecutions': 'WORKFLOW_LIMIT_DEFAULT_INSTANCE_DAILY_EXECUTIONS',
  'quotaDefaults.instanceMonthlyExecutions': 'WORKFLOW_LIMIT_DEFAULT_INSTANCE_MONTHLY_EXECUTIONS',
};

export function positiveOr(value: unknown, fallback: number): number {
  if (value === null || value === undefined || value === '') return fallback;
  const n = Number(value);
  return Number.isFinite(n) && n > 0 ? n : fallback;
}

export interface WorkflowPlanLimits {
  /** The plan's `workflows.execution_timeout`, as stored (may be 0, '' or missing). */
  executionTimeoutSeconds?: unknown;
}

export function resolveWorkflowLimits(
  env: Record<string, string | undefined>,
  plan: WorkflowPlanLimits = {}
): WorkflowLimits {
  const limits = structuredClone(DEFAULT_WORKFLOW_LIMITS) as WorkflowLimits;
  limits.run.timeoutSeconds = positiveOr(plan.executionTimeoutSeconds, limits.run.timeoutSeconds);

  for (const [path, envVar] of Object.entries(WORKFLOW_LIMIT_ENV_VARS)) {
    const [section, field] = path.split('.') as [Section, string];
    const group = limits[section] as unknown as Record<string, number>;
    group[field] = positiveOr(env[envVar], group[field]);
  }
  return limits;
}
