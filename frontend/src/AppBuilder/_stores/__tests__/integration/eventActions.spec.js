/**
 * Contract tests for event dispatch and action execution (`eventsSlice`).
 *
 * Everything here runs against the REAL composed store — no slice is mocked.
 * The bugs this file exists for are all about *dispatch plumbing*: which
 * handlers run, in what order, with which arguments, against which module.
 * A mocked store cannot express any of that, because the wrong-argument bugs
 * below are only visible in the state the real slices end up writing.
 *
 * Two setup facts are load-bearing and easy to get wrong:
 *   - `setEditorLoading(false)` is mandatory. The initial value is `true` and
 *     `fireEvent` hard-returns while the editor is loading (eventsSlice.js:104).
 *   - handler N+1 runs in a LATER microtask than handler N, because
 *     `executeActionsForEventId` awaits each `executeAction` (eventsSlice.js:467).
 *     Only the first handler is observable synchronously; anything that asserts
 *     about a second handler must drain first (`drain()` below).
 *
 * `set-custom-variable` is the probe of choice: a synchronous store write with
 * no network and no DOM, readable at
 * `resolvedStore.modules.<module>.exposedValues.variables`.
 */
import useStore from '@/AppBuilder/_stores/store';
import { seedApp, componentDefinition, binding } from '@/test/app-builder';
import { setSdkActionReadiness } from '@/AppBuilder/_utils/sdkActionReadiness';

const s = () => useStore.getState();

/** Lets every awaited handler in the dispatch loop run to completion. */
const drain = () => new Promise((r) => setTimeout(r, 0));

function bootEditor(moduleId = 'canvas') {
  s().setEditorLoading(false, moduleId);
  s().setCurrentMode('edit', moduleId);
}

/**
 * An `onClick` handler on `component-1`. `index` decides dispatch order,
 * `id` is what `handleEvent` re-checks against the store.
 */
function handler({ id = 'evt-1', index = 0, sourceId = 'component-1', ...event }) {
  return {
    id,
    index,
    sourceId,
    name: id,
    target: 'component',
    event: { eventId: 'onClick', ...event },
  };
}

function setVariable({ key = 'items', value = 'CREATE', ...rest }) {
  return handler({ actionId: 'set-custom-variable', key, value, ...rest });
}

const variables = (moduleId = 'canvas') => s().resolvedStore.modules[moduleId].exposedValues.variables;

const fire = (sourceId = 'component-1', customResolvables = {}) =>
  s().eventsSlice.fireEvent('onClick', sourceId, 'canvas', customResolvables, {});

describe('fireEvent gating', () => {
  test('no action runs while the editor is still loading', async () => {
    s().setCurrentMode('edit', 'canvas');
    s().setEditorLoading(true, 'canvas');
    s().eventsSlice.setEvents([setVariable({})], 'canvas');

    fire();
    await drain();

    // eventsSlice.js:104 — the guard exists so that page-load-time component
    // mounts cannot fire user events against a half-built app.
    expect(variables().items).toBeUndefined();
  });

  test('the same event runs once loading is done', async () => {
    bootEditor();
    s().eventsSlice.setEvents([setVariable({})], 'canvas');

    fire();
    await drain();

    expect(variables().items).toBe('CREATE');
  });
});

describe('handler ordering and sequencing', () => {
  test('handlers run in `index` order, not array order', async () => {
    bootEditor();
    // Deliberately reversed in the array: index 1 first, index 0 second.
    // Both write the same key, so the LAST one to run wins.
    s().eventsSlice.setEvents(
      [setVariable({ id: 'b', index: 1, value: 'SECOND' }), setVariable({ id: 'a', index: 0, value: 'FIRST' })],
      'canvas'
    );

    fire();
    await drain();

    // Sorted by index -> FIRST then SECOND. Unsorted -> SECOND then FIRST.
    expect(variables().items).toBe('SECOND');
  });

  test('a handler is awaited before the next one starts', async () => {
    bootEditor();
    const order = [];
    seedApp({ c1: componentDefinition('c1', 'button1', 'Button') });
    bootEditor();

    // An async component handle, driven through `control-component`. This is the
    // only way to observe the `await` at eventsSlice.js:467: with synchronous
    // actions, "sequential" and "concurrent" are indistinguishable.
    s().setExposedValue('c1', 'slowClick', async () => {
      order.push('slow:start');
      await drain();
      order.push('slow:end');
    });
    s().setExposedValue('c1', 'mark', () => order.push('next'));

    s().eventsSlice.setEvents(
      [
        handler({
          id: 'a',
          index: 0,
          actionId: 'control-component',
          componentId: 'c1',
          componentSpecificActionHandle: 'slowClick',
          componentSpecificActionParams: [],
        }),
        handler({
          id: 'b',
          index: 1,
          actionId: 'control-component',
          componentId: 'c1',
          componentSpecificActionHandle: 'mark',
          componentSpecificActionParams: [],
        }),
      ],
      'canvas'
    );

    fire();
    await drain();
    await drain();

    expect(order).toEqual(['slow:start', 'slow:end', 'next']);
  });
});

describe('handler filtering', () => {
  test('a disabled handler does not run', async () => {
    bootEditor();
    s().eventsSlice.setEvents([setVariable({ disabled: true })], 'canvas');

    fire();
    await drain();

    // Guarded twice: the filter in executeActionsForEventId (eventsSlice.js:463)
    // and the early return in executeAction (eventsSlice.js:546). Breaking either
    // one alone leaves the behaviour intact, so this pins the behaviour rather
    // than one line.
    expect(variables().items).toBeUndefined();
  });

  test('a falsy runOnlyIf short-circuits the action', async () => {
    bootEditor();
    s().eventsSlice.setEvents(
      [
        setVariable({ id: 'no', index: 0, key: 'blocked', value: 'X', runOnlyIf: '{{1 === 2}}' }),
        setVariable({ id: 'yes', index: 1, key: 'allowed', value: 'Y', runOnlyIf: '{{1 === 1}}' }),
      ],
      'canvas'
    );

    fire();
    await drain();

    // eventsSlice.js:553-558. The truthy sibling proves the gate is evaluating
    // the expression rather than rejecting every runOnlyIf outright.
    expect(variables().blocked).toBeUndefined();
    expect(variables().allowed).toBe('Y');
  });

  test('handleEvent re-filters the caller’s handlers against the store by id', async () => {
    bootEditor();
    // The store knows about `stored` only. The caller passes a stale handler
    // (`ghost`) that has since been deleted from the app.
    s().eventsSlice.setEvents([setVariable({ id: 'stored', value: 'FROM_STORE' })], 'canvas');

    s().eventsSlice.handleEvent(
      'onClick',
      [setVariable({ id: 'ghost', value: 'FROM_CALLER' })],
      { customVariables: {} },
      'canvas',
      'edit'
    );
    await drain();

    // eventsSlice.js:280-284 intersects the two lists, so neither the stale
    // handler nor the unrequested stored one runs.
    expect(variables().items).toBeUndefined();
  });
});

describe('fireEvent flushes pending dependency work first', () => {
  test('dependent resolved values are current by the time actions dispatch', () => {
    seedApp({
      c1: componentDefinition('c1', 'textinput1', 'TextInput'),
      c2: componentDefinition('c2', 'text1', 'Text', { text: binding('{{components.textinput1.value}}') }),
    });
    bootEditor();
    s().eventsSlice.setEvents([setVariable({})], 'canvas');

    // A write made in this same tick — by this component or another one. The
    // dep cascade is only QUEUED at this point (queueMicrotask in
    // resolvedSlice.scheduleDependencyUpdate), so `text1.properties.text` is stale.
    s().setExposedValue('c1', 'value', 'hello');
    expect(s().getResolvedComponent('c2').properties.text).not.toBe('hello');

    fire();

    // No await here on purpose: eventsSlice.js:100 calls flushImplicitBatchEntries()
    // before dispatching, so every pending cascade has been resolved by the time
    // the first action ran. This is the anti-stale-read guarantee.
    expect(variables().items).toBe('CREATE');
    expect(s().getResolvedComponent('c2').properties.text).toBe('hello');
  });
});

describe('confirmed latent bugs', () => {
  /**
   * BUG — argument slots of executeActionsForEventId, eventsSlice.js:113-123.
   * `onComponentClickEvent(id, mode, moduleId)` calls
   *   executeActionsForEventId('onClick', componentEvents, mode, moduleId)
   * but the signature is
   *   (eventId, events, mode, customVariables, moduleId = 'canvas')
   * so `moduleId` lands in the customVariables slot and the module silently
   * defaults to 'canvas'. Every action of a non-canvas module (a module/nested
   * app instance) therefore reads and writes canvas state.
   */
  test.failing('onComponentClickEvent runs the action against the given module', async () => {
    s().initializeEventsSlice('mod1');
    s().initializeResolvedSlice('mod1');
    bootEditor('mod1');
    s().eventsSlice.setEvents([setVariable({})], 'mod1');

    s().eventsSlice.onComponentClickEvent('component-1', 'edit', 'mod1');
    await drain();

    expect(variables('mod1').items).toBe('CREATE');
    expect(variables('canvas').items).toBeUndefined();
  });

  /**
   * BUG — dropped customVariables, eventsSlice.js:764.
   * `set-table-page` resolves its page index as
   *   getResolvedValue(event.pageIndex, undefined, moduleId)
   * while every sibling action passes `customVariables`. So a row-scoped
   * expression such as `{{cellValue}}` resolves to undefined, and because
   * setTablePageIndex explicitly tolerates `undefined` (eventsSlice.js:241)
   * the widget is asked to go to page `undefined` with no error logged.
   */
  test.failing('set-table-page can use a row-scoped expression for the page index', async () => {
    seedApp({ t1: componentDefinition('t1', 'table1', 'Table') });
    bootEditor();
    const setPage = jest.fn();
    s().setExposedValue('t1', 'setPage', setPage);

    s().eventsSlice.setEvents(
      [handler({ actionId: 'set-table-page', table: 't1', pageIndex: '{{cellValue}}' })],
      'canvas'
    );

    fire('component-1', { cellValue: 2 });
    await drain();

    expect(setPage).toHaveBeenCalledWith(2);
  });

  /**
   * BUG — NaN comparator, eventsSlice.js:464.
   * `(a, b) => a.index - b.index` returns NaN whenever a handler has no
   * `index`, which makes the sort a no-op for that pair and leaves dispatch
   * order dependent on array insertion order. The sibling sort at
   * eventsSlice.js:356 gets this right with `(a?.index ?? 0) - (b?.index ?? 0)`.
   */
  test.failing('a handler with no index sorts as index 0', async () => {
    bootEditor();
    // Insertion order puts index 2 first. With `?? 0` the indexless handler
    // sorts ahead of it, so LAST-writer-wins gives 'INDEXED'.
    s().eventsSlice.setEvents(
      [
        setVariable({ id: 'indexed', index: 2, value: 'INDEXED' }),
        { ...setVariable({ id: 'indexless', value: 'INDEXLESS' }), index: undefined },
      ],
      'canvas'
    );

    fire();
    await drain();

    expect(variables().items).toBe('INDEXED');
  });

  /**
   * FIXED — control-component reaching a ListView descendant. Only
   * `parentType === 'Form'` had a children-lookup special case; for a
   * ListView descendant `getExposedValueOfComponent` returned the PER-ROW
   * ARRAY, so `component[handle]` was undefined and the action silently
   * no-op'd. `getExposedValueOfComponent` now navigates into the per-row
   * array (falling back to row 0 when no row index is given, as here).
   */
  test('control-component reaches a component inside a ListView', async () => {
    const child = componentDefinition('c1', 'textinput1', 'TextInput');
    child.component.parent = 'lv1';
    seedApp({ lv1: componentDefinition('lv1', 'listview1', 'Listview'), c1: child });
    bootEditor();

    const setText = jest.fn();
    s().setExposedValuePerRow('c1', 'setText', setText, [0], 'canvas');
    await drain();

    s().eventsSlice.setEvents(
      [
        handler({
          actionId: 'control-component',
          componentId: 'c1',
          componentSpecificActionHandle: 'setText',
          componentSpecificActionParams: [{ handle: 'text', value: 'hi' }],
        }),
      ],
      'canvas'
    );

    fire();
    await drain();

    expect(setText).toHaveBeenCalledWith('hi');
  });

  /**
   * BUG — same root cause as the ListView case above, but proven at a
   * specific row. `getExposedValueOfComponent` (resolvedSlice.js) has no way
   * to know WHICH row a row-scoped control-component target lives in, so
   * even a naive "always take row 0" fallback would resolve the wrong
   * instance whenever more than one row-scoped instance exists at once — e.g.
   * a Table with two rows expanded simultaneously, each with its own Modal.
   * The Button firing the event lives in the SAME row as the Modal it
   * targets (the Button is inside the Modal, which is inside the Table's
   * expanded row), so the firing component's own row index must reach
   * control-component resolution for the close to hit the right instance.
   */
  test('control-component closes the modal in the row the button fired from, not row 0', async () => {
    const modal = componentDefinition('m1', 'modal1', 'ModalV2');
    modal.component.parent = 't1';
    const button = componentDefinition('b1', 'button1', 'Button');
    button.component.parent = 'm1';
    seedApp({ t1: componentDefinition('t1', 'table1', 'Table'), m1: modal, b1: button });
    bootEditor();

    const closeRow0 = jest.fn();
    const closeRow1 = jest.fn();
    s().setExposedValuePerRow('m1', 'close', closeRow0, [0], 'canvas');
    s().setExposedValuePerRow('m1', 'close', closeRow1, [1], 'canvas');
    await drain();

    s().eventsSlice.setEvents(
      [
        handler({
          sourceId: 'b1',
          actionId: 'control-component',
          componentId: 'm1',
          componentSpecificActionHandle: 'close',
          componentSpecificActionParams: [],
        }),
      ],
      'canvas'
    );

    // The row-1 Modal's own Button fires — RenderWidget threads the firing
    // component's row index through as fireEvent's 6th argument.
    s().eventsSlice.fireEvent('onClick', 'b1', 'canvas', {}, {}, [1]);
    await drain();

    expect(closeRow1).toHaveBeenCalled();
    expect(closeRow0).not.toHaveBeenCalled();
  });
});

/**
 * QA item 33: a pack component exposes its actions once its manifest is read, after the page's first render, so an
 * On page load "Control component → Open" on a pack Dialog found no `open` and did nothing. The action now waits for
 * a pack (SDK) component's action while the widget is loading, holding the event's next actions as an awaited action
 * does. A widget not mounted yet (hidden in this layout, in a tab not opened) does not hold them, and a native
 * component's missing action still does not hold the chain.
 */
describe('control-component on a pack component whose actions are not exposed yet', () => {
  const openDialog = (componentId) =>
    handler({
      id: 'open',
      index: 0,
      actionId: 'control-component',
      componentId,
      componentSpecificActionHandle: 'open',
      componentSpecificActionParams: [{ handle: 'reason', value: '{{"page load"}}' }],
    });
  const thenSet = () => setVariable({ index: 1, id: 'after', value: 'SET' });
  const seedDialog = () => {
    seedApp({ d1: componentDefinition('d1', 'dialog1', 'PackComponent') });
    bootEditor();
    s().setExposedValue('d1', 'isVisible', true);
  };
  const loading = () => setSdkActionReadiness('canvas', 'd1', { status: 'loading' });
  afterEach(() => setSdkActionReadiness('canvas', 'd1', null));

  test('runs the action once the loading component exposes it, with its arguments', async () => {
    seedDialog();
    loading();
    s().eventsSlice.setEvents([openDialog('d1')], 'canvas');

    fire();
    await drain();
    const open = jest.fn();
    s().setExposedValue('d1', 'open', open);
    await drain();

    expect(open).toHaveBeenCalledTimes(1);
    expect(open).toHaveBeenCalledWith('page load');
  });

  test('holds the next handler while the component loads, as an awaited action does', async () => {
    seedDialog();
    loading();
    const order = [];
    s().eventsSlice.setEvents([openDialog('d1'), thenSet()], 'canvas');

    fire();
    await drain();
    expect(variables().items).toBeUndefined();
    s().setExposedValue('d1', 'open', () => order.push('open'));
    await drain();
    await drain();

    expect(order).toEqual(['open']);
    expect(variables().items).toBe('SET');
  });

  test('does not hold the next handler when the loaded pack component has no such action', async () => {
    seedDialog();
    setSdkActionReadiness('canvas', 'd1', { status: 'ready', actions: new Set(['close']) });
    s().eventsSlice.setEvents([openDialog('d1'), thenSet()], 'canvas');

    fire();
    await drain();
    await drain();

    expect(variables().items).toBe('SET');
  });

  test('does not hold the next handler for a widget not mounted, and still runs its action should it load', async () => {
    seedDialog();
    s().eventsSlice.setEvents([openDialog('d1'), thenSet()], 'canvas');

    fire();
    await drain();
    await drain();
    expect(variables().items).toBe('SET');

    loading();
    const open = jest.fn();
    s().setExposedValue('d1', 'open', open);
    await drain();
    expect(open).toHaveBeenCalledWith('page load');
  });

  test("does not wait for a native component's missing action", async () => {
    seedApp({ b1: componentDefinition('b1', 'button1', 'Button') });
    bootEditor();
    s().setExposedValue('b1', 'isVisible', true);
    s().eventsSlice.setEvents([openDialog('b1'), thenSet()], 'canvas');

    fire();
    await drain();
    await drain();

    expect(variables().items).toBe('SET');
  });

  test("runs a native component's action as before", async () => {
    seedApp({ b1: componentDefinition('b1', 'button1', 'Button') });
    bootEditor();
    const open = jest.fn();
    s().setExposedValue('b1', 'open', open);
    s().eventsSlice.setEvents([openDialog('b1')], 'canvas');

    fire();
    await drain();

    expect(open).toHaveBeenCalledWith('page load');
  });
});

describe('open-webpage', () => {
  let open;
  beforeEach(() => {
    bootEditor();
    open = jest.spyOn(window, 'open').mockImplementation(() => null);
  });
  afterEach(() => open.mockRestore());

  const openWebpage = (url, windowTarget = 'newTab') =>
    s().eventsSlice.setEvents([handler({ actionId: 'open-webpage', url, windowTarget })], 'canvas');

  test.each(['javascript:alert(document.domain)', ' JavaScript:alert(1)', 'data:text/html,<script>1</script>'])(
    '[OPEN-URL-001] %j is never opened',
    async (url) => {
      // Break this catches: an active-content scheme reaching window.open.
      openWebpage(url);
      fire();
      await drain();
      expect(open).not.toHaveBeenCalled();
    }
  );

  test('[OPEN-URL-003] a bound URL that resolves to an array holding a script URL is never opened', async () => {
    // Break this catches: window.open stringifying a non-string value the scheme check skipped.
    openWebpage("{{['javascript:alert(1)']}}");
    fire();
    await drain();
    expect(open).not.toHaveBeenCalled();
  });

  test('[OPEN-URL-002] safe URLs open in the chosen tab, including bound ones', async () => {
    s().eventsSlice.setEvents(
      [
        handler({ id: 'a', index: 0, actionId: 'open-webpage', url: 'https://tooljet.com', windowTarget: 'newTab' }),
        handler({
          id: 'b',
          index: 1,
          actionId: 'open-webpage',
          url: "{{'mailto:' + 'dev@example.com'}}",
          windowTarget: 'currentTab',
        }),
      ],
      'canvas'
    );
    fire();
    await drain();
    await drain();
    expect(open.mock.calls).toEqual([
      ['https://tooljet.com', '_blank'],
      ['mailto:dev@example.com', '_self'],
    ]);
  });
});
