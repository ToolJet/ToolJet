// Pure helpers that map debugger log entries (written by debugger.log / logMultiple across the App
// Builder) onto the bottom panel's split-view Debugger. Fields are read as producers write them:
// logLevel, type, kind, key, message, description, error, errorTarget, componentId, page, timestamp.

export const ALL_LEVELS = 'all';
export const LOG_LEVELS = ['error', 'warning', 'info', 'success'];
export const LEVEL_LABELS = { error: 'Error', warning: 'Warning', info: 'Info', success: 'Success' };
export const LEVEL_FILTER_LABELS = { error: 'Errors', warning: 'Warnings', info: 'Info', success: 'Success' };

// Traces (a click's or a page load's steps, see _stores/utils/trace.ts) have a filter of their own, beside the levels.
export const TRACE_FILTER = 'trace';
export const isTraceLog = (log) => log?.type === 'trace';

/**
 * The entry a trace's step made (its error, console output, query result), from the step named on the entry
 * (`log.traceStep`). An error first when it made several.
 */
export const findStepLog = (logs = [], traceId, stepId) => {
  const made = logs.filter(
    (log) => !isTraceLog(log) && log.traceStep?.traceId === traceId && log.traceStep.stepId === stepId
  );
  return made.find((log) => getLogLevel(log) === 'error') ?? made[0];
};

/** The trace an entry's step belongs to, while it is still in the Debugger. */
export const findTraceLog = (logs = [], traceStep) =>
  traceStep ? logs.find((log) => isTraceLog(log) && log.traceId === traceStep.traceId) : undefined;

export const SCOPE_PAGE = 'page';
export const SCOPE_ALL = 'all';

const isString = (value) => typeof value === 'string' || value instanceof String;

// Unknown or missing levels are treated as errors, matching how event errors default in logError.
export const getLogLevel = (log) => (LOG_LEVELS.includes(log?.logLevel) ? log.logLevel : 'error');

// Prefer `message`, then the error's own message or description (the latter can be an object for
// some runtimes, e.g. runpy), then `description` — where event errors and custom logs keep their text.
export const getLogMessage = (log) => {
  if (!log) return '';
  const candidates = [log.message, log.error?.message, log.error?.description, log.description];
  return candidates.find((value) => isString(value) && value.trim()) ?? '';
};

export const getLogTitle = (log) => {
  if (log?.key) return log.key;
  if (log?.type === 'navToDisablePage') return 'Page navigation';
  return LEVEL_LABELS[getLogLevel(log)];
};

export const getLogSource = (log) => {
  if (isTraceLog(log)) return 'Trace';
  if (log?.errorTarget) return log.errorTarget;
  if (log?.type === 'Custom Log') return 'Custom log';
  if (log?.type === 'navToDisablePage') return 'Navigation';
  return log?.type ?? '';
};

const labelFor = (target) => {
  if (target.kind === 'code') {
    const file = target.path.split('/').pop();
    return `Open ${file}${target.line ? `:${target.line}` : ''}`;
  }
  if (target.kind === 'component') return target.fieldPath?.length ? 'Go to property' : 'Select component';
  if (target.kind === 'query') return target.line ? `Go to line ${target.line}` : 'Open query';
  return 'Go to event handler';
};

/**
 * Where a log's link goes: the place its `source` names (see _stores/utils/logSource), a place in a
 * Code mode app's files included. Logs written without one fall back to the component they name or
 * the query named by their key. Transformation logs without a source are left out: their key is
 * "<query>, transformation, line N", not a name.
 */
export const getLogAction = (log) => {
  const source = log?.source;
  if (['component', 'query', 'event', 'code'].includes(source?.kind)) {
    return { label: labelFor(source), target: source };
  }
  if (log?.componentId)
    return { label: 'Select component', target: { kind: 'component', componentId: log.componentId } };
  if (log?.type === 'query' && log.key) return { label: 'Open query', target: { kind: 'query', queryName: log.key } };
  return null;
};

// Only object/primitive payloads worth showing; an object whose fields are all undefined is noise.
export const hasLogDetails = (log) => {
  const details = log?.error;
  if (details === undefined || details === null || details === '') return false;
  if (typeof details === 'object') return Object.values(details).some((value) => value !== undefined);
  return true;
};

export const isLogInScope = (log, scope, currentPageId) => scope === SCOPE_ALL || log?.page === currentPageId;

// A trace is found by its steps too: searching "saveOrder" finds the click that ran it.
const searchText = (log) => {
  const text = `${getLogTitle(log)} ${getLogMessage(log)} ${getLogSource(log)}`;
  if (!isTraceLog(log)) return text;
  const steps = (log.trace?.steps ?? []).map((step) =>
    [step.label, step.reason, step.condition, step.summary].filter(Boolean).join(' ')
  );
  return `${text} ${steps.join(' ')}`;
};

const matchesLevel = (log, level) => {
  if (level === ALL_LEVELS) return true;
  if (level === TRACE_FILTER) return isTraceLog(log);
  return !isTraceLog(log) && getLogLevel(log) === level;
};

export const filterLogs = (logs = [], { scope = SCOPE_PAGE, currentPageId, level = ALL_LEVELS, query = '' } = {}) => {
  const needle = query.trim().toLowerCase();
  return logs.filter(
    (log) =>
      isLogInScope(log, scope, currentPageId) &&
      matchesLevel(log, level) &&
      (!needle || searchText(log).toLowerCase().includes(needle))
  );
};

export const countLogsByLevel = (logs = []) =>
  logs.reduce(
    (counts, log) => {
      counts[isTraceLog(log) ? TRACE_FILTER : getLogLevel(log)] += 1;
      counts[ALL_LEVELS] += 1;
      return counts;
    },
    { [ALL_LEVELS]: 0, error: 0, warning: 0, info: 0, success: 0, [TRACE_FILTER]: 0 }
  );

// A log's time in the viewer's timezone (`timeZone` undefined: the browser's), in English like the rest of the panel.
const timeParts = (time, timeZone, options) => {
  const parts = {};
  new Intl.DateTimeFormat('en-US', { timeZone, hourCycle: 'h23', ...options })
    .formatToParts(new Date(time))
    .forEach(({ type, value }) => (parts[type] = value));
  return parts;
};

const DAY = { year: 'numeric', month: 'short', day: 'numeric' };
const CLOCK = { hour: '2-digit', minute: '2-digit', second: '2-digit' };

/**
 * The time in the log list: a clock time ("19:32:58") for a log from today, with the date ("Oct 22, 15:45") for an
 * older one. A clock time stays true; a relative age ("12s") only changed when something else redrew the panel.
 */
export const formatLogTime = (timestamp, { now = Date.now(), timeZone } = {}) => {
  const time = Date.parse(timestamp);
  if (Number.isNaN(time)) return '';
  const at = timeParts(time, timeZone, { ...DAY, ...CLOCK });
  const today = timeParts(now, timeZone, DAY);
  const sameDay = at.year === today.year && at.month === today.month && at.day === today.day;
  return sameDay ? `${at.hour}:${at.minute}:${at.second}` : `${at.month} ${at.day}, ${at.hour}:${at.minute}`;
};

/** The full time for a log's details: "Oct 23, 2026, 19:32:58 GMT+5:30", with the timezone it is shown in. */
export const formatLogDateTime = (timestamp, { timeZone } = {}) => {
  const time = Date.parse(timestamp);
  if (Number.isNaN(time)) return '';
  const at = timeParts(time, timeZone, { ...DAY, ...CLOCK, timeZoneName: 'short' });
  return `${at.month} ${at.day}, ${at.year}, ${at.hour}:${at.minute}:${at.second} ${at.timeZoneName}`;
};

// What makes two entries the same: what they say, how bad, where from, and on which page. Not their time.
// A trace is never the same as another: each run has its own steps and timing, and its key must not change while its
// summary does, or a trace picked while it runs would lose its place.
export const groupKeyOf = (log) =>
  isTraceLog(log)
    ? `trace:${log.traceId}`
    : JSON.stringify([
        getLogLevel(log),
        log?.kind ?? '',
        getLogTitle(log),
        getLogMessage(log),
        log?.source ?? null,
        log?.page ?? '',
      ]);

/**
 * The list's rows: repeats of the same entry (a timer, a loop, a render that logs) in one group at the place of the
 * latest, with how many there were and when the first was. `logs` is newest first, as the store keeps them.
 */
export const groupLogs = (logs = []) => {
  const groups = new Map();
  for (const log of logs) {
    const key = groupKeyOf(log);
    const group = groups.get(key);
    if (group) {
      group.count++;
      group.firstTimestamp = log.timestamp ?? group.firstTimestamp;
    } else {
      groups.set(key, { key, log, count: 1, firstTimestamp: log.timestamp });
    }
  }
  return [...groups.values()];
};
