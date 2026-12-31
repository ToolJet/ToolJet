import { normalizeEventAction } from '@/AppBuilder/RightSideBar/Inspector/ActionTypes';
import { eventSource, querySource } from './logSource';
import type { PlannedStep, TraceStep } from './trace';
import { actionStepLabel } from './traceLabels';

/*
  What a trace is still to run, read from the saved event handlers before any of it starts: a handler list's actions in
  the order they run and, under each query it runs, that query's On success actions, and so on. Only what is saved is
  known: the queries a RunJS query's code runs are listed once they start.
*/

// The App Builder store is untyped JS.
type State = any;
type Handler = any;

/** A chain longer than this is cut: the rest is listed as it starts. */
export const MAX_PLANNED_STEPS = 100;

const queryChain = (state: State, moduleId: string) => {
  const events: Handler[] = state.eventsSlice?.module?.[moduleId]?.events ?? [];
  let left = MAX_PLANNED_STEPS;

  // `path`: the queries this chain came through. One that comes back to a query is listed, and stops there.
  const planHandlers = (handlers: Handler[], via: string | undefined, path: string[]): PlannedStep[] =>
    handlers
      .filter((handler) => !handler?.event?.disabled && eventSource(handler))
      .sort((a, b) => a.index - b.index)
      .flatMap((handler) => {
        if (left <= 0) return [];
        left--;
        const event = normalizeEventAction(handler.event) ?? {};
        const queryId = event.actionId === 'run-query' ? event.queryId : undefined;
        const planned: PlannedStep = { label: actionStepLabel(state, event, moduleId), source: eventSource(handler) };
        if (via) planned.via = via;
        if (queryId) {
          planned.query = querySource(queryId);
          const next = path.includes(queryId) ? [] : planQuery(queryId, path);
          if (next.length) planned.planned = next;
        }
        return [planned];
      });

  const planQuery = (queryId: string, path: string[]): PlannedStep[] =>
    planHandlers(
      events.filter(
        ({ target, sourceId, event }) =>
          target === 'data_query' && sourceId === queryId && event?.eventId === 'onDataQuerySuccess'
      ),
      'On success',
      [...path, queryId]
    );

  return { planHandlers, planQuery };
};

/** The On success chain of a query. */
export const planQuerySuccess = (state: State, queryId: string, moduleId = 'canvas') =>
  queryChain(state, moduleId).planQuery(queryId, []);

/** A handler list about to run, with the chain of each query in it. `via` is why it runs: 'On success', 'On failure'. */
export const planHandlerList = (state: State, handlers: Handler[], moduleId = 'canvas', via?: string) =>
  queryChain(state, moduleId).planHandlers(handlers, via, []);

/** A page's On page load actions, from its events. They run after its on-load queries. */
export const planPageLoadActions = (state: State, pageEvents: Handler[], moduleId = 'canvas') =>
  planHandlerList(
    state,
    pageEvents.filter(({ event }) => event?.eventId === 'onPageLoad'),
    moduleId
  );

/** The queries a page load runs, in order. */
export const planOnLoadQueries = (
  state: State,
  queries: { id: string; name: string }[],
  moduleId = 'canvas'
): PlannedStep[] => {
  const { planQuery } = queryChain(state, moduleId);
  return queries.map(({ id, name }) => {
    const next = planQuery(id, []);
    return { label: `Run query ${name}`, query: querySource(id), ...(next.length ? { planned: next } : {}) };
  });
};

const eventIdOf = (step: Pick<TraceStep, 'source'>) =>
  step.source?.kind === 'event' ? step.source.eventId : undefined;
const queryIdOf = (step: Pick<TraceStep, 'query'>) => (step.query?.kind === 'query' ? step.query.queryId : undefined);

/** Whether a step (or a planned one) is this planned step: the same handler, else the same on-load query. */
export const isPlannedStep = (planned: PlannedStep, step: Pick<TraceStep, 'source' | 'query'>) => {
  const eventId = eventIdOf(planned);
  if (eventId) return eventId === eventIdOf(step);
  return !step.source && !!queryIdOf(planned) && queryIdOf(planned) === queryIdOf(step);
};
