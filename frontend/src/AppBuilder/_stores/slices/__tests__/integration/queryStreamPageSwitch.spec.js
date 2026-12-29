// Live queries across a page switch. Real store and stream registry; only openQueryStream is replaced.
jest.mock('@tooljet/plugins/client', () => ({
  allManifests: {},
  allSvgs: {},
  allOperations: { Kafka: { streamingOperations: ['subscribe'], properties: {} } },
}));
jest.mock('@/AppBuilder/_utils/queryStreamClient', () => ({ openQueryStream: jest.fn() }));
import useStore from '@/AppBuilder/_stores/store';
import { openQueryStream } from '@/AppBuilder/_utils/queryStreamClient';
import { closeAllQueryStreams, getStreamState } from '@/AppBuilder/_utils/queryStreams';

const state = () => useStore.getState();

const live = (id, options = {}) => ({
  id,
  name: id,
  kind: 'kafka',
  data_source_id: 'kafka-source',
  options: { operation: 'subscribe', topic: 'orders', ...options },
});

const QUERIES = [
  live('onload', { runOnPageLoad: true }),
  live('onload2', { runOnPageLoad: true }),
  live('manual'),
  { id: 'rest', name: 'rest', kind: 'restapi', options: { runOnPageLoad: true } },
];

let streams;
let onEvent;
let runQuery;

beforeEach(() => {
  state().setPages(
    [
      { id: 'page-a', handle: 'a', name: 'A', components: {} },
      { id: 'page-b', handle: 'b', name: 'B', components: {} },
    ],
    'canvas'
  );
  state().setCurrentPageId('page-a', 'canvas');
  state().setComponentNameIdMapping('canvas');
  state().initDependencyGraph('canvas');
  state().setApp({ appId: 'app-1', appName: 'Test app', homePageId: 'page-a', slug: 'app', environmentId: 'env-1' });
  useStore.setState((s) => {
    s.currentVersionId = 'version-1';
  });
  state().dataQuery.setQueries(QUERIES, 'canvas');
  state().setQueryMapping('canvas');

  streams = [];
  openQueryStream.mockImplementation((args) => {
    const stream = { ...args, close: jest.fn() };
    streams.push(stream);
    return stream;
  });
  onEvent = jest.fn(() => Promise.resolve());
  useStore.setState({ eventsSlice: { ...state().eventsSlice, onEvent } });
});

afterEach(() => {
  while (state().isExposedValueBatching()) state().flushExposedValueBatch();
  closeAllQueryStreams({ forgetState: true });
  window.history.pushState({}, '', '/');
  jest.clearAllMocks();
});

const queryState = (id) => state().resolvedStore.modules.canvas.exposedValues.queries?.[id];
const eventCount = (name) => onEvent.mock.calls.filter((c) => c[0] === name).length;

// doSwitch has two macrotask hops; three leaves headroom (see pageSwitch.spec.js).
async function switchTo(pageId) {
  state().switchPage(pageId, pageId, [], 'canvas');
  for (let i = 0; i < 3; i++) await new Promise((resolve) => setTimeout(resolve, 0));
}

const run = (id) =>
  state().queryPanel.startQueryStream({
    query: QUERIES.find((q) => q.id === id),
    queryId: id,
    options: {},
    mode: 'view',
    moduleId: 'canvas',
    queryEvents: [],
  });

const runQuerySpy = () => {
  runQuery = jest.fn(state().queryPanel.runQuery);
  useStore.setState({ queryPanel: { ...state().queryPanel, runQuery } });
};

describe('page switch and live queries', () => {
  it("closes the module's streams and keeps their buffer and offsets", async () => {
    await run('manual');
    streams[0].onOpen({ maxBufferSize: 10 });
    streams[0].offsets[0] = '7';
    await streams[0].onMessages([{ v: 1 }], 0);

    await switchTo('page-b');

    expect(streams[0].close).toHaveBeenCalled();
    expect(queryState('manual')).toMatchObject({ isStreaming: false, streamStatus: 'closed', data: [{ v: 1 }] });
    expect(getStreamState('canvas', 'manual')).toMatchObject({ buffer: [{ v: 1 }], offsets: { 0: '7' } });
  });

  it('resumes only run-on-page-load live queries, from saved offsets, without re-firing load events', async () => {
    runQuery = jest.fn(state().queryPanel.runQuery);
    useStore.setState({ queryPanel: { ...state().queryPanel, runQuery } });
    await run('onload');
    streams[0].onOpen({ maxBufferSize: 10 });
    streams[0].offsets[0] = '7';
    await streams[0].onMessages([{ v: 1 }], 0);
    await switchTo('page-b');
    onEvent.mockClear();

    await state().dataQuery.resumeLiveQueries('canvas');

    expect(runQuery.mock.calls.map((call) => call[0])).toEqual(['onload']);
    expect(streams).toHaveLength(2);
    expect(streams[1].offsets).toEqual({ 0: '7' });
    streams[1].onOpen({ maxBufferSize: 10 });
    expect(queryState('onload')).toMatchObject({ streamStatus: 'open', data: [{ v: 1 }] });
    // An on-success / on-failure action that switches page would otherwise loop: switch, resume, event, switch.
    expect(eventCount('onDataQuerySuccess')).toBe(0);
    await streams[1].onMessages([{ v: 2 }], 0);
    expect(eventCount('onMessage')).toBe(1);
    streams[1].onStatus('error');
    streams[1].onError({ message: 'gone' });
    expect(queryState('onload')).toMatchObject({ streamStatus: 'error' });
    expect(eventCount('onDataQueryFailure')).toBe(0);
  });

  it('resumes only the run-on-page-load live queries whose stream was running at the switch', async () => {
    runQuerySpy();
    await run('onload');
    await run('onload2');
    // onload2 already failed before the switch: its stream is no longer open, so the switch must not revive it.
    streams[1].onStatus('error');
    streams[1].onError({ message: 'Topic not found' });
    await switchTo('page-b');

    await state().dataQuery.resumeLiveQueries('canvas');

    expect(runQuery.mock.calls.map((call) => call[0])).toEqual(['onload']);
  });

  it('resumes nothing when no live query was streaming at the switch', async () => {
    runQuerySpy();
    await switchTo('page-b');
    await state().dataQuery.resumeLiveQueries('canvas');
    expect(runQuery).not.toHaveBeenCalled();
  });
});
