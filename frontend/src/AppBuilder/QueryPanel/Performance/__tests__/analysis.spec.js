import { analyze } from '../analysis';
import { cancelRecording, startActivity, startDispatch, startRecording, stopRecording } from '../recorder';
import { recordEventAction } from '../runtime';

let time;
beforeEach(() => {
  time = 0;
  jest.spyOn(performance, 'now').mockImplementation(() => time);
  window.PerformanceObserver = undefined;
});
afterEach(() => {
  cancelRecording();
  jest.restoreAllMocks();
});

const state = {
  modules: { canvas: { queryIdNameMapping: { q1: 'getReturnHubs' }, pages: [], currentPageIndex: 0 } },
};
const get = () => state;

// The Returns network shape: one REST GET whose success handler sets 25 variables feeding 250 Text cells.
function recordReturnsNetwork({ dynamicKey = false } = {}) {
  startRecording('interaction');
  time = 10;
  const run = startActivity({ kind: 'query', name: 'getReturnHubs', entityId: 'q1', moduleId: 'canvas' });
  time = 90;
  run();
  const dispatch = startDispatch(run.ref);
  for (let i = 1; i <= 25; i++) {
    const key = dynamicKey ? '{{"hub" + 1}}' : `returnHub${String(i).padStart(2, '0')}`;
    const event = { actionId: 'set-custom-variable', eventId: 'onDataQuerySuccess', key, value: '{{secret}}' };
    recordEventAction(get, 'canvas', { id: `e${i}`, sourceId: 'q1', event }, dispatch, () => {
      time += 1;
    });
  }
  time = 1500;
  return stopRecording();
}

// Break this catches: 25 identical rows, lost run linkage, or setter names from resolved values.
test('PA-01 groups 25 sequential setters under the query run that dispatched them', () => {
  const recording = recordReturnsNetwork();
  const analysis = analyze(recording);
  const groups = analysis.items.filter((item) => item.type === 'actions');
  expect(groups).toHaveLength(1);
  expect(groups[0].rows).toHaveLength(25);
  expect(groups[0].parent).toBe(recording.rows.find((row) => row.name === 'getReturnHubs').id);
  expect(groups[0].rows.map((row) => row.detail)).toContain('returnHub25');
  expect(analysis.findings.map((f) => f.id.split(':')[0])).toEqual(['setters']);
  expect(analysis.findings[0].title).toBe('getReturnHubs · On success set 25 variables in sequence');
  expect(JSON.stringify(recording)).not.toContain('secret');
});

// Break this catches: keeping a configured key that was resolved at run time.
test('PA-02 drops dynamic variable names', () => {
  const recording = recordReturnsNetwork({ dynamicKey: true });
  expect(recording.rows.filter((row) => row.kind === 'event').every((row) => row.detail === undefined)).toBe(true);
  expect(JSON.stringify(recording)).not.toContain('hub');
});

// Break this catches: idle sessions paying for dispatch bookkeeping.
test('PA-03 dispatch tagging is inert without a recording', () => {
  expect(startDispatch()).toBeNull();
  const run = jest.fn(() => 'done');
  expect(recordEventAction(get, 'canvas', { event: { actionId: 'show-alert', eventId: 'onClick' } }, {}, run)).toBe(
    'done'
  );
  expect(run).toHaveBeenCalledWith();
});

// Break this catches: dropping browser tasks from the summary or turning them into suggestions.
test('PA-04 retains the freeze metric without generating a freeze suggestion', () => {
  const result = analyze({
    type: 'load',
    longTasksSupported: true,
    rows: [{ id: 0, kind: 'busy', start: 0, duration: 1100 }],
  });
  expect(result.findings).toEqual([]);
  expect(result.metrics.map((metric) => metric.value)).toEqual(['Unavailable', '1.1 s', '0']);
});

// Break this catches: slow async runs missed without long tasks, or unfinished timers counted as slow.
test('PA-05 reports the slowest completed run per query starting at one second', () => {
  const query = { kind: 'query', name: 'orders', entityId: 'orders', status: 'success', start: 0 };
  const rows = [
    { ...query, id: 0, duration: 999 },
    { ...query, id: 1, duration: 1000 },
    { ...query, id: 2, duration: 2500, status: 'pending' },
    { ...query, id: 3, duration: 3500, status: 'cancelled' },
    { ...query, id: 4, duration: 1600, name: 'format', entityId: 'format', kind: 'js' },
  ];
  const result = analyze({ type: 'interaction', rows });
  const slow = result.findings.filter((finding) => finding.id.startsWith('slow:'));
  expect(slow.map((finding) => finding.title)).toEqual(['RunJS format took 1.6 s', 'Query orders took 1 s']);
  expect(slow[1].target).toBe(result.byRowId.get(1).key);
  expect(result.findings[0].title).toBe('orders ran 4 times during this interaction');
  expect(analyze({ type: 'load', rows: [rows[0]] }).findings).toEqual([]);
});

// Break this catches: changing a display label silently disables the sequential setter finding.
test('PA-06 identifies setters by action ID even when the label changes', () => {
  const recording = recordReturnsNetwork();
  for (const row of recording.rows) if (row.kind === 'event') row.name = 'Assign';
  expect(analyze(recording).findings[0]?.title).toContain('25 variables in sequence');
});

// Break this catches: treating the cutoff time of a pending request as its completion time.
test('PA-07 reports unfinished startup queries when a recording stops during a request', () => {
  const recording = {
    type: 'load',
    display: 100,
    duration: 700,
    endedBy: 'stop',
    pending: 1,
    rows: [
      { id: 1, kind: 'query', name: 'orders', start: 0, duration: 200, status: 'success' },
      { id: 2, kind: 'query', name: 'stock', start: 50, duration: 650, status: 'pending' },
    ],
  };
  expect(analyze(recording).metrics.find((metric) => metric.id === 'display').note).toBe(
    '1 query still pending at stop'
  );
});

// Break this catches: alphabetical ties, browser tasks at the bottom and groups spanning intervening calls.
test('PA-08 keeps capture order for ties and splits interrupted dispatches', () => {
  const event = { kind: 'event', dispatch: 1, name: 'Set variable', duration: 1 };
  const js = { kind: 'js', entityId: 'q', name: 'report', duration: 2 };
  const rows = [
    { ...event, id: 0, start: 10 },
    { ...js, id: 1, start: 10 },
    { ...event, id: 2, start: 10 },
    { ...js, id: 3, start: 80 },
    { kind: 'busy', id: 4, start: 15, duration: 55 },
  ];
  const { items, byRowId } = analyze({ type: 'interaction', rows });
  expect(items).toEqual([0, 1, 2, 4, 3].map((id) => byRowId.get(id)));
  expect(new Set(items.map((item) => item.key)).size).toBe(5);
});
