// Live (streaming) queries in the store. Real store; only openQueryStream is replaced, so the test drives the
// stream's frames directly through the callbacks the store hands it.
jest.mock('@tooljet/plugins/client', () => ({
  allManifests: {},
  allSvgs: {},
  allOperations: { Kafka: { streamingOperations: ['subscribe'], properties: {} } },
}));
jest.mock('@/AppBuilder/_utils/queryStreamClient', () => ({ openQueryStream: jest.fn() }));
import useStore from '@/AppBuilder/_stores/store';
import { seedApp } from '@/test/app-builder';
import { dataqueryService } from '@/_services';
import { openQueryStream } from '@/AppBuilder/_utils/queryStreamClient';
import { closeAllQueryStreams, getStreamState } from '@/AppBuilder/_utils/queryStreams';
import { clearAllPeriodicTimers } from '@/AppBuilder/_stores/slices/componentsSlice';
import { toast } from 'react-hot-toast';

const state = () => useStore.getState();

const query = { id: 'q1', name: 'events', kind: 'kafka', options: { operation: 'subscribe', topic: 'orders' } };

let callbacks;
let close;
beforeEach(() => {
  seedApp({});
  state().setApp({ appId: 'app-1', appName: 'Test app', homePageId: 'page-1', environmentId: 'env-1' });
  useStore.setState((s) => {
    s.currentVersionId = 'version-1';
  });
  state().dataQuery.setQueries([query], 'canvas');
  state().setQueryMapping('canvas');
  close = jest.fn();
  openQueryStream.mockImplementation((args) => {
    callbacks = args;
    return { close };
  });
});
afterEach(() => {
  closeAllQueryStreams({ forgetState: true });
  window.history.pushState({}, '', '/');
  jest.restoreAllMocks();
  jest.clearAllMocks();
});

// Store state is frozen (immer), so actions are stubbed by replacing them through setState, not jest.spyOn.
function stub() {
  const onEvent = jest.fn(() => Promise.resolve());
  const runTransformation = jest.fn(async (data) => data);
  useStore.setState({
    eventsSlice: { ...state().eventsSlice, onEvent },
    queryPanel: { ...state().queryPanel, runTransformation },
  });
  return { onEvent, runTransformation };
}

const queryState = () => state().resolvedStore.modules.canvas.exposedValues.queries?.q1;

function start(extra = {}) {
  const tools = stub();
  const result = state().queryPanel.startQueryStream({
    query,
    queryId: 'q1',
    options: { topic: 'orders' },
    mode: 'view',
    moduleId: 'canvas',
    shouldSetPreviewData: false,
    ...extra,
  });
  return { ...tools, result };
}

const eventCount = (onEvent, name) => onEvent.mock.calls.filter((c) => c[0] === name).length;

describe('streaming queries in the store', () => {
  it('opens, fires success once, appends batches into a trimmed buffer and fires onMessage per batch', async () => {
    state().setCurrentMode('edit');
    const { onEvent, result } = start();
    await expect(result).resolves.toEqual({ status: 'ok', data: [] });
    expect(openQueryStream).toHaveBeenCalledWith(
      expect.objectContaining({
        url: expect.stringContaining('/data-queries/q1/versions/version-1/stream/env-1?mode=edit'),
        body: expect.objectContaining({ resolvedOptions: { topic: 'orders' } }),
      })
    );
    expect(queryState()).toMatchObject({ isLoading: true, isStreaming: true, streamStatus: 'connecting' });
    callbacks.onStatus('connecting');
    callbacks.onOpen({ maxBufferSize: 3 });
    expect(queryState()).toMatchObject({ isLoading: false, isStreaming: true, streamStatus: 'open', data: [] });
    await callbacks.onMessages([{ v: 1 }, { v: 2 }], 0);
    await callbacks.onMessages([{ v: 3 }, { v: 4 }], 5);
    expect(queryState()).toMatchObject({
      data: [{ v: 2 }, { v: 3 }, { v: 4 }],
      rawData: [{ v: 3 }, { v: 4 }],
      droppedCount: 5,
    });
    expect(eventCount(onEvent, 'onDataQuerySuccess')).toBe(1);
    expect(eventCount(onEvent, 'onMessage')).toBe(2);
    callbacks.onOpen({ maxBufferSize: 3 }); // a reconnect: no second success event
    expect(eventCount(onEvent, 'onDataQuerySuccess')).toBe(1);
  });

  it('applies batches in order through an async transformation, transforming each batch only', async () => {
    const transformed = {
      ...query,
      options: {
        ...query.options,
        enableTransformation: true,
        transformationLanguage: 'javascript',
        transformations: { javascript: 'return data' },
      },
    };
    const { runTransformation } = start({ query: transformed });
    runTransformation.mockImplementation(
      (batch) =>
        new Promise((r) => setTimeout(() => r(batch.map((m) => ({ ...m, t: true }))), batch[0].v === 1 ? 5 : 0))
    );
    callbacks.onOpen({ maxBufferSize: 10 });
    const first = callbacks.onMessages([{ v: 1 }], 0);
    const second = callbacks.onMessages([{ v: 2 }], 0);
    await Promise.all([first, second]);
    expect(runTransformation.mock.calls.map((c) => c[0])).toEqual([[{ v: 1 }], [{ v: 2 }]]);
    expect(queryState().data).toEqual([
      { v: 1, t: true },
      { v: 2, t: true },
    ]);
  });

  it('marks the query failed and fires onDataQueryFailure on a terminal error', () => {
    const { onEvent } = start();
    callbacks.onStatus('error');
    callbacks.onError({ code: 'TOPIC_NOT_FOUND', message: 'Topic not found' });
    expect(queryState()).toMatchObject({
      isLoading: false,
      isStreaming: false,
      streamStatus: 'error',
      error: expect.objectContaining({ code: 'TOPIC_NOT_FOUND' }),
    });
    expect(eventCount(onEvent, 'onDataQueryFailure')).toBe(1);
    expect(state().debugger.logs.some((log) => log.key === 'events' && log.message === 'Topic not found')).toBe(true);
  });

  it('shows a refused (403) live query as an error toast in the viewer, like a restricted run', () => {
    const toastError = jest.spyOn(toast, 'error');
    start();
    callbacks.onStatus('error');
    callbacks.onError({ status: 403, message: 'You do not have permission to run queries on this data source' });
    expect(toastError).toHaveBeenCalledWith('You do not have permission to run queries on this data source');
  });

  it('does not toast other live query failures in the viewer', () => {
    const toastError = jest.spyOn(toast, 'error');
    start();
    callbacks.onStatus('error');
    callbacks.onError({ code: 'TOPIC_NOT_FOUND', message: 'Topic not found' });
    expect(toastError).not.toHaveBeenCalled();
  });

  it('abortQuery closes the stream but keeps state; resetQuery forgets it; run restarts with the same state', () => {
    start();
    callbacks.onOpen({ maxBufferSize: 10 });
    getStreamState('canvas', 'q1').offsets[0] = 7;
    expect(state().queryPanel.abortQuery('q1', 'canvas')).toBe(true);
    expect(close).toHaveBeenCalled();
    expect(getStreamState('canvas', 'q1').offsets).toEqual({ 0: 7 });
    expect(queryState()).toMatchObject({ isLoading: false, isStreaming: false, streamStatus: 'closed' });

    start(); // restart resumes from the same offsets object
    expect(openQueryStream.mock.calls[1][0].offsets).toBe(getStreamState('canvas', 'q1').offsets);
    state().queryPanel.resetQuery('q1', 'canvas');
    expect(close).toHaveBeenCalledTimes(2);
    expect(getStreamState('canvas', 'q1').offsets).toEqual({});
    expect(queryState()).toMatchObject({
      isStreaming: false,
      streamStatus: 'closed',
      droppedCount: 0,
      data: [],
    });
  });

  it('a re-run closes the open stream before marking the new one connecting', () => {
    start();
    callbacks.onOpen({ maxBufferSize: 10 });
    start();
    expect(close).toHaveBeenCalledTimes(1);
    // The old stream's onClosed ran first, so the last write is the new stream's 'connecting'.
    expect(queryState()).toMatchObject({ isLoading: true, isStreaming: true, streamStatus: 'connecting' });
  });

  it('sends preview for editor preview streams and fills the preview panel', async () => {
    start({ preview: true, shouldSetPreviewData: true });
    expect(openQueryStream.mock.calls[0][0].body.preview).toBe(true);
    expect(openQueryStream.mock.calls[0][0].body.options).toEqual(query.options);
    callbacks.onOpen({ maxBufferSize: 10 });
    await callbacks.onMessages([{ v: 1 }], 0);
    expect(state().queryPanel.queryPreviewData).toEqual([{ v: 1 }]);
  });

  it('sends the authored options on the first connect only, so a reconnect cannot overwrite later edits', () => {
    start({ shouldSetPreviewData: true });
    const args = openQueryStream.mock.calls[0][0];
    expect(args.body).toEqual({ resolvedOptions: { topic: 'orders' }, options: query.options });
    expect(args.reconnectBody).toEqual({ resolvedOptions: { topic: 'orders' } });
  });

  it('a preview stops at the preview max duration: status ended, not loading, not an error', async () => {
    const { onEvent } = start({ preview: true, shouldSetPreviewData: true });
    expect(openQueryStream.mock.calls[0][0].stopOnMaxDuration).toBe(true);
    callbacks.onOpen({ maxBufferSize: 10 });
    await callbacks.onMessages([{ v: 1 }], 0);
    callbacks.onStatus('ended');
    expect(queryState()).toMatchObject({
      isLoading: false,
      isStreaming: false,
      streamStatus: 'ended',
      data: [{ v: 1 }],
    });
    expect(state().queryPanel.previewLoading).toBe(false);
    expect(eventCount(onEvent, 'onDataQueryFailure')).toBe(0);
    // No longer registered: aborting afterwards finds nothing to close.
    expect(state().queryPanel.abortQuery('q1', 'canvas')).toBe(false);
  });

  it('an app run keeps reconnecting after the max duration', () => {
    start();
    expect(openQueryStream.mock.calls[0][0].stopOnMaxDuration).toBe(false);
  });

  it('runQuery streams a streaming query instead of sending a run request', async () => {
    const run = jest.spyOn(dataqueryService, 'run');
    const result = await state().queryPanel.runQuery('q1', 'events', undefined, 'edit');
    expect(result).toEqual({ status: 'ok', data: [] });
    expect(run).not.toHaveBeenCalled();
    expect(openQueryStream).toHaveBeenCalledTimes(1);
    expect(openQueryStream.mock.calls[0][0].body.preview).toBeUndefined();
  });

  it('previewQuery streams with preview on', async () => {
    const preview = jest.spyOn(dataqueryService, 'preview');
    await state().queryPanel.previewQuery(query, false, {}, 'canvas');
    expect(preview).not.toHaveBeenCalled();
    expect(openQueryStream.mock.calls[0][0].body.preview).toBe(true);
  });

  it('does not stream while rendering an app history snapshot', async () => {
    window.history.pushState({}, '', '/applications/app-1?snapshot=snap-1');
    const run = jest.spyOn(dataqueryService, 'run');
    const result = await state().queryPanel.runQuery('q1', 'events', undefined, 'edit');
    expect(openQueryStream).not.toHaveBeenCalled();
    expect(run).not.toHaveBeenCalled();
    expect(result).toMatchObject({ status: 'failed' });
    expect(queryState()).toMatchObject({
      isLoading: false,
      isStreaming: false,
      error: expect.objectContaining({ message: expect.stringContaining('snapshot') }),
    });
  });

  it('a pending-save preview of a live query does not leave the preview header running', async () => {
    useStore.setState((st) => {
      st.dataQuery.queryUpdates = { q1: Promise.resolve() };
    });
    const pending = state().queryPanel.previewQuery(query, false, {}, 'canvas');
    expect(state().queryPanel.isPreviewQueryLoading).toBe(true);
    useStore.setState((st) => {
      st.dataQuery.queryUpdates = {};
    });
    await pending;
    expect(openQueryStream).toHaveBeenCalledTimes(1);
    expect(state().queryPanel.isPreviewQueryLoading).toBe(false);
  });

  it("passes the run's resolved parameters to each batch's transformation", async () => {
    const withParams = {
      ...query,
      options: {
        ...query.options,
        parameters: [{ name: 'x', defaultValue: 'fallback' }],
        enableTransformation: true,
        transformationLanguage: 'javascript',
        transformations: { javascript: 'return data' },
      },
    };
    state().dataQuery.setQueries([withParams], 'canvas');
    const { runTransformation } = stub();
    await state().queryPanel.runQuery('q1', 'events', undefined, 'edit', { x: 42 });
    callbacks.onOpen({ maxBufferSize: 10 });
    await callbacks.onMessages([{ v: 1 }], 0);
    expect(runTransformation.mock.calls[0][6]).toEqual({ x: 42 });

    await state().queryPanel.runQuery('q1', 'events', undefined, 'edit');
    callbacks.onOpen({ maxBufferSize: 10 });
    await callbacks.onMessages([{ v: 2 }], 0);
    expect(runTransformation.mock.calls[1][6]).toEqual({ x: 'fallback' });
  });

  it('"Run periodically" does not re-run a live query (no reopen, no second success event)', async () => {
    jest.useFakeTimers();
    try {
      state().dataQuery.setQueries(
        [{ ...query, options: { ...query.options, runPeriodically: true, queryRunInterval: 1000 } }],
        'canvas'
      );
      const { onEvent } = stub();
      await state().queryPanel.runQuery('q1', 'events', undefined, 'edit');
      callbacks.onOpen({ maxBufferSize: 10 });
      jest.advanceTimersByTime(5000);
      expect(openQueryStream).toHaveBeenCalledTimes(1);
      expect(close).not.toHaveBeenCalled();
      expect(eventCount(onEvent, 'onDataQuerySuccess')).toBe(1);
    } finally {
      clearAllPeriodicTimers();
      jest.useRealTimers();
    }
  });

  // QUERY_STREAM_MAX_BUFFER_SIZE=0 is accepted by the server; slice(-0) would keep everything.
  it('a buffer size of 0 keeps no messages in data but still exposes each batch', async () => {
    const { onEvent } = start();
    callbacks.onOpen({ maxBufferSize: 0 });
    await callbacks.onMessages([{ v: 1 }, { v: 2 }], 0);
    expect(queryState()).toMatchObject({ data: [], rawData: [{ v: 1 }, { v: 2 }] });
    expect(eventCount(onEvent, 'onMessage')).toBe(1);
  });

  it("fires each batch's onMessage with the query's events as they are now, not as they were at start", async () => {
    const setEvents = (events) =>
      useStore.setState((s) => {
        s.eventsSlice.module.canvas = { ...s.eventsSlice.module.canvas, events };
      });
    const edited = { id: 'e1', target: 'data_query', sourceId: 'q1', event: { eventId: 'onMessage', enabled: false } };
    const { onEvent } = start();
    setEvents([{ id: 'e1', target: 'data_query', sourceId: 'q1', event: { eventId: 'onMessage' } }]);
    callbacks.onOpen({ maxBufferSize: 10 });
    setEvents([edited, { id: 'e2', target: 'data_query', sourceId: 'other', event: { eventId: 'onMessage' } }]);
    await callbacks.onMessages([{ v: 1 }], 0);
    expect(onEvent.mock.calls.find((c) => c[0] === 'onMessage')[1]).toEqual([edited]);
  });

  it('deleting a query closes its open stream', async () => {
    jest.spyOn(dataqueryService, 'del').mockResolvedValue({});
    start();
    state().dataQuery.deleteDataQueries('q1', 'canvas');
    expect(close).toHaveBeenCalledTimes(1);
  });
});
