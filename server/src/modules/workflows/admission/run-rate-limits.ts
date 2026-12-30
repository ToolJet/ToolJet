import { createHash } from 'crypto';
import { WorkflowLimits } from '@modules/workflows/limits/workflow-limits';

export type RunEntry = 'editor' | 'preview' | 'app' | 'webhook' | 'approval' | 'build';

/** Entries that start a run: their payload becomes job data and they join the queue's backlog. */
export const RUN_STARTING_ENTRIES: ReadonlySet<RunEntry> = new Set(['editor', 'app', 'webhook']);

export interface RunCaller {
  userId?: string | null;
  approvalToken?: string | null;
  workflowId?: string | null;
  organizationId?: string | null;
}

export interface RateBucket {
  key: string;
  limit: number;
}

export const RUN_RATE_WINDOW_MS = 60_000;

// Unresolved scopes share 'unknown', so omitting an id never escapes the limit.
export function runRateBuckets(entry: RunEntry, caller: RunCaller, limits: WorkflowLimits): RateBucket[] {
  const rates = limits.ratesPerMinute;
  const id = (value?: string | null) => value || 'unknown';

  switch (entry) {
    case 'editor':
    case 'preview':
      return [{ key: `${entry}:user:${id(caller.userId)}`, limit: rates.editorPerUser }];
    case 'app':
      if (caller.userId) {
        return [{ key: `app:user:${caller.userId}:wf:${id(caller.workflowId)}`, limit: rates.appPerUserPerWorkflow }];
      }
      return [
        { key: `anon:wf:${id(caller.workflowId)}`, limit: rates.anonymousPerWorkflow },
        { key: `anon:ws:${id(caller.organizationId)}`, limit: rates.anonymousPerWorkspace },
        { key: 'anon:instance', limit: rates.anonymousPerInstance },
      ];
    case 'webhook':
      return [{ key: `webhook:wf:${id(caller.workflowId)}`, limit: rates.webhookPerWorkflow }];
    case 'approval':
      return [{ key: `approval:link:${linkKey(caller.approvalToken)}`, limit: rates.approvalLinkPerLink }];
    case 'build':
      // Saving packages or rebuilding runs npm/pip on the web pod
      return [{ key: `build:user:${id(caller.userId)}`, limit: rates.rebuildsPerUser }];
  }
}

// The token is the link's secret: keep it out of Redis key names
function linkKey(token?: string | null): string {
  return token ? createHash('sha256').update(token).digest('hex').slice(0, 32) : 'unknown';
}
