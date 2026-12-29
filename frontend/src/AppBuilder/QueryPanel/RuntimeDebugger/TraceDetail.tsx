import React, { useEffect, useState } from 'react';
import cx from 'classnames';
import {
  AlertTriangle,
  Ban,
  CircleCheck,
  CircleDashed,
  CircleSlash,
  CircleX,
  Database,
  FileCode2,
  FileText,
  Hourglass,
  Loader2,
  MousePointerClick,
  ScrollText,
  SkipForward,
  Timer,
  Zap,
} from 'lucide-react';
import type { LucideIcon } from 'lucide-react';

import useStore from '@/AppBuilder/_stores/store';
import { formatDuration, traceOutcome } from '@/AppBuilder/_stores/utils/trace';
import type { Trace, TraceTriggerKind } from '@/AppBuilder/_stores/utils/trace';
import { canNavigateTo, navigateToLog } from './navigateToLog';
import { formatElapsed, STATUS_LABELS, stepLinks, traceRows } from './traceView';
import type { RowStatus, StepLink, TraceRow } from './traceView';
import { findStepLog, formatLogDateTime } from './runtimeDebuggerUtils';

/*
  A trace's details in the Debugger: what happened, step by step, with why a step was skipped, failed, waits or was
  delayed, warnings with how to get the intended result, and the values that changed while it ran.
*/

const STATUS_ICONS: Record<RowStatus, LucideIcon> = {
  running: Loader2,
  ok: CircleCheck,
  failed: CircleX,
  skipped: SkipForward,
  waiting: Hourglass,
  delayed: Timer,
  cancelled: Ban,
  notStarted: CircleDashed,
  notRun: CircleSlash,
};

const TRIGGER_ICONS: Record<TraceTriggerKind, LucideIcon> = {
  event: MousePointerClick,
  interaction: MousePointerClick,
  pageLoad: FileText,
  query: Zap,
};

/** A trace's icon in the list: what started it, coloured by how it went. */
export const TraceIcon = ({ trace }: { trace: Trace }) => {
  const Icon = TRIGGER_ICONS[trace?.trigger?.kind] ?? MousePointerClick;
  return (
    <Icon
      size={14}
      className={cx('runtime-debugger__level runtime-debugger__trace-icon', `is-${traceOutcome(trace)}`)}
      aria-label="Trace"
    />
  );
};

const LINK_ICONS: Record<StepLink['kind'], LucideIcon> = {
  action: Zap,
  query: Database,
  code: FileCode2,
  line: FileCode2,
};

/** How long something has been running, counting while it is shown: tells a slow query from a stuck one. */
const Elapsed = ({ since }: { since: number }) => {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    setNow(Date.now());
    const timer = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(timer);
  }, [since]);
  return <>{formatElapsed(now - since)}</>;
};

/** A small button under a step: what it opens, with an icon. */
const StepButton = ({
  icon: Icon,
  label,
  title,
  onClick,
  cy,
}: {
  icon: LucideIcon;
  label: string;
  title: string;
  onClick: () => void;
  cy: string;
}) => (
  <button type="button" className="runtime-debugger__step-button" onClick={onClick} title={title} data-cy={cy}>
    <Icon size={12} aria-hidden="true" />
    {label}
  </button>
);

/** A place a step links to (its action, query or line), while it still exists. */
const StepLinkButton = ({ link }: { link: StepLink }) => {
  // The App Builder store is untyped JS.
  const exists = useStore((state: any) => canNavigateTo(state, link.target));
  if (!exists) return null;
  return (
    <StepButton
      icon={LINK_ICONS[link.kind]}
      label={link.short}
      title={link.label}
      onClick={() => navigateToLog(link.target)}
      cy="debugger-trace-step-link"
    />
  );
};

/** A Debugger entry, as the store keeps it (untyped JS). */
type DebuggerLog = Record<string, any>;

interface StepRowProps {
  row: TraceRow;
  /** The entry the step made (its error, console output, query result), if any. */
  entry?: DebuggerLog;
  onShowLog?: (log: DebuggerLog) => void;
}

/**
 * One step of the timeline: its status on the line, its name and duration, what happened, and buttons for the entry
 * it made and the places it links to, all under the step.
 */
const StepRow = ({ row, entry, onShowLog }: StepRowProps) => {
  const [showFix, setShowFix] = useState(false);
  const { step } = row;
  const Icon = STATUS_ICONS[step.status];
  const toCome = step.status === 'notStarted' || step.status === 'notRun';
  const details = [step.summary, step.reason, ...row.notes].filter(Boolean).join(' · ');
  const links = stepLinks(step);
  const showLog = entry && onShowLog ? () => onShowLog(entry) : null;

  return (
    <li
      className={cx('runtime-debugger__step', `is-${step.status}`)}
      style={{ marginLeft: row.depth * 24 }}
      data-cy="debugger-trace-step"
    >
      <span className="runtime-debugger__step-rail" aria-hidden="true">
        <Icon
          size={14}
          className={cx('runtime-debugger__step-status', `is-${step.status}`, {
            'tw-animate-spin': step.status === 'running',
          })}
        />
      </span>
      <div className="runtime-debugger__step-content">
        {row.groupLabel && <div className="runtime-debugger__step-group">{row.groupLabel}</div>}
        <div className="runtime-debugger__step-line">
          <span className="runtime-debugger__step-number">{row.number}</span>
          <span className="runtime-debugger__step-label" title={step.label}>
            {step.label}
          </span>
          {row.duration && <span className="runtime-debugger__step-duration">{row.duration}</span>}
          {row.slowest && <span className="runtime-debugger__badge is-warning">slowest</span>}
          {step.status === 'running' ? (
            <span className="runtime-debugger__step-duration">
              {STATUS_LABELS.running} · <Elapsed since={step.startedAt} />
            </span>
          ) : (
            <span className={toCome ? 'runtime-debugger__step-duration' : 'tw-sr-only'}>
              {STATUS_LABELS[step.status]}
            </span>
          )}
        </div>
        {details && (
          <div className={cx('runtime-debugger__step-detail', `is-${step.status}`)}>
            {['failed', 'skipped', 'cancelled'].includes(step.status) && `${STATUS_LABELS[step.status]}: `}
            {details}
          </div>
        )}
        {step.condition && <div className="runtime-debugger__step-detail">{step.condition}</div>}
        {row.warning && (
          <div className="runtime-debugger__step-warning" data-cy="debugger-trace-warning">
            <AlertTriangle size={12} />
            <span>{row.warning.text}</span>
            <button type="button" className="runtime-debugger__step-link" onClick={() => setShowFix((open) => !open)}>
              {showFix ? 'Hide' : 'How to stop this'}
            </button>
            {showFix && (
              <p className="runtime-debugger__step-fix" data-cy="debugger-trace-fix">
                {row.warning.fix}
              </p>
            )}
          </div>
        )}
        {(showLog || links.length > 0) && (
          <div className="runtime-debugger__step-buttons">
            {showLog && (
              <StepButton
                icon={ScrollText}
                label="Log"
                title="Show this step's log"
                onClick={showLog}
                cy="debugger-trace-step-log"
              />
            )}
            {links.map((link) => (
              <StepLinkButton key={link.label} link={link} />
            ))}
          </div>
        )}
      </div>
    </li>
  );
};

interface TraceDetailProps {
  trace: Trace;
  /** The trace entry's id, which the entries its steps made name. */
  traceId?: string;
  pageName?: string;
  /** Opens an entry a step made, in the Debugger's list. */
  onShowLog?: (log: DebuggerLog) => void;
}

/** The body of a trace's details: when it ran, its steps and the values that changed while it ran. */
const TraceDetail = ({ trace, traceId, pageName, onShowLog }: TraceDetailProps) => {
  const rows = traceRows(trace);
  const logs: DebuggerLog[] = useStore((state: any) => state.debugger.logs);
  const took = trace.endedAt !== undefined ? formatDuration(trace.endedAt - trace.startedAt) : undefined;
  return (
    <div className="runtime-debugger__trace" data-cy="debugger-trace">
      <dl className="runtime-debugger__meta">
        <dt>Time</dt>
        <dd>{formatLogDateTime(new Date(trace.startedAt).toISOString())}</dd>
        <dt>{trace.trigger.kind === 'pageLoad' ? 'Ready in' : 'Took'}</dt>
        <dd>
          {trace.status === 'running' ? (
            <>
              Still running · <Elapsed since={trace.startedAt} />
            </>
          ) : (
            took
          )}
        </dd>
        {pageName && (
          <>
            <dt>Page</dt>
            <dd>{pageName}</dd>
          </>
        )}
      </dl>

      <div className="runtime-debugger__section-label">Steps</div>
      {rows.length ? (
        <ol className="runtime-debugger__steps" aria-label="Steps">
          {rows.map((row) => (
            <StepRow
              key={row.step.id}
              row={row}
              entry={traceId ? findStepLog(logs, traceId, row.step.id) : undefined}
              onShowLog={onShowLog}
            />
          ))}
        </ol>
      ) : (
        <p className="runtime-debugger__message">
          {trace.trigger.kind === 'interaction'
            ? "The app's code didn't ask ToolJet to do anything: no query, navigation or event."
            : 'Nothing ran.'}
        </p>
      )}
      {trace.truncated && <p className="runtime-debugger__muted-note">Later steps were left out.</p>}

      {trace.changes.length > 0 && (
        <>
          <div className="runtime-debugger__section-label">Values changed while it ran</div>
          <dl className="runtime-debugger__changes" data-cy="debugger-trace-changes">
            {trace.changes.map((change) => (
              <React.Fragment key={change.path}>
                <dt title={change.path}>{change.path}</dt>
                <dd>
                  <span className="runtime-debugger__change-before">{change.before}</span>
                  <span aria-hidden="true"> → </span>
                  <span className="runtime-debugger__change-after">{change.after}</span>
                </dd>
              </React.Fragment>
            ))}
          </dl>
          {trace.moreChanges ? <p className="runtime-debugger__muted-note">and {trace.moreChanges} more</p> : null}
        </>
      )}
    </div>
  );
};

export default TraceDetail;
