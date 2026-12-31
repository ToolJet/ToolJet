import React, { useEffect, useMemo, useRef, useState } from 'react';
import * as Tabs from '@radix-ui/react-tabs';
import {
  Activity,
  AlertTriangle,
  ArrowUpRight,
  Braces,
  ChartGantt,
  ChevronDown,
  ChevronRight,
  Database,
  GitFork,
  Lightbulb,
  Monitor,
  MousePointerClick,
  Zap,
} from 'lucide-react';
import { Tooltip, TooltipContent, TooltipProvider, TooltipTrigger } from '@/components/ui/Rocket/Tooltip/Tooltip';
import PanelEmptyState from '@/AppBuilder/Shared/Panel/PanelEmptyState';
import { querySource } from '@/AppBuilder/_stores/utils/logSource';
import { analyze, describeOverlap, time } from './analysis';
import { usageFindings } from './usageFindings';
import './performanceResults.scss';

const STATUS = { success: 'Success', error: 'Error', pending: 'Pending at stop', cancelled: 'Cancelled' };
const isQuery = (item) => item.type === 'query';
const segmentsOf = (item) => item.rows ?? [item.row];
const canvas = (moduleId) => !moduleId || moduleId === 'canvas';

function iconFor(item) {
  if (item.type === 'query') return item.kind === 'js' ? [Braces, 'js'] : [Database, 'query'];
  if (item.type === 'actions') return [Zap, 'event'];
  if (item.type === 'busy') return [Activity, 'busy'];
  return item.row.kind === 'input' ? [MousePointerClick, 'input'] : [Monitor, 'screen'];
}

function itemLabel(item) {
  if (item.type === 'actions') {
    const single = item.rows.length === 1 && item.rows[0];
    const action = single ? actionLabel(single) : `${item.rows.length} actions`;
    return item.trigger ? `${item.trigger} → ${action}` : action;
  }
  if (item.runNumber) return `${item.name} · Run ${item.runNumber}`;
  return item.name;
}

const actionLabel = (row) => (row.detail ? `${row.name} · ${row.detail}` : row.name);

function itemTime(item) {
  if (item.type === 'marker') return time(item.start);
  if (item.row) return time(item.row.duration);
  return item.rows.length === 1 ? time(item.rows[0].duration) : `${item.rows.length} actions`;
}

const Metric = ({ metric, onSelect }) => {
  const Tag = metric.target ? 'button' : 'div';
  const unavailable = /^(Unavailable|Unsupported|None observed)$/.test(metric.value);
  return (
    <Tag
      className="perf-metric"
      title={metric.hint}
      data-metric={metric.id}
      {...(metric.target && { type: 'button', onClick: () => onSelect({ key: metric.target }) })}
    >
      <span>
        {metric.label}
        {metric.warning && <AlertTriangle size={13} aria-hidden="true" />}
      </span>
      <strong className={unavailable ? 'perf-unavailable' : undefined}>{metric.value}</strong>
      <small>{metric.note}</small>
    </Tag>
  );
};

const Notes = ({ analysis, recording, surface }) => {
  const notes = [];
  if (analysis.incomplete.length) {
    notes.push(['warning', `Incomplete result: ${analysis.incomplete.join(', ')}. Counts and timings may be partial.`]);
  }
  if (recording.isCodeMode) {
    notes.push([
      'info',
      'In Code Mode, the React app runs in an isolated frame. Browser tasks inside it may go unobserved.',
    ]);
  }
  if (surface === 'editor') {
    notes.push(['info', 'This Preview shares the browser with the editor. For timings, record in standalone Preview.']);
  }
  if (!notes.length) return null;
  return (
    <div className="perf-notes">
      {notes.map(([tone, text]) => (
        <div key={text} role="status" className="perf-note" data-tone={tone}>
          {text}
        </div>
      ))}
    </div>
  );
};

const Findings = ({ findings, inspected, onInspect }) => (
  <section className="perf-findings" aria-label="Findings" data-cy="performance-findings">
    {findings.map((finding) => (
      <div key={finding.id} className="perf-finding" data-finding={finding.id.split(':')[0]}>
        <Lightbulb size={14} aria-hidden="true" />
        <div>
          <strong>{finding.title}</strong>
          <span>{finding.evidence}</span>
          {finding.names &&
            (finding.names.length > 5 ? (
              <details>
                <summary>View all {finding.names.length} names</summary>
                {finding.names.join(', ')}
              </details>
            ) : (
              <span>{finding.names.join(', ')}</span>
            ))}
          <span className="perf-next">{finding.next}</span>
        </div>
        {finding.target && (
          <button type="button" aria-pressed={inspected === finding.id} onClick={() => onInspect(finding)}>
            Inspect
          </button>
        )}
      </div>
    ))}
  </section>
);

const Track = ({ segments, percent }) => (
  <span className="perf-track" aria-hidden="true">
    {segments.map((row) => (
      <span key={row.id} style={{ left: percent(row.start), width: percent(row.duration) }} />
    ))}
  </span>
);

// Measure only the hovered or focused row, including the optional second line.
const TimelineButton = ({ label, trigger, icon, buttonRef, children, ...props }) => {
  const text = useRef(null);
  const subtitle = useRef(null);
  const [open, setOpen] = useState(false);
  const onOpenChange = (next) => {
    setOpen(next && [text.current, subtitle.current].some((node) => node && node.scrollWidth > node.clientWidth));
  };

  return (
    <Tooltip open={open} onOpenChange={onOpenChange}>
      <TooltipTrigger asChild>
        <button type="button" ref={buttonRef} {...props}>
          {icon}
          <span ref={text}>
            {label}
            {trigger && (
              <small ref={subtitle} className="perf-run-trigger">
                {trigger}
              </small>
            )}
          </span>
          {children}
        </button>
      </TooltipTrigger>
      <TooltipContent side="top" sideOffset={7} showArrow={false} className="app-builder-tooltip perf-label-tooltip">
        {trigger ? `${label} · ${trigger}` : label}
      </TooltipContent>
    </Tooltip>
  );
};

const Timeline = ({ items, duration, selection, expanded, onToggle, onSelect }) => {
  const active = useRef(null);
  useEffect(() => {
    active.current?.scrollIntoView?.({ block: 'nearest', container: 'nearest' });
  }, [selection]);
  const percent = (ms) => Math.min(100, (ms / (duration || 1)) * 100) + '%';
  return (
    <section className="perf-timeline" aria-label="Performance timeline">
      <div className="perf-grid perf-heading" aria-hidden="true">
        Activity
        <span className="perf-scale">
          {[0, 1, 2, 3, 4].map((i) => (
            <span key={i}>{i ? time((duration * i) / 4) : '0'}</span>
          ))}
        </span>
        <span className="tw-text-right">Time</span>
      </div>
      {items.map((item) => {
        const [Icon, kind] = iconFor(item);
        const segments = segmentsOf(item);
        const groupable = item.type === 'actions' && segments.length > 1;
        const trigger = item.runNumber && item.row.trigger;
        const open = expanded.has(item.key);
        const label = itemLabel(item);
        const isSelected = selection.key === item.key && selection.rowId == null;
        const warn = segments.some((row) => row.status === 'error' || row.status === 'pending');
        return (
          <React.Fragment key={item.key}>
            <div className="perf-grid perf-row" data-kind={kind} aria-current={isSelected || undefined}>
              <span className="perf-name">
                {groupable ? (
                  <button
                    type="button"
                    className="perf-toggle"
                    aria-expanded={open}
                    aria-label={`${open ? 'Collapse' : 'Expand'} ${label}`}
                    onClick={() => onToggle(item.key)}
                  >
                    {open ? <ChevronDown size={13} /> : <ChevronRight size={13} />}
                  </button>
                ) : (
                  <span className="perf-toggle-space" />
                )}
                <TimelineButton
                  label={label}
                  trigger={trigger}
                  icon={<Icon size={14} aria-hidden="true" />}
                  className="perf-select"
                  buttonRef={isSelected ? active : null}
                  aria-pressed={isSelected}
                  onClick={() => onSelect({ key: item.key })}
                >
                  {warn && <AlertTriangle size={13} aria-hidden="true" className="perf-warning" />}
                </TimelineButton>
              </span>
              <Track segments={segments} percent={percent} />
              <span className="tw-text-right">{itemTime(item)}</span>
            </div>
            {open &&
              segments.map((row) => {
                const rowSelected = selection.key === item.key && selection.rowId === row.id;
                const name = actionLabel(row);
                return (
                  <div key={row.id} className="perf-grid perf-row perf-subrow" data-kind={kind}>
                    <span className="perf-name">
                      <TimelineButton
                        label={name}
                        className="perf-select"
                        buttonRef={rowSelected ? active : null}
                        aria-pressed={rowSelected}
                        onClick={() => onSelect({ key: item.key, rowId: row.id })}
                      >
                        {row.status !== 'success' && row.kind !== 'busy' && (
                          <span className="perf-status" data-status={row.status}>
                            {STATUS[row.status]}
                          </span>
                        )}
                      </TimelineButton>
                    </span>
                    <Track segments={[row]} percent={percent} />
                    <span className="tw-text-right">{time(row.duration)}</span>
                  </div>
                );
              })}
          </React.Fragment>
        );
      })}
    </section>
  );
};

const Field = ({ label, children, note }) => (
  <div className="perf-field">
    <div className="perf-caption">{label}</div>
    <div>
      {children}
      {note && <span className="perf-caption"> · {note}</span>}
    </div>
  </div>
);

const Status = ({ status }) => (
  <span className="perf-status" data-status={status}>
    {STATUS[status]}
  </span>
);

const Breakdown = ({ run, isCodeMode }) => {
  const timing = run.timing ?? {};
  return (
    <div className="perf-breakdown" aria-label="Query timing">
      <Field label="Client elapsed" note="start to stored result">
        {run.status === 'pending' ? 'Incomplete' : time(run.duration)}
      </Field>
      {timing.request != null && (
        <Field label="Request" note="measured in this browser">
          {time(timing.request)}
        </Field>
      )}
      {timing.server != null && (
        <Field label="Server connector run" note="reported by the server, within the request">
          {time(timing.server)}
        </Field>
      )}
      {timing.transform != null && <Field label="Transformation">{time(timing.transform)}</Field>}
      {timing.request == null && run.status !== 'pending' && (
        <span className="perf-caption">
          {run.kind === 'js' ? 'RunJS runs in this browser.' : 'No request timing for this query type.'}
        </span>
      )}
      {!isCodeMode && <span className="perf-caption">Success actions run afterwards and are listed separately.</span>}
    </div>
  );
};

const Actions = ({ children }) => <div className="perf-actions">{children}</div>;
const Jump = ({ onClick, children, icon: Icon = ArrowUpRight }) => (
  <button type="button" className="perf-jump" onClick={onClick}>
    {children} <Icon size={13} aria-hidden="true" />
  </button>
);

// Link by recording-local row ID. Two runs of the same query can finish in either order.
const ParentRun = ({ parent, onSelect }) => {
  if (!parent) return null;
  return (
    <div className="perf-links">
      <button type="button" onClick={() => onSelect({ key: parent.key })}>
        From {itemLabel(parent)}
      </button>
    </div>
  );
};

const Details = ({ selection, analysis, recording, nav, onSelect }) => {
  const { items, byRowId } = analysis;
  const item = items.find((candidate) => candidate.key === selection.key);
  if (!item) return null;
  const [Icon, kind] = iconFor(item);

  if (item.type === 'marker') {
    return (
      <Panel title={item.row.kind === 'input' ? 'Interaction' : 'Screen'} kind={kind}>
        <div className="perf-name">
          <Icon size={15} aria-hidden="true" />
          <strong>{item.name}</strong>
        </div>
        <Field label="At">{time(item.start)}</Field>
        {item.row.kind === 'input' ? (
          <span>
            The recording starts at this first input.
            {recording.inputs > 1 ? ` ${recording.inputs - 1} more inputs followed and are counted, not listed.` : ''}
          </span>
        ) : (
          <span>The screen first had a chance to paint. Data and controls may still be loading.</span>
        )}
      </Panel>
    );
  }

  if (item.type === 'busy') {
    const task = item.row;
    const related = describeOverlap(task, items);
    return (
      <Panel title="Main thread" kind="busy">
        <div className="perf-name">
          <Icon size={15} aria-hidden="true" />
          <strong>Browser task</strong>
        </div>
        <div className="perf-times">
          <Field label="Started at">{time(task.start)}</Field>
          <Field label="Blocked for">{time(task.duration)}</Field>
        </div>
        <span>
          A long task can delay input and painting. Overlap alone does not establish a cause.
          {recording.isCodeMode ? ' Work inside the isolated app frame may not be observed.' : ''}
        </span>
        {related.length > 0 && (
          <div>
            <div className="perf-caption">Active during this task</div>
            <div className="perf-links">
              {related.map(({ item: other, count }) => (
                <button key={other.key} type="button" onClick={() => onSelect({ key: other.key })}>
                  {itemLabel(other)}
                  {count > 1 ? ` (${count})` : ''}
                </button>
              ))}
            </div>
          </div>
        )}
      </Panel>
    );
  }

  if (isQuery(item)) {
    const run = item.row;
    const hasQuery =
      canvas(item.moduleId) &&
      item.entityId &&
      (nav.onOpenQuery || nav.onViewDependencies) &&
      nav.canOpenSource(querySource(item.entityId));
    const hasAction = canvas(item.moduleId) && nav.onOpenAction && run.source && nav.canOpenSource(run.source);
    const followUps = items.filter((other) =>
      isQuery(other) ? other.row.parent === run.id : other.type === 'actions' && other.parent === run.id
    );
    return (
      <Panel title={item.kind === 'js' ? 'RunJS' : 'Managed query'} kind={kind}>
        <div className="perf-name">
          <Icon size={15} aria-hidden="true" />
          <strong>{item.name}</strong>
          <Status status={run.status} />
        </div>
        <div className="perf-times">
          <Field label={item.runNumber ? `Run ${item.runNumber} started at` : 'Started at'}>{time(run.start)}</Field>
          <Field label="Triggered by">{run.trigger || 'Unknown'}</Field>
        </div>
        <Breakdown run={run} isCodeMode={recording.isCodeMode} />
        <ParentRun parent={byRowId.get(run.parent)} onSelect={onSelect} />
        {followUps.length > 0 && (
          <div className="perf-links">
            {followUps.map((other) => (
              <button key={other.key} type="button" onClick={() => onSelect({ key: other.key })}>
                Then: {itemLabel(other)}
              </button>
            ))}
          </div>
        )}
        {!canvas(item.moduleId) && <Field label="Module instance">{item.moduleId}</Field>}
        {(hasQuery || hasAction) && (
          <Actions>
            {hasQuery && nav.onOpenQuery && <Jump onClick={() => nav.onOpenQuery(item)}>Open query</Jump>}
            {hasAction && <Jump onClick={() => nav.onOpenAction(run.source)}>Open action</Jump>}
            {hasQuery && nav.onViewDependencies && (
              <Jump icon={GitFork} onClick={() => nav.onViewDependencies({ kind: 'query', id: item.entityId })}>
                View dependencies
              </Jump>
            )}
          </Actions>
        )}
        {hasQuery && nav.onViewDependencies && (
          <span className="perf-caption">Dependencies show configured references, not measured work.</span>
        )}
      </Panel>
    );
  }

  // Action group
  const parent = Number.isInteger(item.parent) ? byRowId.get(item.parent) : null;
  const selectedRow = item.rows.length === 1 ? item.rows[0] : item.rows.find((row) => row.id === selection.rowId);
  const variableScope = (row) => (['set-page-variable', 'unset-page-variable'].includes(row.actionId) ? 'page' : 'app');
  return (
    <Panel title="Actions" kind="event">
      <div className="perf-name">
        <Icon size={15} aria-hidden="true" />
        <strong>{item.trigger || 'Configured actions'}</strong>
      </div>
      <div className="perf-times">
        <Field label="First action at">{time(item.start)}</Field>
        <Field label="Last finished at">{time(item.end)}</Field>
      </div>
      <ParentRun parent={parent} onSelect={onSelect} />
      {nav.onOpenAction &&
        selectedRow?.source &&
        canvas(selectedRow.moduleId) &&
        nav.canOpenSource(selectedRow.source) && (
          <Actions>
            <Jump onClick={() => nav.onOpenAction(selectedRow.source)}>Open action</Jump>
          </Actions>
        )}
      <ol className="perf-action-list">
        {item.rows.map((row) => (
          <li key={row.id} aria-current={row === selectedRow || undefined}>
            <span>{actionLabel(row)}</span>
            <span className="perf-caption">
              {time(row.start)} · {time(row.duration)}
            </span>
            {row.status !== 'success' && <Status status={row.status} />}
            {nav.onViewDependencies && canvas(row.moduleId) && row.detail && (
              <button
                type="button"
                aria-label={`View dependencies of ${row.detail}`}
                onClick={() => nav.onViewDependencies({ kind: 'variable', id: `${variableScope(row)}:${row.detail}` })}
              >
                <GitFork size={12} aria-hidden="true" />
              </button>
            )}
          </li>
        ))}
      </ol>
      <span className="perf-caption">
        An action’s time covers its own call. Updates it schedules, such as component renders, happen afterwards.
      </span>
    </Panel>
  );
};

const WIDTH_KEY = 'tooljetProfilerDetailsWidth';
const MIN_DETAILS = 220;
const MIN_TIMELINE = 280;

function storedWidth() {
  try {
    const value = Number(window.sessionStorage.getItem(WIDTH_KEY));
    return value > 0 ? value : null;
  } catch {
    return null;
  }
}

// Moves the boundary between timeline and details. The value is the details width; the timeline takes the rest.
const PaneDivider = ({ panes, width, onChange }) => {
  const drag = useRef(null);
  const maxWidth = () => Math.max(MIN_DETAILS, panes.current.getBoundingClientRect().width - MIN_TIMELINE);
  const clamp = (value) => Math.round(Math.min(maxWidth(), Math.max(MIN_DETAILS, value)));
  // A narrower editor can cap the saved width before the user next touches the divider.
  const current = () => clamp(width ?? panes.current.querySelector('.perf-details').getBoundingClientRect().width);
  const STEP = { ArrowLeft: 16, ArrowRight: -16, PageUp: 80, PageDown: -80 };
  const onKeyDown = (event) => {
    let next = null;
    if (event.key in STEP) next = current() + STEP[event.key];
    else if (event.key === 'Home') next = maxWidth();
    else if (event.key === 'End') next = MIN_DETAILS;
    if (next == null) return;
    event.preventDefault();
    onChange(clamp(next));
  };
  const onPointerDown = (event) => {
    if (event.button !== 0 || drag.current) return;
    event.preventDefault();
    event.currentTarget.setPointerCapture(event.pointerId);
    const startWidth = current();
    drag.current = { id: event.pointerId, startX: event.clientX, startWidth, value: startWidth };
  };
  const move = (event) => {
    const active = drag.current;
    if (!active || active.id !== event.pointerId) return;
    active.value = clamp(active.startWidth + active.startX - event.clientX);
    // Keep the rows mounted and avoid writing to session storage on every pointer move.
    panes.current.style.setProperty('--perf-details-width', active.value + 'px');
  };
  const end = (event) => {
    const active = drag.current;
    if (!active || active.id !== event.pointerId) return;
    if (event.type === 'pointerup') move(event);
    drag.current = null;
    onChange(active.value);
  };
  return (
    <div
      role="separator"
      aria-orientation="vertical"
      aria-label="Resize timeline"
      aria-valuemin={MIN_DETAILS}
      aria-valuenow={width ?? undefined}
      tabIndex={0}
      className="perf-divider"
      onKeyDown={onKeyDown}
      onPointerDown={onPointerDown}
      onPointerMove={move}
      onPointerUp={end}
      onPointerCancel={end}
      onLostPointerCapture={end}
    />
  );
};

// Focusable so Inspect can move the reader to the evidence it selected.
const Panel = ({ title, kind, children }) => (
  <section className="perf-details" aria-label="Activity details" data-kind={kind} tabIndex={-1}>
    <div className="perf-heading">{title}</div>
    <div className="perf-info">{children}</div>
  </section>
);

export default function PerformanceResults({
  recording,
  surface = 'preview',
  getAppState,
  canOpenSource = () => true,
  onOpenQuery,
  onOpenAction,
  onViewDependencies,
}) {
  const analysis = useMemo(() => {
    const result = analyze(recording);
    if (getAppState && !recording.isCodeMode) result.findings.push(...usageFindings(getAppState(), recording));
    return result;
  }, [recording, getAppState]);
  const [activeTab, setActiveTab] = useState('timeline');
  const [selection, setSelection] = useState(null);
  const [expanded, setExpanded] = useState(() => new Set());
  const [inspected, setInspected] = useState(null);
  const [focusDetails, setFocusDetails] = useState(0);
  const root = useRef(null);
  const panes = useRef(null);
  const [detailsWidth, setDetailsWidth] = useState(storedWidth);
  const resizeDetails = (value) => {
    setDetailsWidth(value);
    try {
      window.sessionStorage.setItem(WIDTH_KEY, String(value));
    } catch {
      // The split resets on the next visit.
    }
  };
  const valid = (candidate) => candidate?.key && analysis.items.some((item) => item.key === candidate.key);
  const current = valid(selection) ? selection : { key: analysis.items[0]?.key };
  const select = (next) => {
    if (!valid(next)) return;
    setActiveTab('timeline');
    if (next.rowId != null) setExpanded((open) => new Set(open).add(next.key));
    setSelection(next);
    setInspected(null);
  };
  // Details remount per selection, so focus after the commit; focusing also scrolls them into view.
  useEffect(() => {
    if (focusDetails) root.current?.querySelector('.perf-details')?.focus();
  }, [focusDetails]);
  const inspect = (finding) => {
    select({ key: finding.target });
    setInspected(finding.id);
    setFocusDetails((n) => n + 1);
  };
  const toggle = (key) =>
    setExpanded((open) => {
      const next = new Set(open);
      next.has(key) ? next.delete(key) : next.add(key);
      return next;
    });
  const nav = { canOpenSource, onOpenQuery, onOpenAction, onViewDependencies };
  const empty = !analysis.items.length;

  return (
    <Tabs.Root
      className="performance-results"
      data-cy="performance-results"
      ref={root}
      value={activeTab}
      onValueChange={setActiveTab}
    >
      <Notes analysis={analysis} recording={recording} surface={surface} />
      <div role="group" aria-label="Recording summary" className="perf-summary">
        {analysis.metrics.map((metric) => (
          <Metric key={metric.id} metric={metric} onSelect={select} />
        ))}
      </div>
      <Tabs.List className="perf-tabs" aria-label="Performance results">
        <Tabs.Trigger value="timeline">
          <ChartGantt size={14} aria-hidden="true" />
          Timeline
        </Tabs.Trigger>
        <Tabs.Trigger value="suggestions">
          <Lightbulb size={14} aria-hidden="true" />
          Suggestions
          {analysis.findings.length > 0 && <span aria-hidden="true">{analysis.findings.length}</span>}
        </Tabs.Trigger>
      </Tabs.List>
      {/* Keep the selected run, expanded actions and scroll positions when changing tabs. */}
      <Tabs.Content className="perf-view" value="suggestions" forceMount hidden={activeTab !== 'suggestions'}>
        {analysis.findings.length ? (
          <Findings findings={analysis.findings} inspected={inspected} onInspect={inspect} />
        ) : (
          <PanelEmptyState icon={<Lightbulb size={20} />} title="No suggestions for this recording" />
        )}
      </Tabs.Content>
      <Tabs.Content className="perf-view" value="timeline" forceMount hidden={activeTab !== 'timeline'}>
        {empty ? (
          <PanelEmptyState
            icon={<Activity size={20} />}
            title="No activity recorded"
            description="Try recording again while interacting with the app."
          />
        ) : (
          <div
            className="perf-panes"
            ref={panes}
            style={detailsWidth ? { '--perf-details-width': `${detailsWidth}px` } : undefined}
          >
            <div className="perf-scroll">
              <TooltipProvider delayDuration={450}>
                <Timeline
                  items={analysis.items}
                  duration={recording.duration}
                  selection={current}
                  expanded={expanded}
                  onToggle={toggle}
                  onSelect={select}
                />
              </TooltipProvider>
            </div>
            <PaneDivider panes={panes} width={detailsWidth} onChange={resizeDetails} />
            <Details
              key={current.key + ':' + current.rowId}
              selection={current}
              analysis={analysis}
              recording={recording}
              nav={nav}
              onSelect={select}
            />
          </div>
        )}
      </Tabs.Content>
    </Tabs.Root>
  );
}
