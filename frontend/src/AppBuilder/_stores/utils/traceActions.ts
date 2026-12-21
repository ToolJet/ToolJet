import {
  addTraceRuntime,
  diffExposedValues,
  diffNamesFrom,
  getTraceRuntime,
  isOpenStatus,
  MAX_TRACE_CHANGES,
  MAX_TRACE_STEPS,
  newStepId,
  newTraceId,
  traceSummary,
} from './trace';
import type { Trace, TraceChange, TraceContext, TraceStep, TraceStepContext, TraceTrigger } from './trace';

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

  // Nothing is running: the trace ends, and what it changed is worked out from the values before it started.
  const finish = (traceId: string) => {
    const runtime = getTraceRuntime(traceId);
    if (!runtime) return;
    if (!runtime.logged) {
      if (!runtime.showEmpty) return;
      logTrace(traceId);
    }
    const state = get();
    const module = state.modules?.[runtime.moduleId];
    const after = state.resolvedStore?.modules?.[runtime.moduleId]?.exposedValues;
    const { changes, more } = diffExposedValues(runtime.before, after, diffNamesFrom(module));
    const all = [...runtime.extraChanges, ...changes];
    update(
      traceId,
      (trace) => {
        trace.status = 'done';
        trace.endedAt = trace.steps.reduce(
          (end, step) => Math.max(end, step.endedAt ?? step.startedAt),
          trace.startedAt
        );
        trace.changes = all.slice(0, MAX_TRACE_CHANGES);
        const left = more + Math.max(0, all.length - MAX_TRACE_CHANGES);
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
    else if (runtime.open > 0 && !wasOpen && runtime.logged)
      update(
        traceId,
        (trace) => {
          trace.status = 'running';
        },
        'reopenTrace'
      );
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
      const state = get();
      const traceId = newTraceId();
      addTraceRuntime(traceId, {
        moduleId,
        trigger,
        startedAt: Date.now(),
        before: state.resolvedStore?.modules?.[moduleId]?.exposedValues,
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
