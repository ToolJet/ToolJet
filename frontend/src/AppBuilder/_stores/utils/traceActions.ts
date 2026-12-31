import {
  addTraceRuntime,
  diffExposedValues,
  diffNamesFrom,
  getTraceRuntime,
  isOpenStatus,
  MAX_TRACE_CHANGES,
  MAX_TRACE_STEPS,
  mergeTraceChanges,
  newStepId,
  newTraceId,
  traceSummary,
} from './trace';
import type { PlannedStep, Trace, TraceChange, TraceContext, TraceStep, TraceStepContext, TraceTrigger } from './trace';
import { isPlannedStep } from './tracePlan';

/*
  The debugger slice's trace actions (debugger.startTrace and the rest). A trace is started where work starts (an event
  with handlers, a page opening, an interaction in a Code mode app) and passed along as a TraceContext; each piece of
  work adds a step and settles it. See trace.ts for the model.
*/

// The App Builder store is untyped JS.
type Set = (recipe: (state: any) => void, replace?: boolean, name?: string) => void;
type Get = () => any;

export type NewTraceStep = Partial<Omit<TraceStep, 'id'>> & { label: string };

const findTrace = (state: any, traceId: string): Trace | undefined =>
  state.debugger.logs.find((log: any) => log.traceId === traceId)?.trace;

const withoutUndefined = <T extends object>(value: T): T =>
  Object.fromEntries(Object.entries(value).filter(([, item]) => item !== undefined)) as T;

// The queries a trace ran: their steps name them.
const queriesRun = (trace: Trace | undefined) =>
  (trace?.steps ?? []).flatMap((step) => (step.query?.kind === 'query' ? [step.query.queryId] : []));

export const createTraceActions = (set: Set, get: Get) => {
  /** Writes the trace's Debugger entry: at its first step, or at its end for one shown even when empty. */
  const logTrace = (traceId: string) => {
    const runtime = getTraceRuntime(traceId);
    if (!runtime || runtime.logged) return;
    runtime.logged = true;
    const trace: Trace = {
      trigger: runtime.trigger,
      startedAt: runtime.startedAt,
      status: 'running',
      steps: [],
      changes: [],
      ...(runtime.planned?.length ? { planned: runtime.planned } : {}),
    };
    get().debugger.log({
      type: 'trace',
      kind: 'trace',
      traceId,
      logLevel: 'info',
      key: runtime.trigger.title,
      message: traceSummary(trace),
      source: runtime.trigger.source,
      timestamp: new Date(runtime.startedAt).toISOString(),
      trace,
    });
  };

  const update = (traceId: string, recipe: (trace: Trace, log: any) => void, name: string) =>
    set(
      (state) => {
        const log = state.debugger.logs.find((entry: any) => entry.traceId === traceId);
        if (!log?.trace) return;
        recipe(log.trace, log);
        log.message = traceSummary(log.trace);
      },
      false,
      name
    );

  const exposedValues = (moduleId: string) => get().resolvedStore?.modules?.[moduleId]?.exposedValues;

  /*
    Nothing is running: the trace ends. What changed since it started running is added to what changed in its earlier
    stretches, and the snapshot it was compared with is let go.
  */
  const finish = (traceId: string) => {
    const runtime = getTraceRuntime(traceId);
    if (!runtime) return;
    if (!runtime.logged) {
      if (!runtime.showEmpty) {
        // Nothing to show (a page load that ran nothing). A step that comes later takes a new snapshot as it starts.
        runtime.before = undefined;
        return;
      }
      logTrace(traceId);
    }
    if (runtime.before) {
      const state = get();
      const names = diffNamesFrom(state.modules?.[runtime.moduleId]);
      // A query's new result is the trace's only when it ran that query, not one a poll or another click ran meanwhile.
      const ran = queriesRun(findTrace(state, traceId));
      names.queries = Object.fromEntries(Object.entries(names.queries ?? {}).filter(([id]) => ran.includes(id)));
      const { changes, more } = diffExposedValues(runtime.before, exposedValues(runtime.moduleId), names);
      runtime.changes = mergeTraceChanges(runtime.changes, changes);
      runtime.moreChanges += more;
      runtime.before = undefined;
    }
    const all = [...runtime.extraChanges, ...runtime.changes];
    update(
      traceId,
      (trace) => {
        trace.status = 'done';
        trace.endedAt = trace.steps.reduce(
          (end, step) => Math.max(end, step.endedAt ?? step.startedAt),
          trace.startedAt
        );
        trace.changes = all.slice(0, MAX_TRACE_CHANGES);
        const left = runtime.moreChanges + Math.max(0, all.length - MAX_TRACE_CHANGES);
        if (left) trace.moreChanges = left;
        else delete trace.moreChanges;
      },
      'finishTrace'
    );
  };

  const changeOpen = (traceId: string, delta: number) => {
    const runtime = getTraceRuntime(traceId);
    if (!runtime) return;
    const wasOpen = runtime.open > 0;
    runtime.open = Math.max(0, runtime.open + delta);
    if (runtime.open === 0 && (wasOpen || delta === 0)) finish(traceId);
    else if (runtime.open > 0 && !wasOpen) {
      // Running again after an end: what changes from now on is compared with the values as they are now.
      if (runtime.before === undefined) runtime.before = exposedValues(runtime.moduleId);
      if (runtime.logged)
        update(
          traceId,
          (trace) => {
            trace.status = 'running';
          },
          'reopenTrace'
        );
    }
  };

  /** `planned` with the steps it lacks; the same array when it lacks none. On-load queries run before page actions. */
  const mergePlanned = (planned: PlannedStep[] = [], added: PlannedStep[]) => {
    const missing = added.filter((step) => !planned.some((known) => isPlannedStep(known, step)));
    if (!missing.length) return planned;
    const all = [...planned, ...missing];
    return [...all.filter((step) => !step.source), ...all.filter((step) => step.source)];
  };

  /** Whether traces are made: in the editor only, a viewer has no Debugger. */
  const tracesOn = (moduleId = 'canvas') => {
    const modes = get().modeStore?.modules;
    return (modes?.[moduleId]?.currentMode ?? modes?.canvas?.currentMode) === 'edit';
  };

  return {
    tracesOn,

    /**
     * Starts a trace in the editor; null in a viewer, where there is no Debugger. Nothing is logged until the first
     * step, unless `showEmpty`: then the trace is logged when it ends, empty or not.
     */
    startTrace: (
      trigger: TraceTrigger,
      moduleId = 'canvas',
      { showEmpty = false }: { showEmpty?: boolean } = {}
    ): TraceContext | null => {
      if (!tracesOn(moduleId)) return null;
      const traceId = newTraceId();
      addTraceRuntime(traceId, {
        moduleId,
        trigger,
        startedAt: Date.now(),
        before: exposedValues(moduleId),
        showEmpty,
        extraChanges: [],
      });
      return { traceId };
    },

    /** Adds a step under `context` (running unless said otherwise); null when there is no trace to add it to. */
    beginTraceStep: (context: TraceContext | null | undefined, step: NewTraceStep): TraceStepContext | null => {
      if (!context?.traceId) return null;
      const runtime = getTraceRuntime(context.traceId);
      if (!runtime) return null;
      const { traceId } = context;
      if (runtime.stepCount >= MAX_TRACE_STEPS) {
        update(
          traceId,
          (trace) => {
            trace.truncated = true;
          },
          'truncateTrace'
        );
        return null;
      }
      runtime.stepCount++;
      const full = withoutUndefined<TraceStep>({
        status: 'running',
        startedAt: Date.now(),
        ...step,
        id: newStepId(),
        parentId: context.parentStepId ?? step.parentId,
        via: context.via ?? step.via,
      });
      if (!isOpenStatus(full.status) && full.endedAt === undefined) full.endedAt = full.startedAt;
      logTrace(traceId);
      update(
        traceId,
        (trace) => {
          trace.steps.push(full);
        },
        'beginTraceStep'
      );
      if (isOpenStatus(full.status)) changeOpen(traceId, 1);
      else if (runtime.open === 0) changeOpen(traceId, 0);
      return { traceId, stepId: full.id };
    },

    /**
     * Lists steps known to come under `context`, shown as not started until each begins. They are no steps: they don't
     * count, don't keep the trace open, and don't write its entry.
     */
    planTraceSteps: (context: TraceContext | null | undefined, added: PlannedStep[]) => {
      const runtime = context?.traceId ? getTraceRuntime(context.traceId) : undefined;
      if (!context || !runtime || !added.length) return;
      const { traceId, parentStepId } = context;
      if (!parentStepId && !runtime.logged) {
        runtime.planned = mergePlanned(runtime.planned, added);
        return;
      }
      const trace = findTrace(get(), traceId);
      const parent = parentStepId ? trace?.steps.find((step) => step.id === parentStepId) : trace;
      if (!parent) return;
      const planned = mergePlanned(parent.planned, added);
      if (planned === parent.planned) return;
      update(
        traceId,
        (draft) => {
          const target = parentStepId ? draft.steps.find((step) => step.id === parentStepId) : draft;
          if (target) target.planned = planned;
        },
        'planTraceSteps'
      );
    },

    /** Changes a step: a new status that ends it records when it ended, and the trace ends once nothing runs. */
    updateTraceStep: (step: TraceStepContext | null | undefined, patch: Partial<Omit<TraceStep, 'id'>>) => {
      if (!step?.stepId) return;
      const current = get().debugger.getTraceStep(step);
      if (!current) return;
      const now = Date.now();
      const wasOpen = isOpenStatus(current.status);
      const willBeOpen = isOpenStatus(patch.status ?? current.status);
      update(
        step.traceId,
        (trace) => {
          const target = trace.steps.find((candidate) => candidate.id === step.stepId);
          if (!target) return;
          Object.assign(target, withoutUndefined(patch));
          // A step that didn't run didn't run after a failure either.
          if (patch.status === 'skipped' || patch.status === 'cancelled') delete target.warning;
          if (patch.status && !willBeOpen && patch.endedAt === undefined) target.endedAt = now;
          if (willBeOpen) delete target.endedAt;
        },
        'updateTraceStep'
      );
      if (wasOpen !== willBeOpen) changeOpen(step.traceId, willBeOpen ? 1 : -1);
    },

    /** Ends a step that is still running or delayed; one already settled (by the code that ran it) is left as it is. */
    settleTraceStep: (step: TraceStepContext | null | undefined, patch: Partial<Omit<TraceStep, 'id'>>) => {
      const current = step ? get().debugger.getTraceStep(step) : undefined;
      if (!current || !isOpenStatus(current.status)) return;
      get().debugger.updateTraceStep(step, patch);
    },

    getTraceStep: (step: TraceStepContext | null | undefined): TraceStep | undefined => {
      if (!step?.stepId) return undefined;
      return findTrace(get(), step.traceId)?.steps.find((candidate) => candidate.id === step.stepId);
    },

    /** Keeps a trace open while code that adds steps runs; returns the function that lets it go. */
    holdTrace: (context: TraceContext | null | undefined) => {
      if (!context?.traceId || !getTraceRuntime(context.traceId)) return () => {};
      const { traceId } = context;
      changeOpen(traceId, 1);
      let released = false;
      return () => {
        if (released) return;
        released = true;
        changeOpen(traceId, -1);
      };
    },

    /** A change the store's values don't show, such as a Code mode app's saved storage. */
    recordTraceChange: (context: TraceContext | null | undefined, change: TraceChange) => {
      const runtime = context?.traceId ? getTraceRuntime(context.traceId) : undefined;
      if (!runtime) return;
      const index = runtime.extraChanges.findIndex((item) => item.path === change.path);
      if (index === -1) runtime.extraChanges.push(change);
      else runtime.extraChanges[index] = { ...change, before: runtime.extraChanges[index].before };
    },
  };
};
