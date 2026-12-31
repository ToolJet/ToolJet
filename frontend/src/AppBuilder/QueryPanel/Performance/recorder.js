// One capture per preview document. Keep this module independent of the editor and the store.
const LIMIT = 500; // queries, actions, freezes and markers
const QUIET_MS = 1200;
const noop = () => {};
noop.measure = noop;
let active = null;
let nextRecordingId = 0;

export const isRecording = () => !!active;

function add(session, kind, name, start, duration, status = 'success') {
  if (session.rows.length >= LIMIT) {
    session.truncated = true;
    return null;
  }
  const row = { id: session.rows.length, kind, name, start, duration, status };
  session.rows.push(row);
  return row;
}

function observeTasks(session) {
  if (!window.PerformanceObserver?.supportedEntryTypes?.includes('longtask')) return;
  const append = (entries) => {
    if (active !== session) return;
    for (const { startTime, duration } of entries) {
      // The task mounting Preview can finish after the observer connects. Skip that whole startup task.
      if (session.type === 'load' && startTime < session.startedAt) continue;
      const start = Math.max(startTime, session.origin);
      const end = Math.min(performance.now(), startTime + duration);
      if (end > start) {
        add(session, 'busy', 'Browser task', start - session.origin, end - start);
        session.last = Math.max(session.last, end);
      }
    }
  };
  try {
    const observer = new window.PerformanceObserver((list) => append(list.getEntries()));
    observer.observe({ type: 'longtask' });
    session.observer = observer;
    session.drain = () => append(observer.takeRecords());
  } catch {
    // Some embedded browsers expose PerformanceObserver without supporting this entry type.
  }
}

export function startRecording(type, { fromNavigation = false, isCodeMode = false } = {}) {
  cancelRecording();
  const now = performance.now();
  active = {
    recordingId: ++nextRecordingId,
    type,
    isCodeMode,
    rows: [],
    inputs: 0,
    dispatches: 0,
    pending: 0,
    display: null,
    truncated: false,
    origin: fromNavigation ? 0 : now,
    startedAt: now,
    last: now,
  };
  observeTasks(active);
}

// An interaction recording starts at the first input. Later inputs only add to a count so
// typing or repeated clicks do not flood the trace.
export function markInput(type) {
  const session = active;
  if (!session) return;
  session.inputs++;
  if (session.inputs > 1) return;
  const row = add(session, 'input', type === 'click' ? 'Click' : 'Key press', performance.now() - session.origin, 0);
  if (row) session.last = performance.now();
}

// A group of configured actions dispatched together (one event of one component or query run).
export function startDispatch(parent) {
  if (!active) return null;
  active.dispatches++;
  // Only plain references travel through async callbacks. A delayed confirmation
  // may resume in another recording whose row numbers have started over.
  return {
    id: active.dispatches,
    recordingId: active.recordingId,
    parent: parent?.recordingId === active.recordingId ? parent.id : undefined,
  };
}

// Accept only definition labels and identifiers. Never spread execution options, inputs or responses.
export function startActivity({ kind, name, entityId, moduleId, trigger, detail, dispatch, source, actionId }) {
  const session = active;
  if (!session || (session.isCodeMode && (kind === 'event' || kind === 'js'))) return noop;
  const start = performance.now();
  const row = add(session, kind, name, start - session.origin, 0, 'pending');
  if (!row) return noop;
  Object.assign(row, { entityId, moduleId, trigger });
  if (source) row.source = source;
  if (actionId) row.actionId = actionId;
  if (dispatch?.recordingId === session.recordingId) {
    row.dispatch = dispatch.id;
    if (Number.isInteger(dispatch.parent)) row.parent = dispatch.parent;
  }
  if (typeof detail === 'string' && detail) row.detail = detail;
  session.pending++;
  const finish = (status = 'success') => {
    if (session !== active || row.status !== 'pending') return;
    session.pending--;
    session.last = performance.now();
    row.duration = session.last - start;
    row.status = status;
  };
  finish.ref = { id: row.id, recordingId: session.recordingId };
  // Numeric timings only. Callers measure their own phases and never pass payloads.
  finish.measure = (key, ms) => {
    if (session !== active || !Number.isFinite(ms) || ms < 0) return;
    row.timing = { ...row.timing, [key]: ms };
  };
  return finish;
}

export function markDisplay() {
  if (!active || active.display != null || active.type !== 'load') return;
  active.last = performance.now();
  active.display = active.last - active.origin;
  add(active, 'screen', 'First display', active.display, 0);
}

export const isSettled = () =>
  Boolean(active && active.display != null && !active.pending && performance.now() - active.last >= QUIET_MS);

// The time of the first input, or null while an interaction recording waits for one.
export const hasInput = () => Boolean(active && active.inputs > 0);

export function cancelRecording() {
  active?.observer?.disconnect();
  active = null;
}

/**
 * endedBy: settled (automatic stop after quiet), stop (builder stopped), timeout, or leave.
 * A result is complete only when nothing was pending, nothing was dropped and a page load settled.
 */
export function stopRecording(endedBy = 'stop') {
  if (!active) return null;
  const session = active;
  session.drain?.();
  const duration = performance.now() - session.origin;
  cancelRecording();
  const { rows, type, truncated, display, observer, inputs } = session;
  let pending = 0;
  for (const row of rows) {
    if (row.status === 'pending') {
      row.duration = duration - row.start;
      pending++;
    }
  }
  rows.sort((a, b) => a.start - b.start || a.id - b.id);
  return {
    rows,
    duration,
    type,
    truncated,
    display,
    inputs,
    endedBy,
    pending,
    complete: !truncated && !pending && (type !== 'load' || endedBy === 'settled'),
    longTasksSupported: Boolean(observer),
    isCodeMode: session.isCodeMode,
  };
}
