import { componentTypeDefinitionMap } from '@/AppBuilder/WidgetManager';
import { ActionTypes } from '@/AppBuilder/RightSideBar/Inspector/ActionTypes';
import { componentSource, querySource } from './logSource';
import { formatTraceValue } from './trace';
import type { TraceTrigger } from './trace';

/*
  The words a visual app's trace uses: what started it ('button1 clicked') and what each step is ('Run query
  saveOrder', 'Close modal modal1'). Names are read when the trace runs; the links hold ids.
*/

// The App Builder store is untyped JS.
type State = any;

const ACTION_NAMES: Record<string, string> = Object.fromEntries(
  ActionTypes.map((action: { id: string; name: string }) => [action.id, action.name])
);

const componentName = (state: State, id: string | undefined, moduleId: string) =>
  id ? state.getComponentDefinition?.(id, moduleId)?.component?.name : undefined;

const queryName = (state: State, id: string | undefined, moduleId: string) =>
  id ? state.dataQuery?.queries?.modules?.[moduleId]?.find((query: any) => query.id === id)?.name : undefined;

const pageName = (state: State, id: string | undefined, moduleId: string) =>
  id ? state.modules?.[moduleId]?.pages?.find((page: any) => page.id === id)?.name : undefined;

const humanize = (eventName: string) =>
  eventName
    .replace(/^on/, '')
    .replace(/([a-z])([A-Z])/g, '$1 $2')
    .toLowerCase();

// A component's own words for the event ('On click'), else the event's name made readable.
const eventDisplayName = (state: State, componentId: string, eventName: string, moduleId: string) => {
  const type = state.getComponentDefinition?.(componentId, moduleId)?.component?.component;
  const displayName = componentTypeDefinitionMap[type]?.events?.[eventName]?.displayName;
  return displayName ?? `On ${humanize(eventName)}`;
};

const VERBS: Record<string, string> = {
  onClick: 'clicked',
  onDoubleClick: 'double-clicked',
  onChange: 'changed',
  onSubmit: 'submitted',
  onSelect: 'selected',
  onRowClicked: 'row clicked',
  onPageChanged: 'page changed',
};

/** What started an event trace, from the event and the handlers it runs; undefined when it has no source to name. */
export const eventTraceTrigger = (
  state: State,
  eventName: string,
  handler: { target?: string; sourceId?: string } | undefined,
  moduleId = 'canvas'
): TraceTrigger | undefined => {
  const sourceId = handler?.sourceId;
  if (!sourceId) return undefined;
  if (handler?.target === 'data_query' || ['onDataQuerySuccess', 'onDataQueryFailure'].includes(eventName)) {
    const name = queryName(state, sourceId, moduleId) ?? 'Query';
    const outcome = eventName === 'onDataQueryFailure' ? 'failed' : 'succeeded';
    return { kind: 'query', title: `${name} ${outcome}`, source: querySource(sourceId) };
  }
  if (handler?.target === 'page') {
    const name = pageName(state, sourceId, moduleId) ?? 'Page';
    return { kind: 'pageLoad', title: `Page "${name}" opened` };
  }
  const name = componentName(state, sourceId, moduleId);
  if (!name) return undefined;
  const verb = VERBS[eventName];
  return {
    kind: 'event',
    title: verb ? `${name} ${verb}` : `${name} · ${eventDisplayName(state, sourceId, eventName, moduleId)}`,
    source: componentSource(sourceId),
  };
};

/** A run the user started from the query panel, named for the query and the button: 'getUsers · Run'. */
export const queryPanelTrigger = (query: { id: string; name: string }, button: 'Run' | 'Preview'): TraceTrigger => ({
  kind: 'query',
  title: `${query.name} · ${button}`,
  source: querySource(query.id),
});

/** A page-load trace, for the page that opened. */
export const pageLoadTrigger = (state: State, pageId: string | undefined, moduleId = 'canvas'): TraceTrigger => ({
  kind: 'pageLoad',
  title: `Page "${pageName(state, pageId, moduleId) ?? 'Home'}" opened`,
});

const keyText = (key: unknown) => (typeof key === 'string' ? key.replace(/^{{\s*|\s*}}$/g, '') : String(key ?? ''));

/** A step's name for an event action: 'Run query saveOrder', 'Close modal modal1', 'Set variable cartCount'. */
export const actionStepLabel = (state: State, event: any, moduleId = 'canvas'): string => {
  const actionId = event?.actionId;
  const name = ACTION_NAMES[actionId] ?? actionId ?? 'Action';
  switch (actionId) {
    case 'run-query':
    case 'reset-query':
    case 'abort-query': {
      const query = event.queryName ?? queryName(state, event.queryId, moduleId);
      return query ? `${name} ${query}` : name;
    }
    case 'show-modal':
    case 'close-modal': {
      const modal = componentName(state, event.modal?.id ?? event.modal, moduleId);
      return modal ? `${name} ${modal}` : name;
    }
    case 'control-component': {
      const component = componentName(state, event.componentId, moduleId);
      const handle = event.componentSpecificActionHandle;
      return component && handle ? `${component}.${handle}()` : name;
    }
    case 'switch-page': {
      const page = pageName(state, event.pageId, moduleId) ?? event.pageHandle;
      return page ? `Switch page to ${page}` : name;
    }
    case 'set-custom-variable':
    case 'unset-custom-variable':
    case 'set-page-variable':
    case 'unset-page-variable':
      return event.key ? `${name} ${keyText(event.key)}` : name;
    case 'set-table-page': {
      const table = componentName(state, event.table, moduleId);
      return table ? `${name} on ${table}` : name;
    }
    default:
      return name;
  }
};

/** What a step's "Run only if" came to: the condition and the value it gave, which decides whether the step runs. */
export const runOnlyIfText = (condition: unknown, value: unknown) => {
  const text = keyText(condition);
  const result = formatTraceValue(value);
  // A literal condition is its own value: '{{false}}' reads "false", not "false → false".
  const outcome = value === undefined ? 'undefined' : String(Boolean(value));
  return `"Run only if" was ${outcome}: ${text === result ? text : `${text} → ${result}`}`;
};
