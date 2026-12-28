// Open live-query streams and their saved state (buffer, offsets, dropped count), kept outside the store like
// the periodic-run timers. State outlives a closed stream so a page switch can close it and a later run resumes
// from the same offsets with the same buffer. forgetState drops it (environment / version / restore change, reset).
const streams = new Map(); // key -> { moduleId, close, onClosed }
const states = new Map(); // key -> { offsets, buffer, dropped }
const toResume = new Map(); // moduleId -> Set of queryIds whose stream a page switch closed while it was running

const keyOf = (moduleId, queryId) => `${moduleId}::${queryId}`;

export function getStreamState(moduleId, queryId) {
  const key = keyOf(moduleId, queryId);
  if (!states.has(key)) states.set(key, { offsets: {}, buffer: [], dropped: 0 });
  return states.get(key);
}

export function registerQueryStream(moduleId, queryId, { close, onClosed }) {
  closeQueryStream(moduleId, queryId);
  streams.set(keyOf(moduleId, queryId), { moduleId, close, onClosed });
}

export function unregisterQueryStream(moduleId, queryId) {
  streams.delete(keyOf(moduleId, queryId));
}

export function closeQueryStream(moduleId, queryId, { forgetState = false } = {}) {
  const key = keyOf(moduleId, queryId);
  const entry = streams.get(key);
  streams.delete(key);
  if (forgetState) states.delete(key);
  if (!entry) return false;
  // A throwing callback must not stop the other half, nor a bulk close of the other streams. With forgetState the
  // saved state is already gone here, so onClosed must not read buffer or dropped.
  try {
    entry.close();
  } catch {
    // The stream is unregistered either way.
  }
  try {
    entry.onClosed?.();
  } catch {
    // Same: keep going.
  }
  return true;
}

/** Closes the module's open streams (connecting, open or reconnecting) and returns their query ids. */
export function closeModuleQueryStreams(moduleId, { forgetState = false } = {}) {
  const closed = [];
  for (const key of [...streams.keys()]) {
    if (streams.get(key)?.moduleId !== moduleId) continue;
    const [, queryId] = key.split('::');
    closeQueryStream(moduleId, queryId, { forgetState });
    closed.push(queryId);
  }
  if (forgetState) {
    for (const key of [...states.keys()]) if (key.startsWith(`${moduleId}::`)) states.delete(key);
    toResume.delete(moduleId);
  }
  return closed;
}

export function closeAllQueryStreams({ forgetState = false } = {}) {
  for (const key of [...streams.keys()]) closeQueryStream(...key.split('::'), { forgetState });
  if (forgetState) {
    states.clear();
    toResume.clear();
  }
}

// A page switch closes the running streams and the next page resumes them. Merged, so two switches before the
// resume still remember the first one's streams; taken (and cleared) by the resume.
export function markQueryStreamsForResume(moduleId, queryIds) {
  if (!queryIds?.length) return;
  const ids = toResume.get(moduleId) ?? new Set();
  queryIds.forEach((id) => ids.add(id));
  toResume.set(moduleId, ids);
}

export function takeQueryStreamsToResume(moduleId) {
  const ids = [...(toResume.get(moduleId) ?? [])];
  toResume.delete(moduleId);
  return ids;
}
