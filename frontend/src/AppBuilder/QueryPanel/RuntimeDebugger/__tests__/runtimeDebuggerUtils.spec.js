import {
  ALL_LEVELS,
  SCOPE_ALL,
  SCOPE_PAGE,
  countLogsByLevel,
  filterLogs,
  formatLogDateTime,
  groupLogs,
  formatLogTime,
  getLogAction,
  getLogLevel,
  getLogMessage,
  getLogSource,
  getLogTitle,
  hasLogDetails,
  TRACE_FILTER,
} from '../runtimeDebuggerUtils';

// Shapes copied from the producers: queryPanelSlice (query, transformation), debuggerSlice
// (component validation), eventsSlice (event errors, custom logs, disabled page navigation).
const queryError = {
  logLevel: 'error',
  type: 'query',
  kind: 'restapi',
  key: 'getUsers',
  message: 'Request failed with status code 401',
  errorTarget: 'Queries',
  page: 'p1',
  error: { request: { url: 'https://api.acme.dev/users' }, response: { statusCode: 401 } },
};
const querySuccess = {
  logLevel: 'success',
  type: 'query',
  key: 'createOrder',
  message: 'Query executed successfully',
  page: 'p1',
};
const queryAborted = {
  logLevel: 'warning',
  type: 'query',
  key: 'search',
  message: 'Query aborted by user',
  page: 'p1',
};
const querySkipped = { logLevel: 'info', type: 'query', key: 'syncCart', message: 'Query skipped', page: 'p2' };
const componentError = {
  logLevel: 'error',
  type: 'component',
  key: 'table1 - Columns',
  componentId: 'c-91f',
  message: 'Expected an array',
  errorTarget: 'Component Property',
  page: 'p1',
};
const eventError = {
  logLevel: 'error',
  type: 'run_query',
  key: '[Page home] [Component button1] [Event onClick] [Action run-query]',
  componentId: 'c-12a',
  error: { message: 'No query selected', description: '"No query selected"' },
  errorTarget: 'Component Event',
  page: 'p1',
};
const customLog = {
  logLevel: 'success',
  type: 'Custom Log',
  key: 'Selected row',
  description: 'Row 42',
  error: { message: undefined, description: undefined },
  page: 'p1',
};
const disabledPage = {
  logLevel: 'error',
  type: 'navToDisablePage',
  kind: 'page',
  message: 'Attempt blocked.',
  error: 'Page is disabled',
  page: 'p1',
};
const transformation = {
  logLevel: 'error',
  type: 'transformation',
  key: 'getOrders, transformation, line 3',
  message: 'data.map is not a function',
  page: 'p2',
};

const allLogs = [
  queryError,
  querySuccess,
  queryAborted,
  querySkipped,
  componentError,
  eventError,
  customLog,
  disabledPage,
  transformation,
];

describe('getLogMessage', () => {
  it('should prefer message, then the error message', () => {
    expect(getLogMessage(queryError)).toBe('Request failed with status code 401');
    expect(getLogMessage(eventError)).toBe('No query selected');
  });

  it('should read custom logs from description', () => {
    expect(getLogMessage(customLog)).toBe('Row 42');
  });

  it('should skip non-string error descriptions', () => {
    expect(getLogMessage({ error: { description: { traceback: [] } }, description: 'fallback' })).toBe('fallback');
  });
});

describe('getLogTitle and getLogSource', () => {
  it('should use key and errorTarget when present', () => {
    expect(getLogTitle(componentError)).toBe('table1 - Columns');
    expect(getLogSource(componentError)).toBe('Component Property');
  });

  it('should name logs that have neither key nor errorTarget', () => {
    expect(getLogTitle(disabledPage)).toBe('Page navigation');
    expect(getLogSource(disabledPage)).toBe('Navigation');
    expect(getLogSource(customLog)).toBe('Custom log');
  });
});

describe('getLogLevel', () => {
  it('should default unknown levels to error', () => {
    expect(getLogLevel({})).toBe('error');
    expect(getLogLevel(queryAborted)).toBe('warning');
  });
});

describe('getLogAction', () => {
  it('should go to the field a component log names', () => {
    const source = { kind: 'component', componentId: 'c-91f', fieldPath: ['properties', 'columns'] };
    expect(getLogAction({ ...componentError, source })).toEqual({ label: 'Go to property', target: source });
  });

  it('should select the component when its log names no field', () => {
    const source = { kind: 'component', componentId: 'c-91f' };
    expect(getLogAction({ ...componentError, source })).toEqual({ label: 'Select component', target: source });
  });

  it('should go to the line a query log names, or open the query', () => {
    const line = { kind: 'query', queryId: 'q-1', fieldPath: ['options', 'transformation'], line: 3 };
    expect(getLogAction({ ...transformation, source: line })).toEqual({ label: 'Go to line 3', target: line });
    const query = { kind: 'query', queryId: 'q-1' };
    expect(getLogAction({ ...queryError, source: query })).toEqual({ label: 'Open query', target: query });
  });

  it('should open the file and line a Code mode log names', () => {
    const source = { kind: 'code', path: 'frontend/src/App/OrdersTable.tsx', line: 42, column: 7 };
    expect(getLogAction({ source })).toEqual({ label: 'Open OrdersTable.tsx:42', target: source });
    const file = { kind: 'code', path: 'frontend/src/index.ts' };
    expect(getLogAction({ source: file })).toEqual({ label: 'Open index.ts', target: file });
  });

  it('should go to the event handler an event log names', () => {
    const source = { kind: 'event', eventId: 'ev-1', ownerId: 'c-12a' };
    expect(getLogAction({ ...eventError, source })).toEqual({ label: 'Go to event handler', target: source });
  });

  it('should fall back to the component id or query name of logs without a source', () => {
    expect(getLogAction(eventError)).toEqual({
      label: 'Select component',
      target: { kind: 'component', componentId: 'c-12a' },
    });
    expect(getLogAction(queryError)).toEqual({ label: 'Open query', target: { kind: 'query', queryName: 'getUsers' } });
    expect(getLogAction(transformation)).toBeNull();
    expect(getLogAction(disabledPage)).toBeNull();
  });
});

describe('hasLogDetails', () => {
  it('should show object and string payloads', () => {
    expect(hasLogDetails(queryError)).toBe(true);
    expect(hasLogDetails(disabledPage)).toBe(true);
  });

  it('should hide missing payloads and objects with only undefined fields', () => {
    expect(hasLogDetails(querySuccess)).toBe(false);
    expect(hasLogDetails(customLog)).toBe(false);
  });
});

describe('filterLogs', () => {
  it('should keep only the current page by default', () => {
    const result = filterLogs(allLogs, { currentPageId: 'p1' });

    expect(result).not.toContain(querySkipped);
    expect(result).not.toContain(transformation);
    expect(result).toHaveLength(7);
  });

  it('should include every page when scoped to all pages', () => {
    expect(filterLogs(allLogs, { scope: SCOPE_ALL, currentPageId: 'p1' })).toHaveLength(allLogs.length);
  });

  it('should apply the level filter within the scope', () => {
    expect(filterLogs(allLogs, { scope: SCOPE_PAGE, currentPageId: 'p1', level: 'error' })).toEqual([
      queryError,
      componentError,
      eventError,
      disabledPage,
    ]);
  });

  it('should search title, message, and source case-insensitively', () => {
    expect(filterLogs(allLogs, { scope: SCOPE_ALL, query: 'DATA.MAP' })).toEqual([transformation]);
    expect(filterLogs(allLogs, { scope: SCOPE_ALL, query: 'component event' })).toEqual([eventError]);
  });
});

describe('countLogsByLevel', () => {
  it('should count each level and the total', () => {
    expect(countLogsByLevel(allLogs)).toEqual({ [ALL_LEVELS]: 9, error: 5, warning: 1, info: 1, success: 2, trace: 0 });
  });

  it('should count a trace as a trace, not as the info level it is logged at', () => {
    expect(countLogsByLevel([...allLogs, traceLog])).toMatchObject({ [ALL_LEVELS]: 10, info: 1, trace: 1 });
  });
});

// A click's trace (eventsSlice): logged at info, with its steps.
const traceLog = {
  type: 'trace',
  kind: 'trace',
  traceId: 'trace-1',
  logLevel: 'info',
  key: 'button1 clicked',
  message: '2 steps · 1 failed',
  page: 'p1',
  trace: {
    trigger: { kind: 'event', title: 'button1 clicked' },
    status: 'done',
    startedAt: 0,
    steps: [
      { id: 's1', label: 'Run query getOrders', status: 'ok', startedAt: 0 },
      { id: 's2', label: 'Run query saveOrder', status: 'failed', reason: 'server 500', startedAt: 0 },
    ],
    changes: [],
  },
};

describe('traces in the list', () => {
  it('should have a filter of their own and stay out of the level filters', () => {
    const logs = [...allLogs, traceLog];
    expect(filterLogs(logs, { scope: SCOPE_ALL, level: TRACE_FILTER })).toEqual([traceLog]);
    expect(filterLogs(logs, { scope: SCOPE_ALL, level: 'info' })).not.toContain(traceLog);
    expect(filterLogs(logs, { scope: SCOPE_ALL })).toContain(traceLog);
  });

  it("should be found by a step's name or reason", () => {
    expect(filterLogs([traceLog], { scope: SCOPE_ALL, query: 'saveorder' })).toEqual([traceLog]);
    expect(filterLogs([traceLog], { scope: SCOPE_ALL, query: 'server 500' })).toEqual([traceLog]);
    expect(filterLogs([traceLog], { scope: SCOPE_ALL, query: 'nothing like it' })).toEqual([]);
  });

  it('should name their source Trace', () => {
    expect(getLogSource(traceLog)).toBe('Trace');
  });
});

// A log's time as a clock time in the viewer's timezone (a test passes one). A relative age ("12s") went stale: it
// only changed when something else redrew the panel.
describe('formatLogTime', () => {
  const timeZone = 'Asia/Kolkata';
  const now = Date.parse('2026-10-23T14:03:00.000Z'); // 19:33 in Kolkata

  it("should show today's logs as a 24-hour clock time in the viewer's timezone", () => {
    expect(formatLogTime('2026-10-23T14:02:58.000Z', { now, timeZone })).toBe('19:32:58');
    expect(formatLogTime('2026-10-23T14:02:58.000Z', { now, timeZone: 'UTC' })).toBe('14:02:58');
  });

  it('should add the date to a log from another day in that timezone', () => {
    expect(formatLogTime('2026-10-22T10:15:00.000Z', { now, timeZone })).toBe('Oct 22, 15:45');
    // 23:00 UTC on the 22nd is already the 23rd in Kolkata.
    expect(formatLogTime('2026-10-22T23:00:00.000Z', { now, timeZone })).toBe('04:30:00');
  });

  it('should return nothing for a missing or invalid timestamp', () => {
    expect(formatLogTime(undefined, { now, timeZone })).toBe('');
    expect(formatLogTime('not a date', { now, timeZone })).toBe('');
  });
});

describe('formatLogDateTime', () => {
  it('should give the date, time and timezone for the details', () => {
    expect(formatLogDateTime('2026-10-23T14:02:58.000Z', { timeZone: 'Asia/Kolkata' })).toBe(
      'Oct 23, 2026, 19:32:58 GMT+5:30'
    );
    expect(formatLogDateTime('2026-10-23T14:02:58.000Z', { timeZone: 'UTC' })).toBe('Oct 23, 2026, 14:02:58 UTC');
  });

  it('should return nothing for an invalid timestamp', () => {
    expect(formatLogDateTime('nope')).toBe('');
  });
});

// The same entry again (a timer, a loop, a render that logs) is one row with a count, at the place of its latest
// occurrence, so it doesn't bury the rest of the list.
describe('groupLogs', () => {
  const entry = (message, timestamp, extra = {}) => ({
    logLevel: 'error',
    type: 'Custom Log',
    kind: 'code-page-console',
    key: '[React builder] index.tsx, line 4',
    description: message,
    source: { kind: 'code', path: 'frontend/src/App/index.tsx', line: 4 },
    page: 'page-1',
    timestamp,
    ...extra,
  });

  it('should put repeats of the same entry in one group, newest first, with a count and the first time', () => {
    // Newest first, as the store keeps them.
    const logs = [
      entry('Tick failed', '2026-10-23T14:03:30.000Z'),
      entry('Saved', '2026-10-23T14:03:20.000Z', { logLevel: 'success' }),
      entry('Tick failed', '2026-10-23T14:03:10.000Z'),
      entry('Tick failed', '2026-10-23T14:03:00.000Z'),
    ];
    const groups = groupLogs(logs);
    expect(groups.map((group) => [group.log.description, group.count])).toEqual([
      ['Tick failed', 3],
      ['Saved', 1],
    ]);
    expect(groups[0].log).toBe(logs[0]);
    expect(groups[0].firstTimestamp).toBe('2026-10-23T14:03:00.000Z');
    expect(groups[1].firstTimestamp).toBe('2026-10-23T14:03:20.000Z');
  });

  it('should keep entries apart when their message, level, place, title or page differ', () => {
    const at = '2026-10-23T14:03:00.000Z';
    const groups = groupLogs([
      entry('Tick failed', at),
      entry('Tick failed!', at),
      entry('Tick failed', at, { logLevel: 'warning' }),
      entry('Tick failed', at, { source: { kind: 'code', path: 'frontend/src/App/index.tsx', line: 9 } }),
      entry('Tick failed', at, { key: '[React builder] Log' }),
      entry('Tick failed', at, { page: 'page-2' }),
    ]);
    expect(groups).toHaveLength(6);
    expect(groups.every((group) => group.count === 1)).toBe(true);
  });

  it('should give each group a key that stays the same as repeats arrive', () => {
    const first = groupLogs([entry('Tick failed', '2026-10-23T14:03:00.000Z')]);
    const later = groupLogs([
      entry('Tick failed', '2026-10-23T14:03:10.000Z'),
      entry('Tick failed', '2026-10-23T14:03:00.000Z'),
    ]);
    expect(later[0].key).toBe(first[0].key);
  });

  it('should give each trace a row of its own, whose key stays the same while its summary changes', () => {
    const trace = (traceId, message) => ({
      type: 'trace',
      kind: 'trace',
      traceId,
      logLevel: 'info',
      key: 'button1 clicked',
      message,
      source: { kind: 'component', componentId: 'c1' },
      page: 'page-1',
    });
    const running = groupLogs([trace('trace-1', '1 step · running…')]);
    const later = groupLogs([trace('trace-2', '3 steps'), trace('trace-1', '3 steps')]);
    expect(later.map((group) => [group.log.traceId, group.count])).toEqual([
      ['trace-2', 1],
      ['trace-1', 1],
    ]);
    expect(later[1].key).toBe(running[0].key);
  });
});
