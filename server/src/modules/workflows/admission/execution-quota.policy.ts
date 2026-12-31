import { LICENSE_LIMIT } from '@modules/licensing/constants';
import { WorkflowLimits, positiveOr } from '@modules/workflows/limits/workflow-limits';

export interface QuotaPeriod {
  /** Stable id used in Redis keys: YYYY-MM-DD or YYYY-MM. */
  id: string;
  start: Date;
  end: Date;
}

/** The UTC day and month containing `now`. */
export function quotaPeriods(now: Date): { day: QuotaPeriod; month: QuotaPeriod } {
  const y = now.getUTCFullYear();
  const m = now.getUTCMonth();
  const d = now.getUTCDate();
  const pad = (n: number) => String(n).padStart(2, '0');
  return {
    day: {
      id: `${y}-${pad(m + 1)}-${pad(d)}`,
      start: new Date(Date.UTC(y, m, d)),
      end: new Date(Date.UTC(y, m, d + 1)),
    },
    month: { id: `${y}-${pad(m + 1)}`, start: new Date(Date.UTC(y, m, 1)), end: new Date(Date.UTC(y, m + 1, 1)) },
  };
}

/** The `workflows` section of the licence terms, as it may arrive ('' and strings included). */
export interface WorkflowPlanQuota {
  workspace?: { daily_executions?: unknown; monthly_executions?: unknown };
  instance?: { daily_executions?: unknown; monthly_executions?: unknown };
}

/** null = no limit. */
export interface QuotaLimits {
  workspaceDaily: number | null;
  workspaceMonthly: number | null;
  instanceDaily: number | null;
  instanceMonthly: number | null;
}

// 0 → no runs; '', null, non-number → default cap; 'UNLIMITED' or a missing section → no limit.
export function quotaLimitsFromPlan(plan: WorkflowPlanQuota | undefined, limits: WorkflowLimits): QuotaLimits {
  const read = (section: { [key: string]: unknown } | undefined, key: string, fallback: number) => {
    if (!section) return null;
    const value = section[key];
    if (value === LICENSE_LIMIT.UNLIMITED) return null;
    return value === 0 || value === '0' ? 0 : positiveOr(value, fallback);
  };
  const defaults = limits.quotaDefaults;
  return {
    workspaceDaily: read(plan?.workspace, 'daily_executions', defaults.workspaceDailyExecutions),
    workspaceMonthly: read(plan?.workspace, 'monthly_executions', defaults.workspaceMonthlyExecutions),
    instanceDaily: read(plan?.instance, 'daily_executions', defaults.instanceDailyExecutions),
    instanceMonthly: read(plan?.instance, 'monthly_executions', defaults.instanceMonthlyExecutions),
  };
}
