// Opens the place a Debugger log came from. A log's source (see _stores/utils/logSource) is turned
// into the same kind of match Code Search navigates to, so both land on a field the same way: page
// switch, modal and tab reveal, Inspector or query tab, then the field's editor selects the match.
import toast from 'react-hot-toast';
import useStore from '@/AppBuilder/_stores/store';
import type { LogSource } from '@/AppBuilder/_stores/utils/logSource';
import {
  buildSearchRecords,
  queryTabFor,
  type SearchRecord,
} from '@/AppBuilder/LeftSidebar/CodeSearch/buildSearchRecords';
import type { SearchMatch } from '@/AppBuilder/LeftSidebar/CodeSearch/searchRecords';
import { navigateToResult } from '@/AppBuilder/LeftSidebar/CodeSearch/navigateToResult';

// Logs written before sources existed name their query, not its id.
export type LogTarget = LogSource | { kind: 'query'; queryName: string };

type CodeLocation = { path: string; line?: number; column?: number };

// How to open a place in a Code mode app's files: the Code panel is Code mode's own, so it registers this while its
// editor is open. With none registered a code log has no link.
let openCode: ((location: CodeLocation) => void) | null = null;

/** Registers the way to open code locations; returns the function that removes it. */
export const registerCodeOpener = (opener: (location: CodeLocation) => void) => {
  openCode = opener;
  return () => {
    if (openCode === opener) openCode = null;
  };
};

// The App Builder store is untyped JS.
type StoreState = any;
type Saved = any;

const EMPTY: never[] = [];

const pagesOf = (state: StoreState, moduleId: string): Saved[] => state.modules?.[moduleId]?.pages || EMPTY;
const queriesOf = (state: StoreState, moduleId: string): Saved[] =>
  state.dataQuery?.queries?.modules?.[moduleId] || EMPTY;
const eventsOf = (state: StoreState, moduleId: string): Saved[] =>
  state.eventsSlice?.module?.[moduleId]?.events || EMPTY;

const pageHolding = (state: StoreState, componentId: string, moduleId: string) =>
  pagesOf(state, moduleId).find((page) => page.components?.[componentId]);

const findQuery = (state: StoreState, target: LogTarget, moduleId: string) => {
  if (target.kind !== 'query') return undefined;
  const queries = queriesOf(state, moduleId);
  return 'queryName' in target
    ? queries.find((query) => query.name === target.queryName)
    : queries.find((query) => query.id === target.queryId);
};

const asText = (value: unknown) => {
  if (value === undefined || value === null) return '';
  return typeof value === 'string' ? value : JSON.stringify(value);
};

// The span of a 1-based line in `text`, without its line break. Past the end: the last line.
export const lineSpan = (text: string, line: number) => {
  const lines = text.split('\n');
  const index = Math.min(Math.max(line, 1), lines.length) - 1;
  const start = lines.slice(0, index).reduce((offset, current) => offset + current.length + 1, 0);
  return { start, end: start + lines[index].length };
};

const match = (record: Partial<SearchRecord>, start = 0, end = record.text?.length ?? 0): SearchMatch => ({
  record: { fieldPath: [], fieldLabel: '', shortLabel: '', text: '', ...record } as SearchRecord,
  start,
  end,
  occurrence: 0,
});

/**
 * The match navigation opens for a log's target, or null when the target is gone (deleted since
 * the log, or a query renamed since a log that only had its name). Matches with no field path
 * only open their owner.
 */
export const resolveLogTarget = (state: StoreState, target: LogTarget, moduleId = 'canvas'): SearchMatch | null => {
  // A place in code files is opened by Code mode (registerCodeOpener), not by a search match.
  if (target.kind === 'code') return null;

  if (target.kind === 'component') {
    const page = pageHolding(state, target.componentId, moduleId);
    if (!page) return null;
    const component = page.components[target.componentId].component;
    const fieldPath = target.fieldPath ?? [];
    const [section, property] = fieldPath;
    const text = fieldPath.length ? asText(component?.definition?.[section]?.[property]?.value) : '';
    return match({
      entityType: 'component',
      entityId: target.componentId,
      entityName: component?.name,
      componentType: component?.component,
      pageId: page.id,
      fieldPath,
      text,
    });
  }

  if (target.kind === 'query') {
    const query = findQuery(state, target, moduleId);
    if (!query) return null;
    const fieldPath = ('fieldPath' in target && target.fieldPath) || [];
    if (!fieldPath.length)
      return match({ entityType: 'query', entityId: query.id, entityName: query.name, pageId: null });
    const text = asText(query.options?.[fieldPath[1]]);
    const line = 'line' in target ? target.line : undefined;
    const { start, end } = line ? lineSpan(text, line) : { start: 0, end: 0 };
    return match(
      {
        entityType: 'query',
        entityId: query.id,
        entityName: query.name,
        pageId: null,
        fieldPath,
        text,
        reveal: [{ kind: 'queryTab', ownerId: query.id, itemId: queryTabFor({ entityType: 'query', fieldPath }) }],
      },
      start,
      end
    );
  }

  // An event handler: the record Code Search builds for the handler's card, from just its owner.
  const event = eventsOf(state, moduleId).find((candidate) => candidate.id === target.eventId);
  if (!event) return null;
  const ownerPage = pageHolding(state, event.sourceId, moduleId);
  const pages = ownerPage
    ? [{ ...ownerPage, components: { [event.sourceId]: ownerPage.components[event.sourceId] } }]
    : pagesOf(state, moduleId).filter((page) => page.id === event.sourceId);
  const queries = queriesOf(state, moduleId).filter((query) => query.id === event.sourceId);
  const handler = buildSearchRecords({ pages, queries, events: [event] }).find(
    (record) => record.entityType === 'event' && record.eventId === event.id && record.fieldPath[0] === 'handler'
  );
  return handler ? match(handler, 0, 0) : null;
};

/** Whether a log's link has somewhere to go: the place still exists, or for code, Code mode can open it. */
export const canNavigateTo = (state: StoreState, target: LogTarget, moduleId = 'canvas'): boolean =>
  target.kind === 'code' ? openCode !== null : resolveLogTarget(state, target, moduleId) !== null;

export const navigateToLog = async (target: LogTarget, moduleId = 'canvas'): Promise<unknown> => {
  if (target.kind === 'code') {
    if (!openCode) return toast.error("This app's code can't be opened here");
    const { path, line, column } = target;
    return openCode({ path, line, column });
  }
  const found = resolveLogTarget(useStore.getState(), target, moduleId);
  if (!found) return toast.error('That no longer exists in this app');
  return navigateToResult(found, moduleId);
};
