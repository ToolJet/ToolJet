import { AppBuilderTestSession, componentDefinition, seedApp } from '@/test/app-builder';
import { cancelRecording, startRecording, stopRecording } from '@/AppBuilder/QueryPanel/Performance/recorder';

const query = {
  id: 'q1',
  name: 'getOrders',
  kind: 'restapi',
  dataSourceId: 'source1',
  options: { url: 'https://example.test/orders', runOnPageLoad: true },
};
const runFromButton = {
  id: 'handler-1',
  sourceId: 'c1',
  target: 'component',
  event: { eventId: 'onClick', actionId: 'run-query', queryId: 'q1', queryName: 'getOrders' },
};

async function setup({ buildMode = 'visual', queries = [query], routes, time } = {}) {
  const session = new AppBuilderTestSession({
    scenario: {
      surface: 'authenticated-preview',
      capabilities: {
        time,
        network: routes ?? [
          { method: 'post', url: '*/data-queries/q1/run', json: { status: 'ok', data: ['payload'] } },
        ],
      },
    },
  });
  seedApp({ c1: componentDefinition('c1', 'viewOrder', 'Button') });
  await session.store.act((state) => {
    state.setApp({ appId: 'app1', appName: 'Test', homePageId: 'page-1', buildMode });
    state.dataQuery.setQueries(queries, 'canvas');
    state.setQueryMapping('canvas');
  });
  startRecording('interaction', { isCodeMode: buildMode === 'code' });
  return session.store;
}

afterEach(() => cancelRecording());

// Break this catches: a repeated request overwrites the first run or loses its original trigger.
test('PERF-T01 distinguishes automatic, configured and repeated query runs without exposing the response', async () => {
  const store = await setup();
  await store.act((state) => state.dataQuery.runOnLoadQueries('canvas', [query]));
  await store.act((state) => state.eventsSlice.executeActionsForEventId('onClick', [runFromButton], 'view'));
  const { rows } = stopRecording();
  expect(rows).toMatchObject([
    {
      kind: 'query',
      name: 'getOrders',
      entityId: 'q1',
      moduleId: 'canvas',
      trigger: 'Run on page load',
      status: 'success',
    },
    {
      kind: 'query',
      name: 'getOrders',
      trigger: 'viewOrder · On click',
      status: 'success',
      source: { kind: 'event', eventId: 'handler-1', ownerId: 'c1' },
    },
  ]);
  expect(store.read((state) => state.resolvedStore.modules.canvas.exposedValues.queries.q1.data)).toEqual(['payload']);
  expect(JSON.stringify(rows)).not.toMatch(/payload|example\.test/);
});

// Break this catches: a failed query resolves a promise, so generic promise timing would mark it successful.
test('PERF-T02 marks a resolved failure from a React screen without capturing details', async () => {
  const store = await setup({
    buildMode: 'code',
    routes: [
      { method: 'post', url: '*/data-queries/q1/run', json: { status: 'failed', description: 'private details' } },
    ],
  });
  await store.act((state) => state.queryPanel.runQuery('q1', 'getOrders', undefined, 'view'));
  const { rows } = stopRecording();
  expect(rows).toMatchObject([{ kind: 'query', trigger: 'React app', status: 'error' }]);
  expect(JSON.stringify(rows)).not.toContain('private details');
});

// Break this catches: RunJS is counted twice or mislabeled as a remote request.
test('PERF-T03 records a managed script once and preserves its result', async () => {
  const store = await setup({
    queries: [{ id: 'js1', name: 'formatOrders', kind: 'runjs', options: { code: 'return 42' } }],
  });
  await store.act((state) => state.queryPanel.runQuery('js1', 'formatOrders', undefined, 'view'));
  expect(store.read((state) => state.resolvedStore.modules.canvas.exposedValues.queries.js1.data)).toBe(42);
  const { rows } = stopRecording();
  expect(rows).toMatchObject([{ kind: 'js', name: 'formatOrders', entityId: 'js1', status: 'success' }]);
  expect(JSON.stringify(rows)).not.toContain('return 42');
});

// Break this catches: a dependency update masquerades as a manual query preview.
test('PERF-T04 attributes a debounced run to the input that changed and keeps preview collapsed', async () => {
  const options = { ...query.options, runOnDependencyChange: true, url: '{{components.viewOrder.value}}' };
  const store = await setup({ queries: [{ ...query, options }], time: {} });
  await store.act(async (state) => {
    state.registerQueryDependencies('q1', 'getOrders', 'restapi', options, 'canvas');
    state.setExposedValue('c1', 'value', 'hidden-variable-value');
    state.flushImplicitBatchEntries();
    await jest.advanceTimersByTimeAsync(500);
  });
  expect(store.read((state) => state.queryPanel.previewPanelExpanded)).toBe(false);
  const { rows } = stopRecording();
  expect(rows).toMatchObject([{ kind: 'query', trigger: 'Dependency change · viewOrder' }]);
  expect(JSON.stringify(rows)).not.toContain('hidden-variable-value');
});

// Break this catches: a replacement run completes the first row when the same query is in flight twice.
test('PERF-T05 distinguishes overlapping calls when only the latest request is cancelled', async () => {
  const store = await setup();
  await store.act(async (state) => {
    const first = state.queryPanel.runQuery('q1', 'getOrders', undefined, 'view');
    const second = state.queryPanel.runQuery('q1', 'getOrders', undefined, 'view');
    state.queryPanel.abortQuery('q1');
    expect(await Promise.all([first, second])).toMatchObject([{ status: 'ok' }, { status: 'aborted' }]);
  });
  expect(stopRecording().rows).toMatchObject([
    { kind: 'query', status: 'success' },
    { kind: 'query', status: 'cancelled' },
  ]);
});

// Break this catches: measuring at dispatch time counts suppressed, disabled or debounced-away events.
test('PERF-T06 records only the action that actually executed after a debounce', async () => {
  const store = await setup({ time: {} });
  const action = {
    ...runFromButton,
    event: { eventId: 'onPageLoad', actionId: 'set-custom-variable', key: 'region', value: 'north' },
    sourceId: 'page-1',
    target: 'page',
  };
  await store.act(async (state) => {
    const send = (options) => state.eventsSlice.executeAction({ ...action, event: { ...action.event, ...options } });
    send({ disabled: true });
    send({ runOnlyIf: '{{false}}' });
    send({ debounce: 120 });
    send({ debounce: 120 });
    await jest.advanceTimersByTimeAsync(120);
  });
  expect(store.read((state) => state.getVariable('region'))).toBe('north');
  expect(stopRecording().rows).toMatchObject([{ kind: 'event', name: 'Set variable', trigger: 'On page load' }]);
});

// Break this catches: the query name is lost when the trigger is a configured success handler.
test('PERF-T07 links a follow-up event to its source query', async () => {
  const store = await setup();
  await store.act((state) => {
    state.eventsSlice.setEvents([
      {
        id: 'on-success',
        target: 'data_query',
        sourceId: 'q1',
        event: { eventId: 'onDataQuerySuccess', actionId: 'set-custom-variable', key: 'result', value: 'ok' },
      },
    ]);
    return state.queryPanel.runQuery('q1', 'getOrders', undefined, 'view');
  });
  expect(store.read((state) => state.getVariable('result'))).toBe('ok');
  expect(stopRecording().rows).toMatchObject([
    { kind: 'query', status: 'success' },
    { kind: 'event', name: 'Set variable', trigger: 'getOrders · On success', status: 'success' },
  ]);
});

// Break this catches: RunJS flattens a nested call into an untraceable app action or invents a component event.
test('PERF-T08 links a nested query to the script which called it', async () => {
  const script = {
    id: 'js1',
    name: 'openOrder',
    kind: 'runjs',
    options: { code: "return actions.runQuery('getOrders')" },
  };
  const store = await setup({ queries: [query, script] });
  await store.act((state) => state.queryPanel.runQuery('js1', 'openOrder', undefined, 'view'));
  expect(stopRecording().rows).toMatchObject([
    { kind: 'js', name: 'openOrder', status: 'success' },
    { kind: 'query', trigger: 'RunJS · openOrder', status: 'success', parent: 0 },
  ]);
});

// Break this catches: disabled queries and confirmation requests are counted before a query actually starts.
test('PERF-T09 waits for confirmation, preserves the trigger and omits disabled queries', async () => {
  const waiting = { ...query, options: { ...query.options, requestConfirmation: true } };
  const disabled = { ...query, id: 'q2', name: 'disabled', options: { ...query.options, disableQuery: true } };
  const store = await setup({ queries: [waiting, disabled] });
  await store.act((state) => state.dataQuery.runOnLoadQueries('canvas', [waiting, disabled]));
  expect(stopRecording().rows).toEqual([]);
  startRecording('interaction');
  await store.act((state) =>
    state.queryPanel.onQueryConfirmOrCancel(state.dataQuery.queryConfirmationList[0], true, 'view')
  );
  expect(stopRecording().rows).toMatchObject([{ kind: 'query', name: 'getOrders', trigger: 'Run on page load' }]);
});

// Break this catches: a script failure can resolve to an error object without status instead of a rejected promise.
test('PERF-T10 records one failed script with its initiating action', async () => {
  const script = { ...query, kind: 'runjs', options: { code: 'not valid javascript' } };
  const store = await setup({ queries: [script] });
  await store.act((state) => state.eventsSlice.executeActionsForEventId('onClick', [runFromButton], 'view'));
  expect(stopRecording().rows).toMatchObject([
    { kind: 'js', status: 'error', source: { kind: 'event', eventId: 'handler-1', ownerId: 'c1' } },
  ]);
});

// Break this catches: a page variable is misread as a root variable or its actual value is displayed.
test('PERF-T11 shows the page variable name for a dependency without its value', async () => {
  const options = { ...query.options, runOnDependencyChange: true, url: '{{page.variables.selectedRegion}}' };
  const store = await setup({ queries: [{ ...query, options }], time: {} });
  await store.act(async (state) => {
    state.registerQueryDependencies('q1', 'getOrders', 'restapi', options, 'canvas');
    state.setPageVariable('selectedRegion', 'sensitive-value');
    await jest.advanceTimersByTimeAsync(500);
  });
  const { rows } = stopRecording();
  expect(rows).toMatchObject([{ kind: 'query', trigger: 'Dependency change · page.variables.selectedRegion' }]);
  expect(JSON.stringify(rows)).not.toContain('sensitive-value');
});

// Break this catches: a resolved error starts a new unrelated handler or gets counted twice.
test('PERF-T12 a failed execution owns its failure handler, without capturing errors or values', async () => {
  const store = await setup({
    routes: [
      { method: 'post', url: '*/data-queries/q1/run', json: { status: 'failed', description: 'private reason' } },
    ],
  });
  await store.act((state) => {
    state.eventsSlice.setEvents([
      {
        id: 'failure',
        target: 'data_query',
        sourceId: 'q1',
        event: { eventId: 'onDataQueryFailure', actionId: 'set-page-variable', key: 'failed', value: 'private value' },
      },
    ]);
    return state.eventsSlice.executeActionsForEventId('onClick', [runFromButton], 'view');
  });
  const { rows } = stopRecording();
  expect(rows).toMatchObject([
    { kind: 'query', status: 'error', trigger: 'viewOrder · On click' },
    {
      kind: 'event',
      actionId: 'set-page-variable',
      trigger: 'getOrders · On failure',
      parent: rows[0]?.id,
      source: { kind: 'event', eventId: 'failure', ownerId: 'q1' },
    },
  ]);
  expect(JSON.stringify(rows)).not.toMatch(/private reason|private value/);
});

// Break this catches: reused row numbers attach an old confirmation to an unrelated run.
test('PERF-T13 approval in another recording keeps the trigger without stale row links', async () => {
  const waiting = { ...query, options: { ...query.options, requestConfirmation: true } };
  const store = await setup({ queries: [waiting] });
  await store.act((state) => state.eventsSlice.executeActionsForEventId('onClick', [runFromButton], 'view'));
  expect(stopRecording().rows).toEqual([]);
  startRecording('interaction');
  await store.act((state) =>
    state.queryPanel.onQueryConfirmOrCancel(state.dataQuery.queryConfirmationList[0], true, 'view')
  );
  const { rows } = stopRecording();
  expect(rows).toMatchObject([{ kind: 'query', trigger: 'viewOrder · On click', status: 'success' }]);
  expect(rows[0].parent).toBeUndefined();
  expect(rows[0].dispatch).toBeUndefined();
});

// Break this catches: replacing the wrapper loses the query run that dispatched a nested query.
test('PERF-T14 the success handler starts one child query linked to the exact parent', async () => {
  const child = { id: 'script', name: 'formatOrders', kind: 'runjs', options: { code: 'return 42' } };
  const store = await setup({ queries: [query, child] });
  await store.act((state) => {
    state.eventsSlice.setEvents([
      {
        id: 'after-load',
        sourceId: query.id,
        target: 'data_query',
        event: { eventId: 'onDataQuerySuccess', actionId: 'run-query', queryId: child.id, queryName: child.name },
      },
    ]);
    return state.eventsSlice.executeActionsForEventId('onClick', [runFromButton], 'view');
  });
  expect(stopRecording().rows).toMatchObject([
    { kind: 'query', name: 'getOrders', status: 'success' },
    { kind: 'js', name: 'formatOrders', parent: 0, source: { eventId: 'after-load', ownerId: 'q1' } },
  ]);
});

// Break this catches: a refresh alias emits both a timed action and the query that it invokes.
test('PERF-T15 refresh aliases keep their source and produce one query execution', async () => {
  const store = await setup();
  const action = { ...runFromButton, event: { ...runFromButton.event, actionId: 'refresh-query-cache' } };
  await store.act((state) => state.eventsSlice.executeActionsForEventId('onClick', [action], 'view'));
  expect(stopRecording().rows).toMatchObject([
    { kind: 'query', status: 'success', trigger: 'viewOrder · On click', source: { eventId: 'handler-1' } },
  ]);
});

// Break this catches: approving a queued query invokes the original caller's callbacks even with profiling off.
test.each([
  ['success', { status: 'ok', data: ['orders'] }],
  ['failure', { status: 'failed', description: 'Orders unavailable' }],
])('PERF-T16 confirmation updates query state without replaying the %s callback', async (outcome, json) => {
  const waiting = { ...query, options: { ...query.options, requestConfirmation: true } };
  const store = await setup({ queries: [waiting], routes: [{ method: 'post', url: '*/data-queries/q1/run', json }] });
  cancelRecording();
  const callbacks = { onSuccess: jest.fn(), onFailure: jest.fn() };
  await store.act((state) =>
    state.queryPanel.runQuery(
      'q1',
      'getOrders',
      undefined,
      'view',
      {},
      undefined,
      undefined,
      false,
      false,
      'canvas',
      callbacks
    )
  );
  await store.act((state) => state.queryPanel.onQueryConfirmOrCancel(state.dataQuery.queryConfirmationList[0], true));

  const result = store.read((state) => state.resolvedStore.modules.canvas.exposedValues.queries.q1);
  if (outcome === 'success') expect(result.data).toEqual(['orders']);
  else expect(result.error).toMatchObject({ description: 'Orders unavailable' });
  expect(callbacks.onSuccess).not.toHaveBeenCalled();
  expect(callbacks.onFailure).not.toHaveBeenCalled();
});
