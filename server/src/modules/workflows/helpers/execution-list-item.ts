import { ExecutionListItem, ExecutionListRow } from '../types/execution-list';
import { WORKFLOW_TRIGGER_TYPE } from '../types';
import { describeCadence } from './schedule-cron';
import { AppVersionType } from '@entities/app_version.entity';

type ScheduleLike = { name?: string | null; type: string; details?: Record<string, unknown> | null } | null | undefined;

/** The schedule's name, or its cadence as the upcoming-runs panel words it. */
export const describeSchedule = (schedule: ScheduleLike): string | null => {
  if (!schedule) return null;
  return schedule.name || describeCadence({ type: schedule.type, details: schedule.details ?? {} });
};

const iso = (value: Date | string | null | undefined): string | null => {
  if (!value) return null;
  return value instanceof Date ? value.toISOString() : new Date(value).toISOString();
};

const versionDisplayName = (version: NonNullable<ExecutionListRow['appVersion']>): string =>
  version.versionType === AppVersionType.BRANCH && version.branch?.name ? version.branch.name : version.name;

/**
 * A run from before the run history columns, not yet filled by BackfillWorkspaceColumnsOnWorkflowExecutions
 * (it runs after the upgrade reopens writes): derive what that backfill will write, so the list shows the same.
 * TODO: remove at the next LTS cutoff, once every supported upgrade path has run that backfill.
 */
const legacyRunHistory = (row: ExecutionListRow) =>
  row.organizationId
    ? { triggerType: row.triggerType, startedAt: row.startedAt, finishedAt: row.finishedAt }
    : {
        triggerType: row.scheduleId ? WORKFLOW_TRIGGER_TYPE.SCHEDULE : WORKFLOW_TRIGGER_TYPE.UNKNOWN,
        startedAt: row.createdAt,
        finishedAt: row.executed ? row.updatedAt : null,
      };

/** Raw DB status plus executed; display state needs live job state, so the browser derives it. */
export const toExecutionListItem = (row: ExecutionListRow): ExecutionListItem => {
  const history = legacyRunHistory(row);
  return {
    id: row.id,
    workflow: row.app ? { id: row.app.id, name: row.app.name } : null,
    status: row.status ?? null,
    executed: !!row.executed,
    triggerType: history.triggerType ?? WORKFLOW_TRIGGER_TYPE.UNKNOWN,
    schedule: row.schedule ? { id: row.schedule.id, name: describeSchedule(row.schedule) } : null,
    startedAt: iso(history.startedAt),
    finishedAt: iso(history.finishedAt),
    createdAt: iso(row.createdAt),
    version: row.appVersion ? { id: row.appVersion.id, name: versionDisplayName(row.appVersion) } : null,
    environment: row.environment ? { id: row.environment.id, name: row.environment.name } : null,
  };
};
