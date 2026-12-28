// Pure, deterministic interpretation of a finished recording. No React, store or DOM access.

export const SLOW_QUERY_MS = 1000;
export const SEQUENTIAL_SETTERS = 5;

const SETTERS = new Set(['set-custom-variable', 'set-page-variable']);
const end = (row) => row.start + row.duration;
const isQuery = (row) => row.kind === 'query' || row.kind === 'js';

export const time = (ms) => {
  if (ms == null || !Number.isFinite(ms)) return 'Unavailable';
  if (ms > 0 && ms < 1) return '<1 ms';
  return ms < 1000 ? `${Math.round(ms)} ms` : `${Number((ms / 1000).toFixed(2))} s`;
};

const plural = (count, one, many = `${one}s`) => `${count} ${count === 1 ? one : many}`;
const overlaps = (a, b) => a.start < b.end && b.start < a.end;

const rowKey = (row) => `activity:${row.id}`;

// Only metrics and findings aggregate invocations of the same query in a module.
function groupQueries(rows) {
  const groups = new Map();
  for (const row of rows) {
    if (!isQuery(row)) continue;
    const key = `query:${row.moduleId || 'canvas'}:${row.entityId || row.name}`;
    if (!groups.has(key)) {
      groups.set(key, {
        key,
        name: row.name,
        kind: row.kind,
        runs: [],
      });
    }
    groups.get(key).runs.push(row);
  }
  return [...groups.values()];
}

const dispatchKey = (row) => `actions:${row.moduleId || 'canvas'}:${row.dispatch ?? `row${row.id}`}`;

// One action group per dispatch. Query actions are timed by runQuery itself.
function groupActions(rows) {
  const groups = new Map();
  for (const row of rows) {
    if (row.kind !== 'event') continue;
    const key = dispatchKey(row);
    if (!groups.has(key)) {
      groups.set(key, {
        key,
        trigger: row.trigger,
        rows: [],
      });
    }
    groups.get(key).rows.push(row);
  }
  for (const group of groups.values()) {
    group.start = group.rows[0].start;
    group.end = Math.max(...group.rows.map(end));
    group.setters = group.rows.filter((row) => SETTERS.has(row.actionId)).length;
  }
  return [...groups.values()];
}

function groupBusy(rows) {
  const tasks = rows.filter((row) => row.kind === 'busy');
  if (!tasks.length) return null;
  const longest = tasks.reduce((a, b) => (b.duration > a.duration ? b : a));
  return { key: rowKey(longest), rows: tasks, longest };
}

// Count overlapping actions within each timeline item.
export function describeOverlap(window, items) {
  const range = { start: window.start, end: window.start + window.duration };
  const related = [];
  for (const item of items) {
    if (item.type === 'busy' || item.type === 'marker') continue;
    const segments = item.rows ?? [item.row];
    const hits = segments.filter((row) => overlaps({ start: row.start, end: end(row) || row.start + 0.001 }, range));
    if (hits.length) related.push({ item, count: hits.length });
  }
  return related;
}

function metrics(recording, queries, busy, isCodeMode) {
  const runs = queries.flatMap((group) => group.runs);
  const pending = runs.filter((row) => row.status === 'pending').length;
  const result = [];
  if (recording.type === 'load') {
    const startupEnd = runs.length ? Math.max(...runs.map(end)) : null;
    result.push({
      id: 'display',
      label: 'First display',
      value: time(recording.display),
      note:
        recording.display == null
          ? 'Screen not observed'
          : pending
            ? `${plural(pending, 'query', 'queries')} still pending at stop`
            : startupEnd != null && startupEnd > recording.display
              ? `Queries finished at ${time(startupEnd)}`
              : 'Screen only, not data readiness',
      hint: 'When the screen first had a chance to paint. Data and controls may still be loading.',
    });
  }
  let freeze;
  if (!recording.longTasksSupported) freeze = { value: 'Unsupported', note: 'This browser does not report long tasks' };
  else if (busy)
    freeze = { value: time(busy.longest.duration), note: plural(busy.rows.length, 'task') + ' of 50 ms or more' };
  else
    freeze = {
      value: 'None observed',
      note: isCodeMode ? 'App frame may not be observed' : 'No task of 50 ms or more',
    };
  result.push({
    id: 'freeze',
    label: 'Longest freeze',
    ...freeze,
    target: busy?.key,
    hint:
      recording.type === 'load'
        ? 'Longest browser task that started after Preview connected. Earlier startup work is excluded.'
        : 'Longest observed browser task. Shorter tasks and time spent waiting for a response are not included.',
  });
  const failed = runs.filter((row) => row.status === 'error').length;
  const repeated = queries.filter((group) => group.runs.length > 1).length;
  result.push({
    id: 'queries',
    label: 'Queries',
    value: String(runs.length),
    note: failed
      ? `${failed} failed`
      : pending
        ? `${pending} pending at stop`
        : repeated
          ? `${plural(repeated, 'query', 'queries')} ran more than once`
          : runs.length
            ? `${plural(queries.length, 'distinct query', 'distinct queries')}`
            : 'No managed query ran',
    warning: Boolean(failed || pending),
    hint: isCodeMode ? 'Managed query executions.' : 'Managed query and RunJS executions.',
  });
  return result;
}

function findings(recording, queries, actions, isCodeMode) {
  const list = [];
  const period = recording.type === 'load' ? 'startup' : 'this interaction';
  const slow = [];
  for (const group of queries) {
    const { runs, name, key } = group;
    if (runs.length > 1) {
      const triggers = [...new Set(runs.map((row) => row.trigger).filter(Boolean))];
      list.push({
        id: `repeat:${key}`,
        title: `${name} ran ${runs.length === 2 ? 'twice' : `${runs.length} times`} during ${period}`,
        evidence: `${triggers.length ? `Triggers: ${triggers.join(', ')}. ` : ''}Starts at ${runs.map((row) => time(row.start)).join(', ')}.`,
        next: 'Compare the triggers and inputs before removing any repeated calls.',
        target: rowKey(runs[0]),
      });
    }
    // Report elapsed time, including asynchronous waits. Only completed runs have a final duration.
    const longest = runs.reduce((best, row) => {
      if (row.status !== 'success' && row.status !== 'error') return best;
      return row.duration >= SLOW_QUERY_MS && (!best || row.duration > best.duration) ? row : best;
    }, null);
    if (longest) slow.push(longest);
  }
  for (const run of slow.sort((a, b) => b.duration - a.duration)) {
    list.push({
      id: `slow:${run.id}`,
      title: `${run.kind === 'js' ? 'RunJS' : 'Query'} ${run.name} took ${time(run.duration)}`,
      evidence: `Started at ${time(run.start)}${run.trigger ? ` from ${run.trigger}` : ''}. Elapsed time includes waits.`,
      next:
        run.kind === 'js'
          ? 'Check for repeated work and calls that could run in parallel.'
          : 'Review request and transformation timings. Check whether you can fetch fewer rows or fields.',
      target: rowKey(run),
    });
  }
  if (!isCodeMode) {
    const sequence = actions
      .filter((group) => group.setters >= SEQUENTIAL_SETTERS)
      .sort((a, b) => b.setters - a.setters)[0];
    if (sequence) {
      list.push({
        id: `setters:${sequence.key}`,
        title: `${sequence.trigger || 'One event'} set ${sequence.setters} variables in sequence`,
        evidence: `The actions ran from ${time(sequence.start)} to ${time(sequence.end)}.`,
        next: 'Try one variable that holds the whole result, or bind components to the query data directly, then record again.',
        target: rowKey(sequence.rows[0]),
      });
    }
  }
  const failed = queries.filter((group) => group.runs.some((row) => row.status === 'error'));
  const pending = queries.filter((group) => group.runs.some((row) => row.status === 'pending'));
  if (failed.length) {
    list.push({
      id: 'failed',
      title: `${failed.map((g) => g.name).join(', ')} failed`,
      evidence: 'A query can fail even when the HTTP request succeeded.',
      next: 'Reproduce the failure in the editor to inspect its logs.',
      target: rowKey(failed[0].runs.find((row) => row.status === 'error')),
    });
  }
  if (pending.length) {
    list.push({
      id: 'pending',
      title: `${pending.map((g) => g.name).join(', ')} still pending at stop`,
      evidence: 'Its timing is incomplete.',
      next: 'Record again and stop after it finishes.',
      target: rowKey(pending[0].runs.find((row) => row.status === 'pending')),
    });
  }
  return list;
}

// Keep successive actions from one dispatch together only until another activity starts.
function timeline(rows, queries) {
  const runNumbers = new Map();
  for (const group of queries) {
    if (group.runs.length > 1) group.runs.forEach((run, i) => runNumbers.set(run.id, i + 1));
  }
  const items = [];
  const byRowId = new Map();
  for (const row of rows) {
    const base = { key: rowKey(row), start: row.start, end: end(row) };
    if (row.kind === 'event') {
      const dispatch = dispatchKey(row);
      const previous = items[items.length - 1];
      if (previous?.dispatchKey === dispatch) {
        previous.rows.push(row);
        previous.end = Math.max(previous.end, end(row));
      } else {
        const number = runNumbers.get(row.parent);
        const trigger = number && row.trigger ? `${row.trigger} · run ${number}` : row.trigger;
        items.push({ ...base, type: 'actions', dispatchKey: dispatch, trigger, parent: row.parent, rows: [row] });
      }
    } else if (isQuery(row)) {
      const { name, kind, entityId, moduleId } = row;
      items.push({ ...base, type: 'query', row, name, kind, entityId, moduleId, runNumber: runNumbers.get(row.id) });
    } else if (row.kind === 'busy') {
      items.push({ ...base, type: 'busy', row, name: 'Browser task' });
    } else {
      items.push({ ...base, type: 'marker', row, name: row.name });
    }
    byRowId.set(row.id, items[items.length - 1]);
  }
  return { items, byRowId };
}

export function analyze(recording) {
  // Browser tasks can arrive late. For equal timestamps the recorder ID preserves invocation order.
  const rows = [...(recording.rows ?? [])].sort((a, b) => a.start - b.start || a.id - b.id);
  const isCodeMode = Boolean(recording.isCodeMode);
  const queries = groupQueries(rows);
  const actions = groupActions(rows);
  const busy = groupBusy(rows);
  const { items, byRowId } = timeline(rows, queries);
  const incomplete = [];
  if (recording.truncated) incomplete.push('the recording limit was reached');
  if (recording.pending)
    incomplete.push(`${plural(recording.pending, 'activity', 'activities')} still pending at stop`);
  if (recording.type === 'load' && recording.endedBy === 'stop')
    incomplete.push('it was stopped before activity settled');
  if (recording.endedBy === 'timeout') incomplete.push('it reached the time limit');
  return {
    items,
    byRowId,
    metrics: metrics(recording, queries, busy, isCodeMode),
    findings: findings(recording, queries, actions, isCodeMode),
    incomplete,
  };
}
