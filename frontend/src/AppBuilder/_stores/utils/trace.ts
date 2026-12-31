import _ from 'lodash';
import type { LogSource } from './logSource';

/*
  A trace: one Debugger entry for something that started work in the app (a click or another component event, a page
  opening, a query's success or failure, an interaction in a Code mode app), listing what happened step by step and the
  values it changed. The entry is written at its first step, so an event with nothing to run leaves none, and it is
  updated in place while its steps run. Steps are told apart by id and nest by `parentId` (a query's On success actions
  under the query, a RunJS query's actions under it).

  The store keeps the entry in `debugger.logs` (type 'trace'). What is needed only while it runs (how many steps are
  still running, the values as they were when it last started running) is kept here, out of the store.
*/

export type TraceStepStatus = 'running' | 'ok' | 'failed' | 'skipped' | 'waiting' | 'delayed' | 'cancelled';

/** Statuses that keep a trace open: its end, and the values it changed, are worked out once none is left. */
const OPEN: TraceStepStatus[] = ['running', 'delayed'];

export type TraceWarningKind = 'ranAfterFailure' | 'ranBeforeConfirm';

export interface TraceWarning {
  kind: TraceWarningKind;
  /** The earlier step it is about. */
  stepId: string;
  /** The query to move the later steps under, when there is one. */
  queryName?: string;
}

export type TraceStepKind = 'action' | 'query' | 'log' | 'error' | 'navigation' | 'event';

/** A step that is known to come, from the saved event handlers (tracePlan.ts), until the step itself begins. */
export interface PlannedStep {
  label: string;
  via?: string;
  source?: LogSource;
  query?: LogSource;
  /** What runs after it, when it is a query: its On success actions. */
  planned?: PlannedStep[];
}

export interface TraceStep {
  id: string;
  /** What the step is, for its icon; an event action when not said. */
  kind?: TraceStepKind;
  parentId?: string;
  /** Why a nested step ran: 'On success', 'On failure', 'RunJS'… */
  via?: string;
  label: string;
  status: TraceStepStatus;
  /** Why it was skipped, failed, waits or was delayed, in plain words. */
  reason?: string;
  /** Its "Run only if", when it had one and it was true. Apart from `reason`, which a failure then sets. */
  condition?: string;
  /** A short summary of what it did: "25 rows". */
  summary?: string;
  /** Where the step is defined: the event handler, or a line of a Code mode app. */
  source?: LogSource;
  /** The query the step runs. */
  query?: LogSource;
  warning?: TraceWarning;
  /** Set when a debounced step ran after its wait. */
  delayedMs?: number;
  startedAt: number;
  endedAt?: number;
  /** The steps to come under it. Kept once they begin: the Debugger lists those that have no step yet. */
  planned?: PlannedStep[];
}

export interface TraceChange {
  path: string;
  before: string;
  after: string;
}

export type TraceTriggerKind = 'event' | 'pageLoad' | 'query' | 'interaction';

export interface TraceTrigger {
  kind: TraceTriggerKind;
  /** 'Button "Save" clicked', 'Page "Orders" opened', 'Click on "Save"'. */
  title: string;
  /** What the entry links to: the component, the page, the query. */
  source?: LogSource;
}

export interface Trace {
  trigger: TraceTrigger;
  startedAt: number;
  endedAt?: number;
  /** 'done' once nothing is running; a step that runs later (a debounce, a confirmation) opens it again. */
  status: 'running' | 'done';
  steps: TraceStep[];
  /** The top steps to come, as `planned` on a step. */
  planned?: PlannedStep[];
  changes: TraceChange[];
  /** How many changes were left out of `changes`. */
  moreChanges?: number;
  /** Steps past MAX_TRACE_STEPS are left out. */
  truncated?: boolean;
}

/** Where a step is, for code that runs it: passed along calls, plain data so it can sit in the store. */
export interface TraceContext {
  traceId: string;
  /** The step new steps nest under. */
  parentStepId?: string;
  via?: string;
}

export interface TraceStepContext {
  traceId: string;
  stepId: string;
}

/**
 * The step a Debugger entry came from, kept on the entry as `traceStep` so the trace and the entry link to each other.
 * Plain data, copied: a context can carry more than the two ids.
 */
export const stepRef = (step: TraceStepContext | null | undefined): TraceStepContext | undefined =>
  step?.traceId && step.stepId ? { traceId: step.traceId, stepId: step.stepId } : undefined;

export const MAX_TRACE_STEPS = 200;
export const MAX_TRACE_CHANGES = 50;
/** Traces whose bookkeeping is kept: one still running past this many newer ones loses its end and its changes. */
const MAX_RUNTIMES = 200;

interface TraceRuntime {
  moduleId: string;
  trigger: TraceTrigger;
  startedAt: number;
  /**
   * The module's exposed values when the trace started running, or started again. Only while it runs: holding it
   * after the end would keep every query result of that moment in memory.
   */
  before?: any;
  /** What changed while it ran, up to its last end. */
  changes: TraceChange[];
  moreChanges: number;
  open: number;
  logged: boolean;
  showEmpty: boolean;
  stepCount: number;
  extraChanges: TraceChange[];
  /** The top steps to come, until the entry is written. */
  planned?: PlannedStep[];
}

const runtimes = new Map<string, TraceRuntime>();
let traceCount = 0;
let stepCount = 0;

export const newTraceId = () => `trace-${Date.now().toString(36)}-${++traceCount}`;
export const newStepId = () => `step-${++stepCount}`;

export const isOpenStatus = (status: TraceStepStatus | undefined) => !!status && OPEN.includes(status);

export const getTraceRuntime = (traceId: string) => runtimes.get(traceId);

export const addTraceRuntime = (
  traceId: string,
  runtime: Omit<TraceRuntime, 'open' | 'logged' | 'stepCount' | 'changes' | 'moreChanges'>
) => {
  runtimes.set(traceId, { ...runtime, open: 0, logged: false, stepCount: 0, changes: [], moreChanges: 0 });
  if (runtimes.size > MAX_RUNTIMES) {
    // The oldest first: Maps keep insertion order.
    const oldest = runtimes.keys().next().value;
    if (oldest !== undefined) runtimes.delete(oldest);
  }
  return runtimes.get(traceId) as TraceRuntime;
};

export const resetTraceRuntimes = () => runtimes.clear();

/*
  The step running now, for code that runs synchronously inside it: an action's errors are logged by logError, which
  gets no trace, and an action that sets a component's value fires that component's events, which belong under it.
*/
let activeStep: TraceStepContext | null = null;

export const withActiveStep = <T>(step: TraceStepContext | null | undefined, run: () => T): T => {
  if (!step) return run();
  const previous = activeStep;
  activeStep = step;
  try {
    return run();
  } finally {
    activeStep = previous;
  }
};

export const currentActiveStep = () => activeStep;

const clip = (text: string, max: number) => (text.length > max ? `${text.slice(0, max - 1)}…` : text);

/** A value in one short line, for a change: 'Pen', 3, [12 items], {4 keys}. */
export const formatTraceValue = (value: unknown): string => {
  if (value === undefined) return 'undefined';
  if (value === null) return 'null';
  if (typeof value === 'string') return `'${clip(value, 40)}'`;
  if (typeof value === 'number' || typeof value === 'boolean') return String(value);
  if (typeof value === 'function') return 'function';
  let json: string | undefined;
  try {
    json = JSON.stringify(value);
  } catch {
    json = undefined;
  }
  if (json !== undefined && json.length <= 40) return json;
  if (Array.isArray(value)) return `[${value.length} item${value.length === 1 ? '' : 's'}]`;
  const keys = Object.keys(value as object).length;
  return `{${keys} key${keys === 1 ? '' : 's'}}`;
};

/** What a query returned, in a few words: "25 rows", "object with 4 keys". The result itself isn't kept. */
export const summarizeResult = (data: unknown): string => {
  if (data === undefined || data === null) return 'no data';
  if (Array.isArray(data)) return `${data.length} row${data.length === 1 ? '' : 's'}`;
  if (typeof data === 'object') {
    const keys = Object.keys(data as object).length;
    return `object with ${keys} key${keys === 1 ? '' : 's'}`;
  }
  if (typeof data === 'string') return 'text';
  return typeof data;
};

const queryState = (query: any): string => {
  if (!query) return 'not run';
  if (query.isLoading) return 'loading';
  if (query.error) return 'failed';
  if (query.data === undefined || (Array.isArray(query.data) && query.data.length === 0 && !query.rawData?.length))
    return 'no data';
  return summarizeResult(query.data);
};

interface DiffNames {
  components?: Record<string, string>;
  queries?: Record<string, string>;
}

const invert = (mapping: Record<string, string> = {}) =>
  Object.fromEntries(Object.entries(mapping).map(([name, id]) => [id, name]));

/** The names a trace's changes use: component and query names by id, from the module's name-to-id mappings. */
export const diffNamesFrom = (module: any): DiffNames => ({
  components: invert(module?.componentNameIdMapping),
  queries: invert(module?.queryNameIdMapping),
});

/**
 * What changed between two snapshots of a module's exposed values: component values, variables, page variables and
 * query states. The store replaces what changes and shares the rest, so only changed branches are compared.
 */
export const diffExposedValues = (
  before: any,
  after: any,
  names: DiffNames = {},
  limit = MAX_TRACE_CHANGES
): { changes: TraceChange[]; more: number } => {
  const changes: TraceChange[] = [];
  let more = 0;
  const push = (path: string, from: unknown, to: unknown, format = formatTraceValue) => {
    if (changes.length >= limit) {
      more++;
      return;
    }
    changes.push({ path, before: format(from), after: format(to) });
  };
  if (!before || !after || before === after) return { changes, more };

  const eachKey = (from: any = {}, to: any = {}, visit: (key: string, a: any, b: any) => void) => {
    if (from === to) return;
    for (const key of new Set([...Object.keys(from ?? {}), ...Object.keys(to ?? {})])) {
      if (from?.[key] !== to?.[key]) visit(key, from?.[key], to?.[key]);
    }
  };

  eachKey(before.components, after.components, (id, from, to) => {
    const name = names.components?.[id];
    // A component that has no name in this module is one being added or removed, not a value the trace changed.
    if (!name) return;
    eachKey(from, to, (key, a, b) => {
      if (typeof a === 'function' || typeof b === 'function') return;
      if (!_.isEqual(a, b)) push(`${name}.${key}`, a, b);
    });
  });
  eachKey(before.variables, after.variables, (key, a, b) => {
    if (!_.isEqual(a, b)) push(`variables.${key}`, a, b);
  });
  eachKey(before.page?.variables, after.page?.variables, (key, a, b) => {
    if (!_.isEqual(a, b)) push(`page.variables.${key}`, a, b);
  });
  eachKey(before.queries, after.queries, (id, a, b) => {
    const name = names.queries?.[id];
    if (!name) return;
    const from = queryState(a);
    let to = queryState(b);
    if (from === to && a?.data !== b?.data && !b?.isLoading) to = `${to} (new result)`;
    if (from !== to) push(`queries.${name}`, from, to, String as any);
  });
  return { changes, more };
};

/**
 * The changes of a trace that ran in more than one stretch (it ended, then a confirmed query or a late call ran in it):
 * each value's first `before` and latest `after`. A value back where it started is left out, as one diff would.
 */
export const mergeTraceChanges = (earlier: TraceChange[], later: TraceChange[]): TraceChange[] => {
  const merged = new Map(earlier.map((change) => [change.path, change]));
  for (const change of later) {
    const first = merged.get(change.path);
    if (!first) merged.set(change.path, change);
    else if (first.before === change.after) merged.delete(change.path);
    else merged.set(change.path, { ...change, before: first.before });
  }
  return [...merged.values()];
};

const plural = (count: number, word: string) => `${count} ${word}${count === 1 ? '' : 's'}`;

export const formatDuration = (ms: number | undefined) => {
  if (ms === undefined || !Number.isFinite(ms)) return '';
  if (ms < 1000) return `${Math.max(0, Math.round(ms))} ms`;
  return `${(ms / 1000).toFixed(ms < 10000 ? 1 : 0)} s`;
};

/** The worst thing in a trace, for its icon: a failure, a warning, a step still waiting, or none. */
export const traceOutcome = (trace: Trace | undefined): 'failed' | 'warning' | 'waiting' | 'running' | 'ok' => {
  const steps = trace?.steps ?? [];
  if (steps.some((step) => step.status === 'failed')) return 'failed';
  if (steps.some((step) => step.warning)) return 'warning';
  if (steps.some((step) => step.status === 'waiting')) return 'waiting';
  if (trace?.status === 'running') return 'running';
  return 'ok';
};

/** A query step's label without what is done to it: "getUsers" for "Run query getUsers". */
export const queryNameIn = (label: string) => label.replace(/^(Run|Preview) query /, '');

/** At most this many running steps are named on a trace's line: the rest are counted. */
const MAX_RUNNING_NAMES = 2;

// What a running trace is on: its running steps, without those that only wait for a step under them (a RunJS query).
const runningNow = (steps: TraceStep[]) => {
  const running = steps.filter((step) => step.status === 'running');
  const parents = new Set(running.map((step) => step.parentId));
  const names = running.filter((step) => !parents.has(step.id)).map((step) => queryNameIn(step.label));
  if (!names.length) return 'running…';
  const more = names.length - MAX_RUNNING_NAMES;
  return `running ${names.slice(0, MAX_RUNNING_NAMES).join(', ')}${more > 0 ? ` and ${more} more` : ''}`;
};

/** The trace's line in the Debugger list: "4 steps · 1 failed · running getStock", "4 steps · ready in 2.4 s". */
export const traceSummary = (trace: Trace): string => {
  const steps = trace.steps;
  if (!steps.length) return trace.trigger.kind === 'interaction' ? 'Nothing went through ToolJet' : 'Nothing ran';
  const count = (status: TraceStepStatus) => steps.filter((step) => step.status === status).length;
  const parts = [plural(steps.length, 'step')];
  if (count('failed')) parts.push(`${count('failed')} failed`);
  if (count('skipped')) parts.push(`${count('skipped')} skipped`);
  if (count('cancelled')) parts.push(`${count('cancelled')} cancelled`);
  if (count('waiting')) parts.push(`${count('waiting')} waiting`);
  const warnings = steps.filter((step) => step.warning).length;
  if (warnings) parts.push(plural(warnings, 'warning'));
  if (trace.status === 'running') parts.push(runningNow(steps));
  else if (trace.trigger.kind === 'pageLoad' && trace.endedAt !== undefined)
    parts.push(`ready in ${formatDuration(trace.endedAt - trace.startedAt)}`);
  return parts.join(' · ');
};
