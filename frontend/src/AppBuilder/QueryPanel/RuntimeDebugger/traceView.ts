// What the Debugger shows for a trace (see _stores/utils/trace.ts): its steps as numbered rows, nested steps under the
// step that started them, the warnings and how to get the intended result, and for a page load which steps ran
// together and which was slowest. Pure: the component only draws these rows.
import { formatDuration, isOpenStatus, queryNameIn } from '@/AppBuilder/_stores/utils/trace';
import { isPlannedStep } from '@/AppBuilder/_stores/utils/tracePlan';
import type { PlannedStep, Trace, TraceStep, TraceStepStatus } from '@/AppBuilder/_stores/utils/trace';
import type { LogSource } from '@/AppBuilder/_stores/utils/logSource';

/** A step's status, or that of one known to come: it hasn't started, or its turn never came. */
export type RowStatus = TraceStepStatus | 'notStarted' | 'notRun';

export type RowStep = Omit<TraceStep, 'status'> & { status: RowStatus };

export interface TraceRow {
  step: RowStep;
  /** '3', or '3.1' for the first step under step 3. */
  number: string;
  depth: number;
  /** The first nested step of its parent carries why its group ran: 'On failure', 'RunJS'. */
  groupLabel?: string;
  duration?: string;
  /** A page load's notes: what ran together, what waited. */
  notes: string[];
  slowest?: boolean;
  warning?: { text: string; fix: string };
}

export const STATUS_LABELS: Record<RowStatus, string> = {
  running: 'running',
  ok: 'ran',
  failed: 'failed',
  skipped: 'skipped',
  waiting: 'waiting',
  delayed: 'delayed',
  cancelled: 'cancelled',
  notStarted: 'not started',
  notRun: "didn't run",
};

const durationOf = (step: RowStep) => {
  if (step.endedAt === undefined || !['ok', 'failed'].includes(step.status)) return undefined;
  return step.endedAt - step.startedAt;
};

/** How long something still running has run, in whole seconds: "42 s", "1 min 5 s". */
export const formatElapsed = (ms: number) => {
  const seconds = Math.max(0, Math.floor(ms / 1000));
  return seconds < 60 ? `${seconds} s` : `${Math.floor(seconds / 60)} min ${seconds % 60} s`;
};

// A step its trace could tell the steps after it about: one that failed or waits for a confirmation.
const warningFor = (step: RowStep, numbers: Map<string, string>) => {
  const warning = step.warning;
  if (!warning) return undefined;
  const number = numbers.get(warning.stepId) ?? '?';
  const target = warning.queryName ? `${warning.queryName}'s` : "that query's";
  if (warning.kind === 'ranAfterFailure') {
    return {
      text: `Ran even though step ${number} failed`,
      fix: `Actions don't wait for a query to succeed: each one runs after the one before it ends, however it ended. To run this only when the query succeeds, move the steps after step ${number} into ${target} On success event.`,
    };
  }
  return {
    text: `Ran before the user confirmed step ${number}`,
    fix: `A query that asks for confirmation doesn't hold the actions after it. To run them after the user confirms and the query succeeds, move the steps after step ${number} into ${target} On success event.`,
  };
};

// A page load: a step that overlapped another ran together with it; one that started as another ended waited for it.
const pageLoadNotes = (steps: TraceStep[]) => {
  const notes = new Map<string, string[]>();
  const timed = steps.filter((step) => step.endedAt !== undefined);
  timed.forEach((step, index) => {
    const list: string[] = [];
    const together = timed.filter(
      (other) =>
        other !== step && other.startedAt < (step.endedAt as number) && step.startedAt < (other.endedAt as number)
    );
    if (together.length) list.push(`ran together with ${together.map((other) => queryNameIn(other.label)).join(', ')}`);
    else if (index > 0) {
      const previous = timed[index - 1];
      if (step.startedAt >= (previous.endedAt as number))
        list.push(`started after ${queryNameIn(previous.label)} finished`);
    }
    notes.set(step.id, list);
  });
  let slowest: string | undefined;
  if (timed.length > 1) {
    slowest = timed.reduce((worst, step) => ((durationOf(step) ?? 0) > (durationOf(worst) ?? 0) ? step : worst)).id;
  }
  return { notes, slowest };
};

// Whether a step known to come can still run, from the step it comes under (none: a top step).
const plannedStatus = (trace: Trace, planned: PlannedStep, parent: TraceStep | undefined): RowStatus => {
  const ahead = trace.status === 'running' ? 'notStarted' : 'notRun';
  if (!parent) return ahead;
  if (isOpenStatus(parent.status) || parent.status === 'waiting') return 'notStarted';
  if (parent.status === 'ok') return ahead;
  return parent.status === 'failed' && planned.via !== 'On success' ? ahead : 'notRun';
};

/** The rows of a trace's step list, parents before their nested steps. */
export const traceRows = (trace: Trace | undefined): TraceRow[] => {
  if (!trace) return [];
  const known = new Set(trace.steps.map((step) => step.id));
  const children = new Map<string | undefined, TraceStep[]>();
  for (const step of trace.steps) {
    // A step whose parent was left out (past the step limit) is shown at the top.
    const parent = step.parentId && known.has(step.parentId) ? step.parentId : undefined;
    children.set(parent, [...(children.get(parent) ?? []), step]);
  }

  const numbers = new Map<string, string>();
  const ordered: { step: RowStep; number: string; depth: number; groupLabel?: string }[] = [];
  // Adds a list of sibling rows; `nest` adds what goes under each, given its number.
  const addRows = (steps: RowStep[], prefix: string, depth: number, nest: (index: number, number: string) => void) => {
    let lastVia: string | undefined;
    steps.forEach((step, index) => {
      const number = prefix ? `${prefix}.${index + 1}` : String(index + 1);
      numbers.set(step.id, number);
      const groupLabel = depth > 0 && step.via && step.via !== lastVia ? step.via : undefined;
      lastVia = step.via;
      ordered.push({ step, number, depth, groupLabel });
      nest(index, number);
    });
  };
  const plannedRow = ({ planned: _next, ...step }: PlannedStep, status: RowStatus, id: string): RowStep => ({
    ...step,
    id,
    status,
    startedAt: trace.startedAt,
  });
  const walkPlanned = (planned: PlannedStep[], status: RowStatus, parentId: string, prefix: string, depth: number) => {
    const rows = planned.map((step, index) => plannedRow(step, status, `${parentId}/${index}`));
    addRows(rows, prefix, depth, (index, number) =>
      walkPlanned(planned[index].planned ?? [], status, rows[index].id, number, depth + 1)
    );
  };
  // The steps under `parent` that began, in the order they did, then the ones known to come.
  const walk = (parent: TraceStep | undefined, planned: PlannedStep[], prefix: string, depth: number) => {
    const begun = children.get(parent?.id) ?? [];
    // Past the step limit a step that ran has no row: what is left of the plan can't be told from it.
    const ahead = trace.truncated ? [] : planned.filter((item) => !begun.some((step) => isPlannedStep(item, step)));
    const rows = ahead.map((item, index) =>
      plannedRow(item, plannedStatus(trace, item, parent), `${parent?.id ?? 'top'}/${index}`)
    );
    addRows([...begun, ...rows], prefix, depth, (index, number) => {
      const step = begun[index];
      if (step) {
        // One that hasn't run its query (skipped, delayed) has only the chain it was planned with.
        const next = step.planned ?? planned.find((item) => isPlannedStep(item, step))?.planned ?? [];
        walk(step, next, number, depth + 1);
      } else {
        const at = index - begun.length;
        walkPlanned(ahead[at].planned ?? [], rows[at].status, rows[at].id, number, depth + 1);
      }
    });
  };
  walk(undefined, trace.planned ?? [], '', 0);

  const page = trace.trigger.kind === 'pageLoad' ? pageLoadNotes(children.get(undefined) ?? []) : undefined;
  return ordered.map(({ step, number, depth, groupLabel }) => ({
    step,
    number,
    depth,
    groupLabel,
    duration: durationOf(step) !== undefined ? formatDuration(durationOf(step)) : undefined,
    notes: page?.notes.get(step.id) ?? [],
    slowest: page?.slowest === step.id || undefined,
    warning: warningFor(step, numbers),
  }));
};

export interface StepLink {
  /** What it opens, as a button says it: 'Open action', 'Open query', 'Open index.tsx:21', 'Go to line 3'. */
  label: string;
  /** Short, for the step's button: 'Action', 'Query', 'index.tsx:21', 'Line 3'. */
  short: string;
  kind: 'action' | 'query' | 'code' | 'line';
  target: LogSource;
}

/** Where a step links to: the action that runs it, the query it runs, the line of code that asked for it. */
export const stepLinks = (step: Pick<TraceStep, 'source' | 'query'>): StepLink[] => {
  const links: StepLink[] = [];
  const source = step.source;
  if (source?.kind === 'event') links.push({ label: 'Open action', short: 'Action', kind: 'action', target: source });
  if (source?.kind === 'code') {
    const place = `${source.path.split('/').pop()}${source.line ? `:${source.line}` : ''}`;
    links.push({ label: `Open ${place}`, short: place, kind: 'code', target: source });
  }
  if (source?.kind === 'query' && source.line)
    links.push({ label: `Go to line ${source.line}`, short: `Line ${source.line}`, kind: 'line', target: source });
  if (step.query) links.push({ label: 'Open query', short: 'Query', kind: 'query', target: step.query });
  return links;
};

/** The trace as text, for copying: the same lines the panel shows. */
export const formatTraceText = (trace: Trace, title: string) => {
  const lines = [title];
  for (const row of traceRows(trace)) {
    const indent = '  '.repeat(row.depth + 1);
    if (row.groupLabel) lines.push(`${indent}${row.groupLabel}:`);
    const parts = [`${indent}${row.number} ${STATUS_LABELS[row.step.status]}  ${row.step.label}`];
    if (row.duration) parts.push(row.duration);
    if (row.step.summary) parts.push(row.step.summary);
    if (row.step.reason) parts.push(row.step.reason);
    if (row.step.condition) parts.push(row.step.condition);
    lines.push(parts.join(' · '));
    if (row.warning) lines.push(`${indent}  ⚠ ${row.warning.text}`);
  }
  if (trace.changes.length) {
    lines.push('Changed while it ran:');
    for (const change of trace.changes) lines.push(`  ${change.path}  ${change.before} → ${change.after}`);
  }
  return lines.join('\n');
};
