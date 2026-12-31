import React, { useEffect, useMemo, useRef, useState } from 'react';
import cx from 'classnames';
import { shallow } from 'zustand/shallow';
import {
  AlertTriangle,
  ArrowRight,
  CircleCheck,
  CircleX,
  Copy,
  Info,
  ListChecks,
  Search,
  Trash2,
  X,
} from 'lucide-react';

import useStore from '@/AppBuilder/_stores/store';
import { NoMatchesEmptyState } from '@/AppBuilder/Shared/Panel/PanelEmptyState';
import { ToolTip } from '@/_components/ToolTip';
import CustomJSONViewer from '@/AppBuilder/LeftSidebar/LeftSidebarInspector/CustomJSONViewer/CustomJSONViewer';
import { copyToClipboard } from '@/AppBuilder/LeftSidebar/LeftSidebarInspector/utils';
import {
  ALL_LEVELS,
  LEVEL_FILTER_LABELS,
  LEVEL_LABELS,
  LOG_LEVELS,
  SCOPE_ALL,
  SCOPE_PAGE,
  TRACE_FILTER,
  countLogsByLevel,
  filterLogs,
  findTraceLog,
  formatLogDateTime,
  formatLogTime,
  getLogAction,
  getLogLevel,
  getLogMessage,
  getLogSource,
  getLogTitle,
  groupKeyOf,
  groupLogs,
  hasLogDetails,
  isLogInScope,
  isTraceLog,
} from './runtimeDebuggerUtils';
import TraceDetail, { TraceIcon } from './TraceDetail';
import { formatTraceText, traceRows } from './traceView';
import { canNavigateTo, navigateToLog } from './navigateToLog';
// Toolbar, search, filter chips, detail header, and value styles are shared with the Inspector.
import '@/AppBuilder/QueryPanel/RuntimeInspector/styles.scss';
import RuntimePanelCloseButton from '@/AppBuilder/QueryPanel/RuntimePanelCloseButton';
import { getRuntimeSearchName } from '@/AppBuilder/panelLayout';
import RuntimeFilterSelect from '@/AppBuilder/QueryPanel/RuntimeFilterSelect';
import './styles.scss';

const LEVEL_ICONS = { error: CircleX, warning: AlertTriangle, info: Info, success: CircleCheck };
const RELATIVE_TIME_REFRESH_MS = 30000;

const LevelIcon = ({ level }) => {
  const Icon = LEVEL_ICONS[level];
  return <Icon size={14} className={cx('runtime-debugger__level', `is-${level}`)} aria-label={LEVEL_LABELS[level]} />;
};

// Re-render periodically so "2m ago" labels stay current while the panel is open.
const useRelativeTimeTick = () => {
  const [, setTick] = useState(0);
  useEffect(() => {
    const timer = window.setInterval(() => setTick((tick) => tick + 1), RELATIVE_TIME_REFRESH_MS);
    return () => window.clearInterval(timer);
  }, []);
};

// The link is offered only while its target still exists: a component, query or handler can be
// deleted after the log. Components on other pages are reachable; navigation switches page.
const useLogAction = (log) => {
  const action = getLogAction(log);
  const target = action?.target;
  const exists = useStore((state) => (target ? canNavigateTo(state, target) : false));
  if (!action || !exists) return null;
  return { label: action.label, run: () => navigateToLog(target) };
};

const FILTERS = [ALL_LEVELS, ...LOG_LEVELS, TRACE_FILTER];
const filterLabel = (item) => (item === TRACE_FILTER ? 'Traces' : LEVEL_FILTER_LABELS[item]);

const copyText = (log, message) => {
  if (isTraceLog(log)) return formatTraceText(log.trace, getLogTitle(log));
  return hasLogDetails(log) ? log.error : message;
};

const LogDetail = ({ log, pageName, count = 1, firstTimestamp, onShowLog }) => {
  const action = useLogAction(log);
  const level = getLogLevel(log);
  const message = getLogMessage(log);
  const trace = isTraceLog(log) ? log.trace : null;
  // The trace of the step that made this entry, and that step's number in it.
  const partOf = useStore((state) => findTraceLog(state.debugger.logs, log.traceStep));
  const stepNumber = partOf && traceRows(partOf.trace).find((row) => row.step.id === log.traceStep.stepId)?.number;

  return (
    <>
      <div className="runtime-inspector__detail-header runtime-debugger__detail-header">
        <span className={cx('runtime-debugger__badge', `is-${trace ? 'info' : level}`)}>
          {trace ? 'Trace' : LEVEL_LABELS[level]}
        </span>
        <span className="runtime-debugger__detail-title" title={getLogTitle(log)}>
          {getLogTitle(log)}
        </span>
        <div className="runtime-inspector__actions">
          {action && (
            <button type="button" className="runtime-debugger__link" onClick={action.run} data-cy="debugger-log-action">
              {action.label}
              <ArrowRight size={13} />
            </button>
          )}
          <ToolTip message="Copy details" placement="top">
            <button
              type="button"
              className="runtime-inspector__icon-btn"
              onClick={() => copyToClipboard(copyText(log, message))}
              aria-label="Copy details"
              data-cy="debugger-copy-details"
            >
              <Copy size={14} />
            </button>
          </ToolTip>
        </div>
      </div>
      <div className="runtime-inspector__values runtime-debugger__detail-body">
        {trace && <TraceDetail trace={trace} traceId={log.traceId} pageName={pageName} onShowLog={onShowLog} />}
        {!trace && message && <p className="runtime-debugger__message">{message}</p>}
        {!trace && (
          <dl className="runtime-debugger__meta">
            {log.timestamp && (
              <>
                <dt>Time</dt>
                <dd>{formatLogDateTime(log.timestamp)}</dd>
              </>
            )}
            {count > 1 && (
              <>
                <dt>Happened</dt>
                <dd>{count} times</dd>
                <dt>First</dt>
                <dd>{formatLogDateTime(firstTimestamp)}</dd>
              </>
            )}
            {pageName && (
              <>
                <dt>Page</dt>
                <dd>{pageName}</dd>
              </>
            )}
            {partOf && (
              <>
                <dt>Trace</dt>
                <dd>
                  <button
                    type="button"
                    className="runtime-debugger__meta-link"
                    onClick={() => onShowLog?.(partOf)}
                    data-cy="debugger-log-trace"
                  >
                    {getLogTitle(partOf)}
                    {stepNumber ? ` · step ${stepNumber}` : ''}
                  </button>
                </dd>
              </>
            )}
            {getLogSource(log) && (
              <>
                <dt>Source</dt>
                <dd>{getLogSource(log)}</dd>
              </>
            )}
            {log.kind && (
              <>
                <dt>Kind</dt>
                <dd>{log.kind}</dd>
              </>
            )}
          </dl>
        )}
        {!trace && hasLogDetails(log) && (
          <>
            <div className="runtime-debugger__section-label">Details</div>
            <CustomJSONViewer absolutePath="error" data={log.error} showPathCopy={false} />
          </>
        )}
      </div>
    </>
  );
};

/**
 * Bottom-panel Debugger: filterable log list on the left, the selected log's details on the right.
 * One page scope applies to every level filter (the sidebar version mixed page-scoped errors with
 * all-page logs).
 */
const RuntimeDebugger = ({ darkMode, onClose, filtersRef }) => {
  const logs = useStore((state) => state.debugger.logs, shallow);
  const clearLogs = useStore((state) => state.debugger.clear, shallow);
  const currentPageId = useStore((state) => state.modules.canvas.currentPageId);
  const pages = useStore((state) => state.modules.canvas.pages, shallow);

  // Remember filters between drawer tabs without keeping the log subscriptions mounted.
  const [scope, setScope] = useState(() => filtersRef?.current?.scope ?? SCOPE_PAGE);
  const [level, setLevel] = useState(() => filtersRef?.current?.level ?? ALL_LEVELS);
  const [query, setQuery] = useState(() => filtersRef?.current?.query ?? '');
  useEffect(() => {
    if (filtersRef) filtersRef.current = { scope, level, query };
  }, [filtersRef, scope, level, query]);
  // The selected row, by its group key: a repeat arriving replaces the group's latest entry, not the selection.
  const [selectedKey, setSelectedKey] = useState(null);
  useRelativeTimeTick();

  const pageNames = useMemo(() => Object.fromEntries((pages ?? []).map((page) => [page.id, page.name])), [pages]);
  const scopedCounts = useMemo(
    () => countLogsByLevel(logs.filter((log) => isLogInScope(log, scope, currentPageId))),
    [logs, scope, currentPageId]
  );
  const visibleLogs = useMemo(
    () => filterLogs(logs, { scope, currentPageId, level, query }),
    [logs, scope, currentPageId, level, query]
  );
  const groups = useMemo(() => groupLogs(visibleLogs), [visibleLogs]);
  const activeGroup = groups.find((group) => group.key === selectedKey) ?? groups[0];
  const activeLog = activeGroup?.log;

  // Opens an entry (a trace step's, or a step's trace): clears the level filter and search when they hide it, then
  // the page scope, and selects its row.
  const listRef = useRef(null);
  const showLog = (target) => {
    let next = { scope, currentPageId, level, query };
    const shown = () => filterLogs([target], next).length > 0;
    if (!shown()) next = { ...next, level: ALL_LEVELS, query: '' };
    if (!shown()) next = { ...next, scope: SCOPE_ALL };
    setLevel(next.level);
    setQuery(next.query);
    setScope(next.scope);
    setSelectedKey(groupKeyOf(target));
  };
  useEffect(() => {
    listRef.current?.querySelector('.is-selected')?.scrollIntoView?.({ block: 'nearest' });
  }, [selectedKey]);

  return (
    <div className={cx('runtime-inspector runtime-debugger', { 'dark-theme': darkMode })} data-cy="runtime-debugger">
      <div className="runtime-inspector__toolbar">
        <label className="runtime-inspector__search">
          <Search size={13} />
          <input
            value={query}
            onChange={(event) => setQuery(event.target.value)}
            placeholder={getRuntimeSearchName('debugger')}
            aria-label={getRuntimeSearchName('debugger')}
            data-cy="debugger-search-input"
          />
          {query && (
            <button type="button" onClick={() => setQuery('')} aria-label="Clear filter">
              <X size={12} />
            </button>
          )}
        </label>
        <div className="runtime-inspector__filters" role="tablist" aria-label="Filter by level">
          {FILTERS.map((item) => (
            <button
              key={item}
              type="button"
              role="tab"
              aria-selected={level === item}
              className={cx('runtime-inspector__filter', {
                'is-active': level === item,
                'is-empty': item !== ALL_LEVELS && scopedCounts[item] === 0,
              })}
              onClick={() => setLevel(item)}
              data-cy={`debugger-filter-${item}`}
            >
              {item === ALL_LEVELS ? 'All' : filterLabel(item)}
              <span className="runtime-debugger__count">{scopedCounts[item]}</span>
            </button>
          ))}
        </div>
        <RuntimeFilterSelect
          value={level}
          onChange={setLevel}
          ariaLabel="Filter by level"
          dataCy="debugger-filter-select"
          options={FILTERS.map((item) => ({
            value: item,
            label: item === ALL_LEVELS ? 'All levels' : filterLabel(item),
            count: scopedCounts[item],
          }))}
        />
        <div className="runtime-debugger__scope" role="radiogroup" aria-label="Page scope">
          {[
            [SCOPE_PAGE, 'This page'],
            [SCOPE_ALL, 'All pages'],
          ].map(([value, label]) => (
            <button
              key={value}
              type="button"
              role="radio"
              aria-checked={scope === value}
              className={cx({ 'is-active': scope === value })}
              onClick={() => setScope(value)}
              data-cy={`debugger-scope-${value}`}
            >
              {label}
            </button>
          ))}
        </div>
        <ToolTip message="Clear logs" placement="top">
          <button
            type="button"
            className="runtime-inspector__icon-btn"
            onClick={clearLogs}
            aria-label="Clear logs"
            data-cy="debugger-clear-button"
          >
            <Trash2 size={14} />
          </button>
        </ToolTip>
        {onClose && <RuntimePanelCloseButton tab="debugger" onClose={onClose} dataCy="debugger-close-button" />}
      </div>

      <div className="runtime-inspector__body">
        <ul className="runtime-debugger__list" aria-label="Logs" ref={listRef}>
          {groups.map(({ key, log, count }) => {
            const logLevel = getLogLevel(log);
            const pageName = scope === SCOPE_ALL && pageNames[log.page];
            // A trace's row leads with what started it (its title); its line under it says how it went.
            const headline = isTraceLog(log) ? getLogTitle(log) : getLogMessage(log) || getLogTitle(log);
            const detail = isTraceLog(log) ? getLogMessage(log) : log.key;
            const sourceLine = `${getLogSource(log) ?? ''}${detail ? ` · ${detail}` : ''}${pageName ? ` · ${pageName}` : ''}`;
            return (
              <li key={key}>
                <button
                  type="button"
                  className={cx('runtime-debugger__row', { 'is-selected': key === activeGroup?.key })}
                  onClick={() => setSelectedKey(key)}
                  data-cy="debugger-log-row"
                >
                  {isTraceLog(log) ? <TraceIcon trace={log.trace} /> : <LevelIcon level={logLevel} />}
                  <span className="runtime-debugger__row-text">
                    <span className="runtime-debugger__row-message" title={headline}>
                      {headline}
                    </span>
                    <span className="runtime-debugger__row-source" title={sourceLine}>
                      {getLogSource(log)}
                      {detail && (
                        <>
                          {' · '}
                          <span>{detail}</span>
                        </>
                      )}
                      {pageName && ` · ${pageName}`}
                    </span>
                  </span>
                  <span className="runtime-debugger__row-meta">
                    {log.timestamp && (
                      <span className="runtime-debugger__row-time" title={formatLogDateTime(log.timestamp)}>
                        {formatLogTime(log.timestamp)}
                      </span>
                    )}
                    {count > 1 && (
                      <span className="runtime-debugger__row-count" title={`Happened ${count} times`}>
                        ×{count}
                      </span>
                    )}
                  </span>
                </button>
              </li>
            );
          })}
          {visibleLogs.length === 0 &&
            (query ? (
              <li>
                <NoMatchesEmptyState term={query} onClearSearch={() => setQuery('')} />
              </li>
            ) : (
              <li className="runtime-inspector__muted">{logs.length ? 'No logs match' : 'No logs yet'}</li>
            ))}
        </ul>

        <section className="runtime-inspector__detail" aria-label="Selected log">
          {activeLog ? (
            <LogDetail
              key={activeGroup.key}
              log={activeLog}
              pageName={pageNames[activeLog.page]}
              count={activeGroup.count}
              firstTimestamp={activeGroup.firstTimestamp}
              onShowLog={showLog}
            />
          ) : (
            <div className="runtime-inspector__empty">
              <ListChecks size={18} />
              <span>{scope === SCOPE_PAGE ? 'No logs on this page' : 'No logs yet'}</span>
            </div>
          )}
        </section>
      </div>
    </div>
  );
};

export default RuntimeDebugger;
