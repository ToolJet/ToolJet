/**
 * Traces in a visual app: "What happened when I clicked?"
 *
 * An event with handlers becomes one Debugger entry (type 'trace') listing each action as a step: whether it ran, was
 * skipped (turned off, or "Run only if" was false), failed, waits for the user to confirm, or was delayed by a debounce,
 * with the reason. A step that ran even though an earlier query failed, or before the user confirmed one, carries a
 * warning that names that step. A query's On success / On failure actions and a RunJS query's actions nest under the
 * query's step. The trace ends with the values the event changed. Real store, RunJS queries (no network).
 */
import useStore from '@/AppBuilder/_stores/store';
import { MAX_LOGS } from '@/AppBuilder/_stores/slices/debuggerSlice';
import { getTraceRuntime } from '@/AppBuilder/_stores/utils/trace';
import { seedApp, componentDefinition, drainExposedValueBatch } from '@/test/app-builder';

const MODULE_ID = 'canvas';
const s = () => useStore.getState();
const traces = () => s().debugger.logs.filter((log) => log.type === 'trace');
const settle = async (ms = 0) => {
  for (let i = 0; i < 5; i++) await new Promise((resolve) => setTimeout(resolve, ms));
};

const query = (id, name, code, options = {}) => ({ id, name, kind: 'runjs', options: { code, ...options } });

const INPUT_ID = '536729ff-0576-4409-8ff0-16ba3d40251b';

function boot({ mode = 'edit', queries = [] } = {}) {
  seedApp(
    {
      c1: componentDefinition('c1', 'button1', 'Button'),
      [INPUT_ID]: componentDefinition(INPUT_ID, 'textInput1', 'TextInput'),
    },
    { moduleId: MODULE_ID }
  );
  s().setApp({ appId: 'app-1', appName: 'Test app', homePageId: 'page-1' });
  s().setEditorLoading(false, MODULE_ID);
  s().setCurrentMode(mode, MODULE_ID);
  s().dataQuery.setQueries(queries, MODULE_ID);
  s().setQueryMapping(MODULE_ID);
  s().debugger.clear();
}

let handlerCount = 0;
const onClick = (event, extra = {}) => ({
  id: `evt-${++handlerCount}`,
  index: handlerCount,
  sourceId: 'c1',
  target: 'component',
  event: { eventId: 'onClick', ...event },
  ...extra,
});
const onQuery = (queryId, eventId, event) => ({
  id: `evt-${++handlerCount}`,
  index: handlerCount,
  sourceId: queryId,
  target: 'data_query',
  event: { eventId, ...event },
});
const runQuery = (queryId, queryName, extra = {}) => ({ actionId: 'run-query', queryId, queryName, ...extra });
const setVariable = (key, value, extra = {}) => ({ actionId: 'set-custom-variable', key, value, ...extra });

const click = () => s().eventsSlice.fireEvent('onClick', 'c1', MODULE_ID, {}, {});
const stepsOf = (trace) => trace.trace.steps;

let spies;
beforeEach(() => {
  handlerCount = 0;
  spies = ['log', 'error', 'warn'].map((method) => jest.spyOn(console, method).mockImplementation(() => {}));
});
afterEach(() => {
  spies.forEach((spy) => spy.mockRestore());
  drainExposedValueBatch();
});

describe('a click with handlers', () => {
  test('is one trace entry listing each step, its outcome and why', async () => {
    boot({
      queries: [
        query('q1', 'validateForm', 'return [1, 2, 3];'),
        query('q2', 'saveOrder', 'return true;'),
        query('q3', 'updateStock', "throw new Error('server 500');"),
      ],
    });
    s().eventsSlice.setEvents(
      [
        onClick(runQuery('q1', 'validateForm')),
        onClick(runQuery('q2', 'saveOrder', { runOnlyIf: '{{false}}' })),
        onClick(runQuery('q3', 'updateStock')),
        onClick(setVariable('saved', 'yes')),
        onClick(runQuery('q2', 'saveOrder', { runOnlyIf: '{{1 > 2}}' })),
      ],
      MODULE_ID
    );

    await click();
    await settle();

    expect(traces()).toHaveLength(1);
    const [trace] = traces();
    expect(trace).toMatchObject({
      key: 'button1 clicked',
      logLevel: 'info',
      source: { kind: 'component', componentId: 'c1' },
    });
    const [validate, save, update, setVar, saveLater] = stepsOf(trace);
    expect(validate).toMatchObject({ label: 'Run query validateForm', status: 'ok', summary: '3 rows', kind: 'query' });
    expect(save).toMatchObject({ label: 'Run query saveOrder', status: 'skipped' });
    // A literal condition is its own value: no "false → false".
    expect(save.reason).toBe('"Run only if" was false: false');
    expect(update).toMatchObject({ label: 'Run query updateStock', status: 'failed' });
    expect(update.reason).toMatch(/server 500/);
    expect(setVar).toMatchObject({
      label: 'Set variable saved',
      status: 'ok',
      warning: { kind: 'ranAfterFailure', stepId: update.id, queryName: 'updateStock' },
    });
    // A step that didn't run didn't run after the failure either.
    expect(saveLater).toMatchObject({ status: 'skipped', reason: '"Run only if" was false: 1 > 2 → false' });
    expect(saveLater.warning).toBeUndefined();
    expect(trace.trace.status).toBe('done');
    expect(trace.message).toBe('5 steps · 1 failed · 2 skipped · 1 warning');
  });

  test('each step links to its event handler, and a query step to its query', async () => {
    boot({ queries: [query('q1', 'getUsers', 'return [];')] });
    const handler = onClick(runQuery('q1', 'getUsers'));
    s().eventsSlice.setEvents([handler], MODULE_ID);

    await click();
    await settle();

    expect(stepsOf(traces()[0])[0]).toMatchObject({
      source: { kind: 'event', eventId: handler.id, ownerId: 'c1' },
      query: { kind: 'query', queryId: 'q1' },
    });
  });

  test('ends with the values it changed, before and after', async () => {
    boot();
    s().eventsSlice.setEvents([onClick(setVariable('cartCount', '{{3}}'))], MODULE_ID);

    await click();
    await settle();

    expect(traces()[0].trace.changes).toEqual([{ path: 'variables.cartCount', before: 'undefined', after: '3' }]);
  });

  test('a turned-off action is listed as skipped', async () => {
    boot();
    s().eventsSlice.setEvents(
      [onClick(setVariable('a', '1', { disabled: true })), onClick(setVariable('b', '2'))],
      MODULE_ID
    );

    await click();
    await settle();

    const [off, on] = stepsOf(traces()[0]);
    expect(off).toMatchObject({ status: 'skipped', reason: 'Turned off' });
    expect(on).toMatchObject({ status: 'ok' });
    expect(s().resolvedStore.modules[MODULE_ID].exposedValues.variables.a).toBeUndefined();
  });

  test('an action that fails is a failed step, with its error', async () => {
    boot();
    s().eventsSlice.setEvents([onClick({ actionId: 'switch-page', pageHandle: 'nope' })], MODULE_ID);

    await click();
    await settle();

    expect(stepsOf(traces()[0])[0]).toMatchObject({ status: 'failed', reason: 'Invalid page handle: "nope"' });
  });

  test('names components in a "Run only if" reason, as the Event Manager does', async () => {
    boot();
    // Saved events refer to components by id.
    s().eventsSlice.setEvents(
      [onClick(setVariable('a', '1', { runOnlyIf: `{{components.${INPUT_ID}.value === 'go'}}` }))],
      MODULE_ID
    );

    await click();
    await settle();

    expect(stepsOf(traces()[0])[0]).toMatchObject({
      status: 'skipped',
      reason: `"Run only if" was false: components.textInput1.value === 'go' → false`,
    });
  });

  test('a step that ran because its "Run only if" was true says so, with the value it gave', async () => {
    boot({ queries: [query('q1', 'getOrders', 'return [1];'), query('q2', 'saveOrder', "throw new Error('nope');")] });
    s().setExposedValue(INPUT_ID, 'value', 'false', MODULE_ID);
    drainExposedValueBatch();
    s().eventsSlice.setEvents(
      [
        onClick(runQuery('q1', 'getOrders', { runOnlyIf: '{{2 > 1}}' })),
        // Text is true even when it reads "false": the value has to show.
        onClick(setVariable('a', '1', { runOnlyIf: `{{components.${INPUT_ID}.value}}` })),
        onClick(runQuery('q2', 'saveOrder', { runOnlyIf: '{{true}}' })),
        onClick(setVariable('b', '2')),
      ],
      MODULE_ID
    );

    await click();
    await settle();

    const [getOrders, setA, saveOrder, setB] = stepsOf(traces()[0]);
    expect(getOrders).toMatchObject({
      status: 'ok',
      summary: '1 row',
      condition: '"Run only if" was true: 2 > 1 → true',
    });
    expect(setA).toMatchObject({
      status: 'ok',
      condition: `"Run only if" was true: components.textInput1.value → 'false'`,
    });
    // A failure's reason doesn't replace it.
    expect(saveOrder).toMatchObject({ status: 'failed', condition: '"Run only if" was true: true' });
    expect(saveOrder.reason).toMatch(/nope/);
    expect(setB.condition).toBeUndefined();
  });
});

describe('no trace', () => {
  test('for an event with no handlers', async () => {
    boot();
    s().eventsSlice.setEvents([], MODULE_ID);
    await click();
    await settle();
    expect(traces()).toEqual([]);
  });

  test('in a released app', async () => {
    boot({ mode: 'view' });
    s().eventsSlice.setEvents([onClick(setVariable('a', '1'))], MODULE_ID);
    await click();
    await settle();
    expect(s().resolvedStore.modules[MODULE_ID].exposedValues.variables.a).toBe('1');
    expect(traces()).toEqual([]);
  });

  test('for the rest of a trace still running when the Debugger is cleared', () => {
    boot();
    const trace = s().debugger.startTrace({ kind: 'event', title: 'button1 clicked' }, MODULE_ID);
    const release = s().debugger.holdTrace(trace);
    s().debugger.beginTraceStep(trace, { label: 'first' });
    expect(traces()).toHaveLength(1);

    s().debugger.clear();
    expect(s().debugger.beginTraceStep(trace, { label: 'after the clear' })).toBeNull();
    release();
    expect(traces()).toEqual([]);
  });
});

describe('the values that changed while a trace ran', () => {
  test("list a query's new result only when the trace ran that query", async () => {
    boot({
      queries: [
        query('q1', 'slowSave', 'await new Promise((resolve) => setTimeout(resolve, 30));\nreturn 1;'),
        query('q2', 'poll', 'return [1, 2];'),
      ],
    });
    s().eventsSlice.setEvents([onClick(runQuery('q1', 'slowSave'))], MODULE_ID);

    const clicked = click();
    await settle();
    // Something else (a poll, another click) runs another query while slowSave runs.
    await s().queryPanel.runQuery('q2', 'poll', undefined, 'edit', {});
    await clicked;
    await settle(10);

    const paths = traces()[0].trace.changes.map((change) => change.path);
    expect(paths).toContain('queries.slowSave');
    expect(paths).not.toContain('queries.poll');
  });

  test("keep no copy of the app's values once the trace ends", async () => {
    boot();
    s().eventsSlice.setEvents([onClick(setVariable('a', '1'))], MODULE_ID);

    await click();
    await settle();

    const [trace] = traces();
    expect(trace.trace.status).toBe('done');
    expect(getTraceRuntime(trace.traceId).before).toBeUndefined();
  });

  test('add what a step that runs after the trace ended changed, not what changed while it waited', async () => {
    boot({ queries: [query('q1', 'deleteRow', 'return [1];', { requestConfirmation: true })] });
    s().eventsSlice.setEvents([onClick(runQuery('q1', 'deleteRow')), onClick(setVariable('closed', 'yes'))], MODULE_ID);
    await click();
    await settle();
    expect(traces()[0].trace.changes.map((change) => change.path)).toEqual(['variables.closed']);

    // The builder types while the confirmation waits; then Yes runs the query in the same trace.
    s().setVariable('typed', 'abc', MODULE_ID);
    s().queryPanel.onQueryConfirmOrCancel(s().dataQuery.queryConfirmationList[0], true);
    await settle();

    expect(traces()[0].trace.changes.map((change) => change.path)).toEqual(['variables.closed', 'queries.deleteRow']);
  });
});

describe('the Debugger list', () => {
  test('keeps the newest entries only', () => {
    boot();
    for (let i = 0; i < MAX_LOGS + 10; i++) s().debugger.log({ logLevel: 'info', type: 'query', key: `entry ${i}` });
    const { logs } = s().debugger;
    expect(logs).toHaveLength(MAX_LOGS);
    expect(logs[0].key).toBe(`entry ${MAX_LOGS + 9}`);
    expect(logs[MAX_LOGS - 1].key).toBe('entry 10');
  });
});

describe('nested steps', () => {
  test("a query's On failure actions are steps under the query", async () => {
    boot({ queries: [query('q1', 'saveOrder', "throw new Error('nope');")] });
    s().eventsSlice.setEvents(
      [onClick(runQuery('q1', 'saveOrder')), onQuery('q1', 'onDataQueryFailure', setVariable('failed', 'yes'))],
      MODULE_ID
    );

    await click();
    await settle();

    expect(traces()).toHaveLength(1);
    const [run, onFailure] = stepsOf(traces()[0]);
    expect(run).toMatchObject({ status: 'failed' });
    expect(onFailure).toMatchObject({
      label: 'Set variable failed',
      status: 'ok',
      parentId: run.id,
      via: 'On failure',
    });
  });

  test("a RunJS query's actions and console output are steps under the query", async () => {
    boot({ queries: [query('q1', 'script', "actions.setVariable('x', 5);\nconsole.log('set x');\nreturn 1;")] });
    s().eventsSlice.setEvents([onClick(runQuery('q1', 'script'))], MODULE_ID);

    await click();
    await settle();

    const [run, action, log] = stepsOf(traces()[0]);
    expect(run).toMatchObject({ label: 'Run query script', status: 'ok' });
    expect(action).toMatchObject({ label: 'Set variable x', status: 'ok', parentId: run.id, via: 'RunJS' });
    expect(log).toMatchObject({ kind: 'log', label: 'console.log', summary: 'set x', parentId: run.id });
  });

  test('a query run without a trace (the query panel) starts one for its On success actions', async () => {
    boot({ queries: [query('q1', 'getUsers', 'return [];')] });
    s().eventsSlice.setEvents([onQuery('q1', 'onDataQuerySuccess', setVariable('loaded', 'yes'))], MODULE_ID);

    await s().queryPanel.runQuery('q1', 'getUsers', undefined, 'edit', {});
    await settle();

    expect(traces()).toHaveLength(1);
    expect(traces()[0]).toMatchObject({ key: 'getUsers succeeded', source: { kind: 'query', queryId: 'q1' } });
    expect(stepsOf(traces()[0])[0]).toMatchObject({ label: 'Set variable loaded', status: 'ok' });
  });
});

describe("a trace's steps and their Debugger entries", () => {
  // An entry made by a step names it, so the trace and the entry link to each other.
  const entries = () => s().debugger.logs.filter((log) => log.type !== 'trace');
  const stepRef = (trace, step) => ({ traceId: trace.traceId, stepId: step.id });

  test("a failed query's error, a RunJS console call and a logging action name their steps", async () => {
    boot({
      queries: [
        query('q1', 'saveOrder', "throw new Error('nope');"),
        query('q2', 'script', "console.log('hello');\nreturn 1;"),
      ],
    });
    s().eventsSlice.setEvents(
      [
        onClick(runQuery('q1', 'saveOrder')),
        onClick(runQuery('q2', 'script')),
        onClick({ actionId: 'log-error', key: 'Something is off' }),
      ],
      MODULE_ID
    );

    await click();
    await settle();

    const [trace] = traces();
    const [save, script, log, logError] = stepsOf(trace);
    expect(log).toMatchObject({ kind: 'log', parentId: script.id });
    const byStep = (step) => entries().filter((entry) => entry.traceStep?.stepId === step.id);
    expect(byStep(save)).toEqual([expect.objectContaining({ logLevel: 'error', traceStep: stepRef(trace, save) })]);
    expect(byStep(log)).toEqual([expect.objectContaining({ kind: 'console', traceStep: stepRef(trace, log) })]);
    expect(byStep(logError)).toEqual([
      expect.objectContaining({ type: 'Custom Log', traceStep: stepRef(trace, logError) }),
    ]);
    // The script query's success entry is its own step's.
    expect(byStep(script)).toEqual([expect.objectContaining({ logLevel: 'success' })]);
  });

  test('an entry made outside a trace names none', async () => {
    boot({ queries: [query('q1', 'getUsers', 'return [];')] });
    await s().queryPanel.runQuery('q1', 'getUsers', undefined, 'edit', {});
    await settle();

    expect(entries().length).toBeGreaterThan(0);
    expect(entries().every((entry) => entry.traceStep === undefined)).toBe(true);
  });
});

describe('a query that asks for confirmation', () => {
  const confirmQuery = query('q1', 'deleteRow', 'return true;', { requestConfirmation: true });

  test('waits, and the steps after it say they ran before the user answered', async () => {
    boot({ queries: [confirmQuery] });
    s().eventsSlice.setEvents([onClick(runQuery('q1', 'deleteRow')), onClick(setVariable('closed', 'yes'))], MODULE_ID);

    await click();
    await settle();

    const [run, next] = stepsOf(traces()[0]);
    expect(run).toMatchObject({ status: 'waiting', reason: 'Waiting for the user to confirm' });
    expect(next).toMatchObject({
      status: 'ok',
      warning: { kind: 'ranBeforeConfirm', stepId: run.id, queryName: 'deleteRow' },
    });
  });

  test('Yes runs it in the same step', async () => {
    boot({ queries: [confirmQuery] });
    s().eventsSlice.setEvents([onClick(runQuery('q1', 'deleteRow'))], MODULE_ID);
    await click();
    await settle();

    s().queryPanel.onQueryConfirmOrCancel(s().dataQuery.queryConfirmationList[0], true);
    await settle();

    expect(traces()).toHaveLength(1);
    expect(stepsOf(traces()[0])[0]).toMatchObject({ status: 'ok', reason: 'Ran after the user confirmed' });
  });

  test('No cancels the step', async () => {
    boot({ queries: [confirmQuery] });
    s().eventsSlice.setEvents([onClick(runQuery('q1', 'deleteRow'))], MODULE_ID);
    await click();
    await settle();

    s().queryPanel.onQueryConfirmOrCancel(s().dataQuery.queryConfirmationList[0], false);

    expect(stepsOf(traces()[0])[0]).toMatchObject({ status: 'cancelled', reason: 'The user said no to running it' });
  });
});

describe('a debounced action', () => {
  test('is delayed, then runs after the steps below it', async () => {
    boot();
    s().eventsSlice.setEvents(
      [onClick(setVariable('a', '1', { debounce: 30 })), onClick(setVariable('b', '2'))],
      MODULE_ID
    );

    await click();
    await settle();
    const [delayed, next] = stepsOf(traces()[0]);
    expect(delayed).toMatchObject({ status: 'delayed', delayedMs: 30 });
    expect(next).toMatchObject({ status: 'ok' });
    expect(traces()[0].trace.status).toBe('running');

    await settle(20);
    expect(stepsOf(traces()[0])[0]).toMatchObject({ status: 'ok' });
    expect(stepsOf(traces()[0])[0].reason).toMatch(/Ran 30 ms later/);
    expect(traces()[0].trace.status).toBe('done');
    expect(
      traces()[0]
        .trace.changes.map((change) => change.path)
        .sort()
    ).toEqual(['variables.a', 'variables.b']);
  });
});

describe('page load', () => {
  test("lists the page's on-load queries as steps", async () => {
    boot({
      queries: [
        query('q1', 'getUser', 'return {};', { runOnPageLoad: true }),
        query('q2', 'getOrders', 'return [1];', { runOnPageLoad: true }),
      ],
    });
    const pageId = s().modules[MODULE_ID].currentPageId;
    const trace = s().debugger.startTrace({ kind: 'pageLoad', title: 'Page "Home" opened' }, MODULE_ID);

    await s().dataQuery.runOnLoadQueries(MODULE_ID, null, trace);
    await settle();

    const [entry] = traces();
    expect(entry).toMatchObject({ key: 'Page "Home" opened', page: pageId });
    expect(stepsOf(entry).map((step) => [step.label, step.status])).toEqual([
      ['Run query getUser', 'ok'],
      ['Run query getOrders', 'ok'],
    ]);
    expect(entry.message).toMatch(/^2 steps · ready in \d+ ms$/);
  });

  test('a page load that runs nothing leaves no entry', async () => {
    boot();
    const trace = s().debugger.startTrace({ kind: 'pageLoad', title: 'Page "Home" opened' }, MODULE_ID);
    const release = s().debugger.holdTrace(trace);
    await s().dataQuery.runOnLoadQueries(MODULE_ID, null, trace);
    release();
    expect(traces()).toEqual([]);
  });

  test("a page load that runs nothing keeps no copy of the app's values", () => {
    boot();
    const trace = s().debugger.startTrace({ kind: 'pageLoad', title: 'Page "Home" opened' }, MODULE_ID);
    s().debugger.holdTrace(trace)();
    expect(getTraceRuntime(trace.traceId).before).toBeUndefined();
  });
});
