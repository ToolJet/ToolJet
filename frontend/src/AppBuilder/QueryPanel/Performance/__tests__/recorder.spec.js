import {
  startRecording,
  stopRecording,
  cancelRecording,
  startActivity,
  markDisplay,
  isRecording,
  isSettled,
  startDispatch,
} from '../recorder';

let time;
const original = window.PerformanceObserver;
beforeEach(() => {
  time = 100;
  jest.spyOn(performance, 'now').mockImplementation(() => time);
  window.PerformanceObserver = undefined;
});
afterEach(() => {
  cancelRecording?.();
  jest.restoreAllMocks();
  window.PerformanceObserver = original;
});

// Break this catches: retaining arbitrary query parameters or assigning a late result to a new run.
test('PF-01 measures overlapping executions independently and isolates late completions', () => {
  expect(isRecording?.()).toBe(false);
  const ignored = startActivity({ kind: 'query', name: 'ignored' });
  startRecording('interaction');
  const end = startActivity({ kind: 'query', name: 'list', entityId: 'q1', trigger: 'On click', payload: 'private' });
  time = 200;
  const late = startActivity({ kind: 'query', name: 'list', entityId: 'q1' });
  ignored();
  time = 300;
  end('error');
  end();
  time = 400;
  const result = stopRecording();
  expect(result.duration).toBe(300);
  expect(result.rows).toHaveLength(2);
  expect(result.rows[0]).toMatchObject({ start: 0, duration: 200, status: 'error', trigger: 'On click' });
  expect(result.rows[1]).toMatchObject({ start: 100, duration: 200, status: 'pending' });
  expect(JSON.stringify(result)).not.toContain('private');
  startRecording('load');
  late();
  expect(stopRecording().rows).toEqual([]);
  expect(result.rows[1].status).toBe('pending');
});

// Break this catches: resetting the display marker on subsequent canvas layouts.
test('PF-02 marks first display once from navigation', () => {
  startRecording('load', { fromNavigation: true });
  time = 260;
  markDisplay();
  time = 400;
  markDisplay();
  const recording = stopRecording();
  expect(recording.display).toBe(260);
  expect(recording.rows.filter((r) => r.kind === 'screen')).toMatchObject([{ start: 260, duration: 0 }]);
  expect(recording.rows.some((r) => r.kind === 'render')).toBe(false);
  expect(recording.longTasksSupported).toBe(false);
});

// Break this catches: leaking earlier tasks, observer metadata, or missing queued entries on stop.
test('PF-03 includes only observed blocking in the capture window and disconnects', () => {
  const disconnect = jest.fn();
  window.PerformanceObserver = class {
    static supportedEntryTypes = ['longtask'];
    observe() {}
    disconnect = disconnect;
    takeRecords() {
      return [
        { startTime: 1, duration: 50 },
        { startTime: 110, duration: 120, name: 'private' },
      ];
    }
  };
  expect(startRecording).toBeDefined();
  startRecording('interaction');
  time = 250;
  const result = stopRecording();
  expect(result.longTasksSupported).toBe(true);
  expect(result.rows).toHaveLength(1);
  expect(result.rows[0]).toMatchObject({ kind: 'busy', start: 10, duration: 120 });
  expect(JSON.stringify(result)).not.toContain('private');
  expect(disconnect).toHaveBeenCalledTimes(1);
});

// Break this catches: auto-finishing a load before the user can see the page or a pending query completes.
test('PF-04 settles only after display, pending work and the quiet interval', () => {
  expect(startRecording).toBeDefined();
  startRecording('load');
  time = 3000;
  expect(isSettled()).toBe(false);
  markDisplay();
  const end = startActivity({ kind: 'query', name: 'load' });
  time = 6000;
  expect(isSettled()).toBe(false);
  end();
  expect(isSettled()).toBe(false);
  time = 8000;
  expect(isSettled()).toBe(true);
});

// Break this catches: unbounded tracking during an event storm and stale data after cancel.
test('PF-05 bounds activities and discards a cancelled session', () => {
  expect(startRecording).toBeDefined();
  startRecording('interaction');
  for (let i = 0; i < 1500; i++) startActivity({ kind: 'event', name: 'Click' })();
  expect(stopRecording()).toMatchObject({ truncated: true, rows: { length: 500 } });
  startRecording('interaction');
  cancelRecording();
  expect(stopRecording()).toBeNull();
});

// Break this catches: misleading attribution of the hosting component to a React app.
test('PF-06 omits Visual Builder details for a React recording', () => {
  expect(startRecording).toBeDefined();
  startRecording('interaction', { isCodeMode: true });
  startActivity({ kind: 'event', name: 'Shell event' })();
  startActivity({ kind: 'query', name: 'list' })();
  expect(stopRecording().rows.map((r) => r.kind)).toEqual(['query']);
});

// Break this catches: retaining per-component counts or timestamps in a recording.
test('PF-16 excludes component update data from the recording', () => {
  startRecording('interaction');
  startActivity({ kind: 'query', name: 'getOrders', entityId: 'q1' })();
  const result = stopRecording();
  expect(result).not.toHaveProperty('components');
  expect(result).not.toHaveProperty('commits');
  expect(result).not.toHaveProperty('commitTimes');
  expect(result.rows.map((r) => r.name)).toEqual(['getOrders']);
  expect(result.truncated).toBe(false);
  expect(result.complete).toBe(true);
});

// Break this catches: retaining payloads in timings, or losing which run a follow-up action belongs to.
test('PF-17 keeps numeric timings and links actions to the run that dispatched them', () => {
  startRecording('interaction');
  const finish = startActivity({ kind: 'query', name: 'getOrders', entityId: 'q1' });
  finish.measure('request', 40);
  finish.measure('server', 12);
  finish.measure('payload', { sql: 'select secret' });
  finish();
  const dispatch = startDispatch(finish.ref);
  startActivity({ kind: 'event', name: 'Set variable', detail: 'hub', dispatch, trigger: 'getOrders · On success' })();
  const result = stopRecording('stop');
  expect(result.rows[0].timing).toEqual({ request: 40, server: 12 });
  expect(result.rows[1]).toMatchObject({ parent: result.rows[0].id, dispatch: dispatch.id, detail: 'hub' });
  expect(JSON.stringify(result)).not.toContain('secret');
});

// Break this catches: presenting a manually stopped page load or a pending run as a complete result.
test('PF-18 marks results incomplete when a load is stopped early or work is pending', () => {
  startRecording('load', { fromNavigation: true });
  markDisplay();
  expect(stopRecording('stop')).toMatchObject({ complete: false, endedBy: 'stop' });
  startRecording('load', { fromNavigation: true });
  markDisplay();
  expect(stopRecording('settled')).toMatchObject({ complete: true });
  startRecording('interaction');
  startActivity({ kind: 'query', name: 'slow' });
  expect(stopRecording('stop')).toMatchObject({ complete: false, pending: 1 });
});

// Break this catches: Preview reports bootstrap tasks as app freezes or shifts the rest of the load timeline.
test('PF-24 only counts tasks starting once Preview connects and keeps navigation-relative timings', () => {
  let deliver;
  window.PerformanceObserver = class {
    static supportedEntryTypes = ['longtask'];
    constructor(callback) {
      deliver = (entries) => callback({ getEntries: () => entries });
    }
    observe() {}
    disconnect() {}
    takeRecords() {
      return [{ startTime: 1700, duration: 240 }];
    }
  };
  time = 1500;
  startRecording('load', { fromNavigation: true });
  time = 1650;
  deliver([
    { startTime: 20, duration: 1100 },
    { startTime: 1400, duration: 180 },
    { startTime: 1580, duration: 70 },
  ]);
  markDisplay();
  time = 2000;
  const result = stopRecording();
  expect(result.display).toBe(1650);
  expect(result.rows.filter((row) => row.kind === 'busy')).toMatchObject([
    { start: 1580, duration: 70 },
    { start: 1700, duration: 240 },
  ]);
});
