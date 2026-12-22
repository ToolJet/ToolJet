/**
 * Where a Debugger log's "go to" lands: the place its source names, opened the way Code Search
 * opens a result (same page switch, modal/tab reveal, Inspector tab and field focus).
 *
 * Real composed store. Only `react-hot-toast` is stubbed: it is the external boundary navigation
 * reports failures through. Fake timers drive switchPage's macrotask hops and the reveal/focus waits.
 */
import useStore from '@/AppBuilder/_stores/store';
import { componentDefinition, binding } from '@/test/app-builder';
import toast from 'react-hot-toast';
import {
  canNavigateTo,
  navigateToLog,
  registerCodeOpener,
  resolveLogTarget,
  type LogTarget,
} from '../../navigateToLog';
import type { RevealStep } from '@/AppBuilder/LeftSidebar/CodeSearch/buildSearchRecords';
import type { FocusRequest, RevealRequest } from '@/AppBuilder/_stores/slices/codeSearchSlice';

jest.mock('react-hot-toast', () => {
  const toast = Object.assign(jest.fn(), {} as Record<string, jest.Mock>);
  toast.success = jest.fn();
  toast.error = jest.fn();
  toast.loading = jest.fn();
  toast.dismiss = jest.fn();
  toast.custom = jest.fn();
  return { __esModule: true, default: toast, toast };
});

const state = () => useStore.getState() as any;

const TRANSFORMATION = 'const rows = data;\nreturn rows.nope.deep;\n';

function seedApp() {
  const s = state();
  s.initializeDependencySlice('canvas');
  s.setPages(
    [
      {
        id: 'page-a',
        handle: 'a',
        name: 'A',
        components: { c1: componentDefinition('c1', 'button1', 'Button') },
      },
      {
        id: 'page-b',
        handle: 'b',
        name: 'B',
        components: { c2: componentDefinition('c2', 'text2', 'Text', { text: binding('{{hello}}') }) },
      },
    ],
    'canvas'
  );
  s.setCurrentPageId('page-a', 'canvas');
  s.setComponentNameIdMapping('canvas');
  s.initDependencyGraph('canvas');
  s.setApp({ appId: 'app-1', appName: 'Test app', homePageId: 'page-a', slug: 'test-app' }, 'canvas');
  s.dataQuery.setQueries(
    [
      { id: 'q1', name: 'query1', kind: 'restapi', options: {} },
      { id: 'q2', name: 'jsQuery', kind: 'runjs', options: { code: 'return 1;', transformation: TRANSFORMATION } },
    ],
    'canvas'
  );
  s.eventsSlice.setEvents(
    [
      { id: 'ev-c2', index: 0, sourceId: 'c2', name: 'ev-c2', target: 'component', event: { eventId: 'onClick' } },
      {
        id: 'ev-q2',
        index: 0,
        sourceId: 'q2',
        name: 'ev-q2',
        target: 'data_query',
        event: { eventId: 'onDataQuerySuccess' },
      },
    ],
    'canvas'
  );
}

// Lets navigateToLog run to completion, including any page switch it starts and any reveal or focus
// request nobody takes.
async function go(target: LogTarget, hops = 5) {
  let settled = false;
  const done = navigateToLog(target).finally(() => {
    settled = true;
  });
  for (let i = 0; i < hops || (!settled && i < 500); i++) await jest.advanceTimersByTimeAsync(16);
  await done;
}

// Stands in for the editors that open reveal steps: records every request, opens the listed kinds.
function revealSpy(opens: RevealStep['kind'][] = []) {
  const requested: RevealRequest[] = [];
  const unsubscribe = useStore.subscribe((s: any) => {
    const request: RevealRequest | null = s.codeSearch.revealRequest;
    if (!request || requested[requested.length - 1]?.nonce === request.nonce) return;
    requested.push(request);
    if (opens.includes(request.kind)) s.consumeCodeSearchReveal(request.nonce);
  });
  return { steps: () => requested.map(({ kind, ownerId, itemId }) => ({ kind, ownerId, itemId })), unsubscribe };
}

// Stands in for the code editor holding the field: records every focus request and takes it.
function focusSpy() {
  const requested: FocusRequest[] = [];
  const unsubscribe = useStore.subscribe((s: any) => {
    const request: FocusRequest | null = s.codeSearch.focusRequest;
    if (!request || requested[requested.length - 1]?.nonce === request.nonce) return;
    requested.push(request);
    s.consumeCodeSearchFocus(request.nonce);
  });
  return { requests: () => requested.map(({ nonce: _nonce, ...target }) => target), unsubscribe };
}

beforeEach(() => {
  jest.useFakeTimers();
  seedApp();
});

afterEach(() => {
  while (state().isExposedValueBatching()) state().flushExposedValueBatch();
  jest.clearAllTimers();
  jest.useRealTimers();
});

describe('component logs', () => {
  test('a field on another page: switches page, selects the component, opens its tab and selects the field', async () => {
    const tabs = revealSpy(['inspectorTab']);
    const focus = focusSpy();

    await go({ kind: 'component', componentId: 'c2', fieldPath: ['properties', 'text'] }, 80);
    tabs.unsubscribe();
    focus.unsubscribe();

    expect(state().getCurrentPageId('canvas')).toBe('page-b');
    expect(state().selectedComponents).toEqual(['c2']);
    expect(tabs.steps()).toEqual([{ kind: 'inspectorTab', ownerId: 'c2', itemId: 'properties' }]);
    expect(focus.requests()).toEqual([
      expect.objectContaining({ keys: ['text'], text: '{{hello}}', start: 0, end: '{{hello}}'.length }),
    ]);
  });

  test('a style field opens the Styles tab', async () => {
    const tabs = revealSpy(['inspectorTab']);
    await go({ kind: 'component', componentId: 'c2', fieldPath: ['styles', 'textColor'] }, 80);
    tabs.unsubscribe();

    expect(tabs.steps()).toEqual([{ kind: 'inspectorTab', ownerId: 'c2', itemId: 'styles' }]);
  });

  test('a component with no field is only selected', async () => {
    const tabs = revealSpy(['inspectorTab']);
    const focus = focusSpy();
    await go({ kind: 'component', componentId: 'c2' }, 80);
    tabs.unsubscribe();
    focus.unsubscribe();

    expect(state().selectedComponents).toEqual(['c2']);
    expect(tabs.steps()).toEqual([]);
    expect(focus.requests()).toEqual([]);
  });
});

describe('query logs', () => {
  test('a line in the transformation opens that tab and selects the line', async () => {
    const tabs = revealSpy(['queryTab']);
    const focus = focusSpy();

    await go({ kind: 'query', queryId: 'q2', fieldPath: ['options', 'transformation'], line: 2 }, 80);
    tabs.unsubscribe();
    focus.unsubscribe();

    const lineStart = TRANSFORMATION.indexOf('return');
    expect(state().queryPanel.selectedQuery?.id).toBe('q2');
    expect(tabs.steps()).toEqual([{ kind: 'queryTab', ownerId: 'q2', itemId: 'transformation' }]);
    expect(focus.requests()).toEqual([
      expect.objectContaining({
        keys: ['transformation'],
        text: TRANSFORMATION,
        start: lineStart,
        end: lineStart + 'return rows.nope.deep;'.length,
      }),
    ]);
  });

  test('a line in RunJS code opens the Setup tab', async () => {
    const tabs = revealSpy(['queryTab']);
    await go({ kind: 'query', queryId: 'q2', fieldPath: ['options', 'code'], line: 1 }, 80);
    tabs.unsubscribe();

    expect(tabs.steps()).toEqual([{ kind: 'queryTab', ownerId: 'q2', itemId: 'setup' }]);
  });

  test('a query with no field is only opened', async () => {
    const focus = focusSpy();
    await go({ kind: 'query', queryId: 'q1' }, 80);
    focus.unsubscribe();

    expect(state().queryPanel.selectedQuery?.id).toBe('q1');
    expect(focus.requests()).toEqual([]);
  });

  test('a log from before sources existed opens its query by name', async () => {
    await go({ kind: 'query', queryName: 'query1' }, 80);

    expect(state().queryPanel.selectedQuery?.id).toBe('q1');
  });
});

describe('event logs', () => {
  test("a component's handler: switches page, selects the component and opens its Properties tab", async () => {
    const tabs = revealSpy(['inspectorTab']);
    await go({ kind: 'event', eventId: 'ev-c2', ownerId: 'c2' }, 80);
    tabs.unsubscribe();

    expect(state().getCurrentPageId('canvas')).toBe('page-b');
    expect(state().selectedComponents).toEqual(['c2']);
    expect(tabs.steps()).toEqual([{ kind: 'inspectorTab', ownerId: 'c2', itemId: 'properties' }]);
  });

  test("a query's handler opens the query's Settings tab", async () => {
    const tabs = revealSpy(['queryTab']);
    await go({ kind: 'event', eventId: 'ev-q2', ownerId: 'q2' }, 80);
    tabs.unsubscribe();

    expect(state().queryPanel.selectedQuery?.id).toBe('q2');
    expect(tabs.steps()).toEqual([{ kind: 'queryTab', ownerId: 'q2', itemId: 'settings' }]);
  });
});

describe('resolveLogTarget', () => {
  test.each<[string, LogTarget]>([
    ['a deleted component', { kind: 'component', componentId: 'gone' }],
    ['a deleted query', { kind: 'query', queryId: 'gone' }],
    ['a renamed or deleted query named by an old log', { kind: 'query', queryName: 'oldName' }],
    ['a deleted event handler', { kind: 'event', eventId: 'gone', ownerId: 'c2' }],
  ])('%s has nowhere to go', (_label, target) => {
    expect(resolveLogTarget(state(), target)).toBeNull();
  });

  test('a query renamed after the log is still found by id', () => {
    state().dataQuery.setQueries([{ id: 'q1', name: 'renamed', kind: 'restapi', options: {} }], 'canvas');

    expect(resolveLogTarget(state(), { kind: 'query', queryId: 'q1' })).not.toBeNull();
  });
});

describe('Code mode logs', () => {
  const target: LogTarget = { kind: 'code', path: 'frontend/src/App/OrdersTable.tsx', line: 42, column: 7 };

  test('open the file and line through the opener Code mode registered', async () => {
    const opener = jest.fn();
    const unregister = registerCodeOpener(opener);
    expect(canNavigateTo(state(), target)).toBe(true);

    await navigateToLog(target);
    unregister();

    expect(opener).toHaveBeenCalledWith({ path: 'frontend/src/App/OrdersTable.tsx', line: 42, column: 7 });
  });

  test('have nowhere to go once the opener is gone, and say so if clicked anyway', async () => {
    const opener = jest.fn();
    registerCodeOpener(opener)();
    expect(canNavigateTo(state(), target)).toBe(false);

    await navigateToLog(target);

    expect(opener).not.toHaveBeenCalled();
    expect(toast.error).toHaveBeenCalledWith("This app's code can't be opened here");
  });

  test("an older opener's removal leaves a newer one in place", () => {
    const removeOld = registerCodeOpener(jest.fn());
    const removeNew = registerCodeOpener(jest.fn());
    removeOld();
    expect(canNavigateTo(state(), target)).toBe(true);
    removeNew();
  });
});
