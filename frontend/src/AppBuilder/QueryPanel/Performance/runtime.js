import { getActionName, normalizeEventAction } from '@/AppBuilder/RightSideBar/Inspector/ActionTypes';
import { eventSource } from '@/AppBuilder/_stores/utils/logSource';
import { isRecording, startActivity } from './recorder';

const IDENTIFIER = /^[A-Za-z_$][\w$]*$/;

// Use definition names only. The path can also contain nested object keys, list
// indices or response fields, none of which belong in a performance recording.
export function dependencyTrigger(state, moduleId, path) {
  if (!isRecording()) return;
  const [type, id, key] = typeof path === 'string' ? path.split('.', 3) : [];
  const module = state.modules[moduleId];
  let source;
  if (type === 'components') source = module?.pages?.[module.currentPageIndex]?.components?.[id]?.component?.name;
  if (type === 'queries') source = module?.queryIdNameMapping?.[id];
  if (type === 'variables' && id) source = `variables.${id}`;
  if (type === 'page' && id === 'variables' && key) source = `page.variables.${key}`;
  return source ? `Dependency change · ${source}` : 'Dependency change';
}

function eventTrigger(state, moduleId, { sourceId }, eventId) {
  if (eventId === 'onPageLoad') return 'On page load';
  const module = state.modules[moduleId];
  if (eventId === 'onDataQuerySuccess' || eventId === 'onDataQueryFailure') {
    const query = module?.queryIdNameMapping?.[sourceId];
    const label = eventId === 'onDataQuerySuccess' ? 'On success' : 'On failure';
    return query ? `${query} · ${label}` : label;
  }
  const component = module?.pages?.[module.currentPageIndex]?.components?.[sourceId]?.component?.name;
  const label =
    typeof eventId === 'string' && /^on[A-Z][A-Za-z]+$/.test(eventId)
      ? 'On' + eventId.slice(2).replace(/[A-Z]/g, (char) => ' ' + char.toLowerCase())
      : 'Component event';
  return component ? `${component} · ${label}` : label;
}

// A configured name is kept only when it is a literal identifier. Anything resolved at run time
// ({{ }}) could contain data, so it is dropped.
function staticDetail(event) {
  const { actionId } = event;
  if (['set-custom-variable', 'unset-custom-variable', 'set-page-variable', 'unset-page-variable'].includes(actionId)) {
    return typeof event.key === 'string' && IDENTIFIER.test(event.key.trim()) ? event.key.trim() : undefined;
  }
}

// Called after the debounce and runOnlyIf checks. Observe the actual return
// value without turning synchronous component actions into async functions.
export function recordEventAction(get, moduleId, eventObj, dispatch, run) {
  if (!isRecording()) return run();
  const event = normalizeEventAction(eventObj.event ?? eventObj);
  const { actionId, eventId } = event;
  if (!eventId || typeof actionId !== 'string' || !actionId) {
    const caller = eventObj.sourceQueryId && get().modules[moduleId]?.queryIdNameMapping?.[eventObj.sourceQueryId];
    return run({ trigger: caller ? `RunJS · ${caller}` : 'App action', dispatch });
  }

  const trigger = eventTrigger(get(), moduleId, eventObj, eventId);
  // Only canvas sources can be opened in the outer editor. A module action
  // may invoke a canvas query and must not be resolved in the wrong module.
  const source = moduleId === 'canvas' ? eventSource(eventObj) : undefined;
  // runQuery owns the row and its outcome, including failures that resolve.
  if (actionId === 'run-query') return run({ trigger, dispatch, source });

  const finish = startActivity({
    kind: 'event',
    name: getActionName(actionId),
    trigger,
    entityId: eventObj.id,
    moduleId,
    detail: staticDetail(event),
    dispatch,
    source,
    actionId,
  });
  try {
    const result = run();
    if (typeof result?.then === 'function') {
      result.then(
        (value) => finish(value?.status === 'aborted' || value?.status === 'cancelled' ? 'cancelled' : 'success'),
        () => finish('error')
      );
    } else {
      finish();
    }
    return result;
  } catch (error) {
    finish('error');
    throw error;
  }
}
