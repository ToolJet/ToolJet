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
import { planPageLoadActions } from '@/AppBuilder/_stores/utils/tracePlan';
import { traceRows } from '@/AppBuilder/QueryPanel/RuntimeDebugger/traceView';
import { dataqueryService } from '@/_services';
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
const onPage = (eventId, event, extra = {}) => ({
  id: `evt-${++handlerCount}`,
  target: 'page',
  sourceId: 'page-1',
  index: 0,
  event: { eventId, ...event },
  ...extra,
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

  test('a query run without a trace (Run on the Inspector) starts one for its On success actions', async () => {
    boot({ queries: [query('q1', 'getUsers', 'return [];')] });
    s().eventsSlice.setEvents([onQuery('q1', 'onDataQuerySuccess', setVariable('loaded', 'yes'))], MODULE_ID);

    await s().queryPanel.runQuery('q1', 'getUsers', undefined, 'edit', {});
    await settle();

    expect(traces()).toHaveLength(1);
    expect(traces()[0]).toMatchObject({ key: 'getUsers succeeded', source: { kind: 'query', queryId: 'q1' } });
    expect(stepsOf(traces()[0])[0]).toMatchObject({ label: 'Set variable loaded', status: 'ok' });
  });
});

describe('a query run from the query panel', () => {
  // The calls the query editor's Run and Preview buttons (and their shortcuts) make.
  const run = (id, name) => s().queryPanel.runQuery(id, name, undefined, 'edit', {}, true, undefined, true);
  const preview = (definition) => s().queryPanel.previewQuery(definition, false, undefined, MODULE_ID);
  const parentCode =
    'await actions.runQuery("first");\nawait actions.runQuery("stuck");\nawait actions.runQuery("last");';
  const chain = () => [
    query('q0', 'parent', parentCode),
    query('q1', 'first', 'return [1];'),
    query('q2', 'stuck', 'await new Promise(() => {});'),
    query('q3', 'last', 'return 1;'),
  ];

  test.each([
    ['Run', 'Run query', () => run('q0', 'parent')],
    ['Preview', 'Preview query', () => preview(chain()[0])],
  ])('%s of a RunJS query shows which of its queries is still running', async (button, label, start) => {
    boot({ queries: chain() });

    start();
    await settle(5);

    expect(traces()).toHaveLength(1);
    const [trace] = traces();
    expect(trace).toMatchObject({ key: `parent · ${button}`, source: { kind: 'query', queryId: 'q0' } });
    expect(trace.trace.status).toBe('running');
    const [parent, first, stuck, ...later] = stepsOf(trace);
    expect(parent).toMatchObject({ label: `${label} parent`, status: 'running' });
    expect(first).toMatchObject({ label: `${label} first`, status: 'ok', parentId: parent.id, via: 'RunJS' });
    expect(stuck).toMatchObject({ label: `${label} stuck`, status: 'running', parentId: parent.id });
    expect(later).toEqual([]);
  });

  test('Run ends with how the query went, its On success actions under it', async () => {
    boot({ queries: [query('q1', 'getUsers', 'return [1, 2];')] });
    s().eventsSlice.setEvents([onQuery('q1', 'onDataQuerySuccess', setVariable('loaded', 'yes'))], MODULE_ID);

    await run('q1', 'getUsers');
    await settle();

    expect(traces()).toHaveLength(1);
    expect(traces()[0].trace.status).toBe('done');
    const [step, onSuccess] = stepsOf(traces()[0]);
    expect(step).toMatchObject({ status: 'ok', summary: '2 rows', query: { kind: 'query', queryId: 'q1' } });
    expect(onSuccess).toMatchObject({ label: 'Set variable loaded', parentId: step.id, via: 'On success' });
  });

  test('Run of a REST API query shows its On success chain in order, and which query is running now', async () => {
    const rest = (id, name) => ({ id, name, kind: 'restapi', options: {} });
    boot({ queries: [rest('q0', 'getOrders'), rest('q1', 'getItems'), rest('q2', 'getStock'), rest('q3', 'notify')] });
    s().eventsSlice.setEvents(
      [
        onQuery('q0', 'onDataQuerySuccess', runQuery('q1', 'getItems')),
        onQuery('q0', 'onDataQuerySuccess', runQuery('q3', 'notify')),
        onQuery('q1', 'onDataQuerySuccess', runQuery('q2', 'getStock')),
      ],
      MODULE_ID
    );
    const answer = {};
    const request = jest.spyOn(dataqueryService, 'run').mockImplementation(
      (id) =>
        new Promise((resolve) => {
          answer[id] = () => resolve({ status: 'ok', data: [1] });
        })
    );
    const steps = () => stepsOf(traces()[0]).map((step) => `${step.label}: ${step.status}`);

    run('q0', 'getOrders');
    await settle();
    expect(steps()).toEqual(['Run query getOrders: running']);

    answer.q0();
    await settle();
    expect(steps()).toEqual(['Run query getOrders: ok', 'Run query getItems: running']);

    answer.q1();
    await settle();
    // An action waits for the query before it, not for that query's own On success chain.
    const seen = steps();
    expect(seen).toContain('Run query getStock: running');
    expect(seen).toContain('Run query notify: running');

    answer.q2();
    answer.q3();
    await settle();
    request.mockRestore();

    expect(traces()).toHaveLength(1);
    expect(traces()[0].trace.status).toBe('done');
    const [orders, items, ...others] = stepsOf(traces()[0]);
    const byLabel = Object.fromEntries(others.map((step) => [step.label, step]));
    expect(items).toMatchObject({ parentId: orders.id, via: 'On success' });
    expect(byLabel['Run query getStock']).toMatchObject({ status: 'ok', parentId: items.id, via: 'On success' });
    expect(byLabel['Run query notify']).toMatchObject({ status: 'ok', parentId: orders.id, via: 'On success' });
  });

  test('Run of a query that asks for confirmation goes on in the same trace after Yes', async () => {
    boot({ queries: [query('q1', 'deleteRow', 'return true;', { requestConfirmation: true })] });

    run('q1', 'deleteRow');
    await settle();
    expect(stepsOf(traces()[0])[0]).toMatchObject({ status: 'waiting' });

    s().queryPanel.onQueryConfirmOrCancel(s().dataQuery.queryConfirmationList[0], true);
    await settle();

    expect(traces()).toHaveLength(1);
    expect(stepsOf(traces()[0])).toHaveLength(1);
    expect(stepsOf(traces()[0])[0]).toMatchObject({ status: 'ok', reason: 'Ran after the user confirmed' });
  });

  test('Preview ends with how the query went', async () => {
    const good = query('q1', 'getUsers', 'return [1, 2];');
    const bad = query('q2', 'broken', "throw new Error('nope');");
    const badTransformation = query('q3', 'reshape', 'return [1];', {
      enableTransformation: true,
      transformationLanguage: 'javascript',
      transformation: "throw new Error('bad shape');",
    });
    boot({ queries: [good, bad, badTransformation] });

    for (const definition of [good, bad, badTransformation]) await preview(definition);
    await settle();

    const steps = Object.fromEntries(traces().map((trace) => [trace.key, stepsOf(trace)[0]]));
    expect(steps['getUsers · Preview']).toMatchObject({ status: 'ok', summary: '2 rows' });
    expect(steps['broken · Preview']).toMatchObject({ status: 'failed', reason: 'nope' });
    expect(steps['reshape · Preview']).toMatchObject({
      status: 'failed',
      reason: expect.stringContaining('bad shape'),
    });
    expect(traces().every((trace) => trace.trace.status === 'done')).toBe(true);
  });

  test('Preview of a data source query that is aborted is a cancelled step, linked to its entry', async () => {
    const definition = { id: 'q1', name: 'slowSql', kind: 'postgresql', options: {} };
    boot({ queries: [definition] });
    const request = jest.spyOn(dataqueryService, 'preview').mockImplementation(
      (_query, _options, _version, _environment, signal) =>
        new Promise((_resolve, reject) => {
          signal.addEventListener('abort', () => reject(new DOMException('Aborted', 'AbortError')));
        })
    );

    const result = preview(definition);
    s().queryPanel.abortQuery('q1', MODULE_ID);
    await result;
    request.mockRestore();

    const [step] = stepsOf(traces()[0]);
    expect(step).toMatchObject({ status: 'cancelled', reason: 'Aborted' });
    expect(s().debugger.logs.find((log) => log.message === 'Query aborted by user').traceStep).toEqual({
      traceId: traces()[0].traceId,
      stepId: step.id,
    });
  });
});

describe('what has not started yet', () => {
  const run = (id, name) => s().queryPanel.runQuery(id, name, undefined, 'edit', {}, true, undefined, true);
  const rest = (id, name, options = {}) => ({ id, name, kind: 'restapi', options });
  const onSuccess = (queryId, event, extra = {}) => ({ ...onQuery(queryId, 'onDataQuerySuccess', event), ...extra });
  // The Debugger's rows: '1.1 getItems: running'.
  const rows = () =>
    traceRows(traces()[0].trace).map(
      ({ number, step }) => `${number} ${step.label.replace('Run query ', '')}: ${step.status}`
    );
  const answers = {};
  let request;
  beforeEach(() => {
    request = jest.spyOn(dataqueryService, 'run').mockImplementation(
      (id) =>
        new Promise((resolve) => {
          answers[id] = (response = { status: 'ok', data: [1] }) => {
            resolve(response);
            return settle();
          };
        })
    );
  });
  afterEach(() => request.mockRestore());

  const chain = () => {
    boot({ queries: [rest('q1', 'one'), rest('q2', 'two'), rest('q3', 'three'), rest('q4', 'four')] });
    s().eventsSlice.setEvents(
      [
        onSuccess('q1', runQuery('q4', 'four'), { index: 101 }),
        onSuccess('q1', runQuery('q2', 'two'), { index: 100 }),
        onSuccess('q2', runQuery('q3', 'three')),
        onSuccess('q1', runQuery('q3', 'three', { disabled: true }), { index: 102 }),
        onQuery('q1', 'onDataQueryFailure', setVariable('failed', 'yes')),
      ],
      MODULE_ID
    );
  };

  test('the whole On success chain is listed in order as soon as Run is clicked, and fills in as it runs', async () => {
    chain();

    run('q1', 'one');
    await settle();
    expect(rows()).toEqual([
      '1 one: running',
      '1.1 two: notStarted',
      '1.1.1 three: notStarted',
      '1.2 four: notStarted',
    ]);
    expect(traces()[0].message).toBe('1 step · running one');
    // They are no steps yet: the entry's count and the step limit are about what ran.
    expect(stepsOf(traces()[0])).toHaveLength(1);

    await answers.q1();
    expect(rows()).toEqual(['1 one: ok', '1.1 two: running', '1.1.1 three: notStarted', '1.2 four: notStarted']);

    await answers.q2();
    expect(traces()[0].message).toBe('4 steps · running three, four');
    expect(rows().slice(0, 4)).toEqual(['1 one: ok', '1.1 two: ok', '1.1.1 three: running', '1.2 four: running']);

    await answers.q3();
    await answers.q4();
    expect(rows().slice(0, 4)).toEqual(['1 one: ok', '1.1 two: ok', '1.1.1 three: ok', '1.2 four: ok']);
    expect(rows().filter((row) => /notStarted|notRun/.test(row))).toEqual([]);
  });

  test('when a query fails, its On success chain is said not to have run, and its On failure actions are listed', async () => {
    chain();

    run('q1', 'one');
    await settle();
    await answers.q1({ status: 'failed', message: 'server 500', data: {} });

    expect(traces()[0].trace.status).toBe('done');
    expect(rows()).toEqual([
      '1 one: failed',
      '1.1 Set variable failed: ok',
      '1.2 two: notRun',
      '1.2.1 three: notRun',
      '1.3 four: notRun',
    ]);
  });

  test('the chain of a query skipped by its "Run only if" did not run', async () => {
    boot({ queries: [rest('q1', 'one'), rest('q2', 'two')] });
    s().eventsSlice.setEvents(
      [onClick(runQuery('q1', 'one', { runOnlyIf: '{{false}}' })), onSuccess('q1', runQuery('q2', 'two'))],
      MODULE_ID
    );

    await click();

    expect(rows()).toEqual(['1 one: skipped', '1.1 two: notRun']);
  });

  test('a chain that comes back to a query stops there', async () => {
    boot({ queries: [rest('q1', 'one'), rest('q2', 'two')] });
    s().eventsSlice.setEvents(
      [onSuccess('q1', runQuery('q2', 'two')), onSuccess('q2', runQuery('q1', 'one'))],
      MODULE_ID
    );

    run('q1', 'one');
    await settle();

    expect(rows()).toEqual(['1 one: running', '1.1 two: notStarted', '1.1.1 one: notStarted']);
  });

  test("a click lists the handlers after the one running, with each query's chain", async () => {
    boot({ queries: [rest('q1', 'one'), rest('q2', 'two'), rest('q3', 'three')] });
    s().eventsSlice.setEvents(
      [
        onClick(runQuery('q1', 'one')),
        onClick(runQuery('q2', 'two')),
        onClick(setVariable('saved', 'yes')),
        onSuccess('q2', runQuery('q3', 'three')),
      ],
      MODULE_ID
    );

    click();
    await settle();

    expect(rows()).toEqual([
      '1 one: running',
      '2 two: notStarted',
      '2.1 three: notStarted',
      '3 Set variable saved: notStarted',
    ]);
  });

  test('a page load lists the on-load queries after the one running', async () => {
    const onLoad = { runOnPageLoad: true };
    boot({ queries: [rest('q1', 'one', onLoad), rest('q2', 'two', onLoad), rest('q3', 'three'), rest('q4', 'four')] });
    s().eventsSlice.setEvents([onSuccess('q2', runQuery('q3', 'three'))], MODULE_ID);
    const trace = s().debugger.startTrace({ kind: 'pageLoad', title: 'Page "Home" opened' }, MODULE_ID);

    s().dataQuery.runOnLoadQueries(MODULE_ID, s().dataQuery.queries.modules[MODULE_ID], trace);
    await settle();

    expect(rows()).toEqual(['1 one: running', '2 two: notStarted', '2.1 three: notStarted']);
  });

  test('a page load lists its On page load actions after the on-load queries', async () => {
    boot({ queries: [rest('q1', 'one', { runOnPageLoad: true }), rest('q2', 'two'), rest('q3', 'three')] });
    const pageEvents = [
      onPage('onPageLoad', runQuery('q2', 'two'), { index: 1 }),
      onPage('onPageLoad', setVariable('ready', 'yes'), { index: 0 }),
      onPage('onPageHide', setVariable('left', 'yes'), { index: 2 }),
    ];
    s().eventsSlice.setEvents([...pageEvents, onSuccess('q2', runQuery('q3', 'three'))], MODULE_ID);
    const trace = s().debugger.startTrace({ kind: 'pageLoad', title: 'Page "Home" opened' }, MODULE_ID);

    s().debugger.planTraceSteps(trace, planPageLoadActions(s(), pageEvents, MODULE_ID));
    s().dataQuery.runOnLoadQueries(MODULE_ID, null, trace);
    await settle();

    expect(rows()).toEqual([
      '1 one: running',
      '2 Set variable ready: notStarted',
      '3 two: notStarted',
      '3.1 three: notStarted',
    ]);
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
