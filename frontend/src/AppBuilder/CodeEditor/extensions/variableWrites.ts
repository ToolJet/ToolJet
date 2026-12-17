import { getQueryCodeAnalyses } from '../../_utils/scriptAnalysis';

type Event = { event?: { actionId?: string; key?: unknown; disabled?: boolean } };
type Variables = { variables?: Record<string, unknown>; page?: { variables?: Record<string, unknown> } };

const staticWrites = new WeakMap<object, WeakMap<Event[], ReturnType<typeof collectVariableWrites>>>();
const noEvents: Event[] = [];

function collectVariableWrites(queries: object[], events: Event[]) {
  const variables = new Set<string>();
  const pageVariables = new Set<string>();
  let computed = false;
  for (const query of queries) {
    const { script, transformation } = getQueryCodeAnalyses(query);
    for (const analysis of [script, transformation]) {
      if (!analysis) continue;
      for (const name of analysis.variableSetters.app) variables.add(name);
      for (const name of analysis.variableSetters.page) pageVariables.add(name);
      computed ||= analysis.variableSetters.computed;
    }
  }
  for (const { event } of events) {
    if (!event || event.disabled) continue;
    const { actionId, key } = event;
    if (actionId !== 'set-custom-variable' && actionId !== 'set-page-variable') continue;
    if (typeof key !== 'string' || key.includes('{{')) {
      computed = true;
    } else if (key) {
      (actionId === 'set-custom-variable' ? variables : pageVariables).add(key);
    }
  }
  return { variables, pageVariables, computed };
}

export function readVariableWrites(queries: object[], events: Event[] = noEvents, runtime?: Variables) {
  const byEvents = staticWrites.get(queries) ?? new WeakMap<Event[], ReturnType<typeof collectVariableWrites>>();
  staticWrites.set(queries, byEvents);
  const indexed = byEvents.get(events) ?? collectVariableWrites(queries, events);
  byEvents.set(events, indexed);
  return {
    variables: new Set([...indexed.variables, ...Object.keys(runtime?.variables ?? {})]),
    pageVariables: new Set([...indexed.pageVariables, ...Object.keys(runtime?.page?.variables ?? {})]),
    computed: indexed.computed,
  };
}
