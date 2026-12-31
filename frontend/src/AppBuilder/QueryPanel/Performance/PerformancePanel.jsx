import React, { lazy, Suspense, useId, useLayoutEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { useHref } from 'react-router-dom';
import { Activity, ArrowLeft, RotateCw, Square, Trash2 } from 'lucide-react';
import { useAppPreviewLink } from '@/_hooks/useAppPreviewLink';
import useStore from '@/AppBuilder/_stores/store';
import { querySource } from '@/AppBuilder/_stores/utils/logSource';
import { canNavigateTo, navigateToLog } from '../RuntimeDebugger/navigateToLog';
import RuntimePanelCloseButton from '@/AppBuilder/QueryPanel/RuntimePanelCloseButton';
import './performancePanel.scss';

// The timeline and its analysis load only after a recording exists.
const PerformanceResults = lazy(() => import('./PerformanceResults'));

const WAIT_MS = 30000;
const INTERACTION_LIMIT_MS = 120000;
const RELOAD_WARNING =
  'Preview reloads this draft and runs its startup queries and actions again, including any that write data, in the selected environment.';

const PageLoadButton = (props) => (
  <button type="button" className="perf-load" {...props}>
    <RotateCw size={14} aria-hidden="true" />
    Record page load
  </button>
);

export default function PerformancePanel({ onClose, recording, onRecording, previewBottom = 30 }) {
  const link = useAppPreviewLink();
  const url = useHref(link || '/');
  const previewEnabled = Boolean(link && new URLSearchParams(link.split('?')[1]).get('version'));
  const isCodeMode = useStore((s) => s.appStore.modules.canvas.app.buildMode === 'code');
  const [session, setSession] = useState(null);
  const [phase, setPhase] = useState('');
  const [message, setMessage] = useState('');
  const [confirm, setConfirm] = useState(null);
  const warningId = useId();
  const frame = useRef(null);
  const stop = useRef(null);
  const next = useRef(0);
  const onResult = useRef(onRecording);
  onResult.current = onRecording;
  const closePreview = () => {
    setSession(null);
    setPhase('');
    setMessage('');
  };
  const open = (type) => {
    setConfirm(null);
    setMessage('');
    setPhase('Opening Preview…');
    setSession({ type, url, key: ++next.current });
  };

  useLayoutEffect(() => {
    if (!session) return;
    const element = frame.current;
    let api;
    let finished = false;
    const started = performance.now();
    let firstInput = null;
    const finish = (notice = '', endedBy = 'stop') => {
      if (finished) return;
      const result = api?.stop(endedBy);
      finished = true;
      window.clearInterval(poll);
      stop.current = null;
      element.removeEventListener('tooljet:profile', connect);
      setPhase('');
      if (result) {
        // Detach records from the iframe's JS realm before the preview can be removed.
        onResult.current(structuredClone(result));
        setMessage(notice);
      } else {
        setSession(null);
        setMessage(
          notice ||
            (session.type === 'load'
              ? 'Preview had not started recording. Try again.'
              : 'No interaction captured. Try clicking or typing in Preview.')
        );
      }
    };
    const connect = (event) => {
      if (event.target !== element || finished) return;
      api?.cancel();
      api = event.detail;
      api.start(session.type, isCodeMode);
      setPhase(session.type === 'load' ? 'Recording page load…' : 'Click or type in Preview to begin.');
    };
    element.addEventListener('tooljet:profile', connect);
    stop.current = finish;
    const poll = window.setInterval(() => {
      const elapsed = performance.now() - started;
      if (!api) {
        if (elapsed >= WAIT_MS) finish('Could not connect to Preview. Check draft access and retry.');
        return;
      }
      if (session.type === 'load') {
        if (api.isSettled()) finish('', 'settled');
        else if (elapsed >= WAIT_MS) finish('Recording stopped at 30 seconds. Some work may be incomplete.', 'timeout');
      } else if (api.isRecording()) {
        // The two-minute limit counts from the first input, not from opening Preview.
        if (firstInput == null) {
          firstInput = performance.now();
          setPhase('Recording interaction…');
        } else if (performance.now() - firstInput >= INTERACTION_LIMIT_MS) {
          finish('Interaction stopped after two minutes.', 'timeout');
        }
      }
    }, 200);
    return () => {
      element.removeEventListener('tooljet:profile', connect);
      window.clearInterval(poll);
      api?.cancel();
      stop.current = null;
    };
  }, [session, isCodeMode]);

  const missing = () => setMessage('This item is no longer available on the current page.');
  // Preview and the editor are different executions. Navigate to stable definition IDs.
  const canOpenSource = (source) => Boolean(source && canNavigateTo(useStore.getState(), source));
  const openSource = (source) => {
    if (!canOpenSource(source)) return missing();
    closePreview();
    return navigateToLog(source);
  };
  // Configured references from the existing Dependencies panel. Visual Builder entities only.
  const viewDependencies = (selection) => {
    closePreview();
    const state = useStore.getState();
    if (selection.kind === 'query' && !state.dataQuery?.queries?.modules?.canvas?.some((q) => q.id === selection.id)) {
      return missing();
    }
    state.setEntityToViewDependencies?.(selection);
  };
  return (
    <div className="runtime-inspector perf-panel" data-cy="runtime-performance">
      <div className="perf-panel__toolbar" role="group" aria-label="Performance controls">
        {phase ? (
          <>
            <button type="button" onClick={closePreview}>
              Cancel
            </button>
            <button type="button" className="perf-stop" onClick={() => stop.current?.()}>
              <Square size={13} />
              Stop recording
            </button>
          </>
        ) : (
          <>
            {session && (
              <button type="button" onClick={closePreview}>
                <ArrowLeft size={14} />
                Back to editor
              </button>
            )}
            <PageLoadButton disabled={!previewEnabled} onClick={() => setConfirm('load')} />
            <button
              type="button"
              className="perf-action"
              disabled={!previewEnabled}
              onClick={() => setConfirm('interaction')}
            >
              <span className="perf-dot" />
              Record interaction
            </button>
            {recording && (
              <button
                type="button"
                aria-label="Clear recording"
                title="Clear recording"
                onClick={() => {
                  closePreview();
                  onRecording(null);
                }}
              >
                <Trash2 size={14} />
              </button>
            )}
          </>
        )}
        <RuntimePanelCloseButton tab="performance" onClose={onClose} dataCy="performance-close-button" />
      </div>
      {session &&
        createPortal(
          <iframe
            key={session.key}
            title="Performance preview"
            className="perf-preview"
            ref={frame}
            src={session.url}
            style={{ bottom: previewBottom + '%', height: 'calc(' + (100 - previewBottom) + '% - 48px)' }}
          />,
          document.body
        )}
      {confirm && !phase && (
        <div role="alertdialog" aria-label="Confirm recording" className="perf-notice perf-confirm">
          <span>{RELOAD_WARNING}</span>
          <button type="button" className="perf-confirm__go" onClick={() => open(confirm)}>
            {confirm === 'load' ? 'Reload and record' : 'Open Preview and record'}
          </button>
          <button type="button" onClick={() => setConfirm(null)}>
            Cancel
          </button>
        </div>
      )}
      {message && (
        <div role="status" className="perf-notice">
          {message}
        </div>
      )}
      {phase ? (
        <div className="perf-panel__empty" role="status">
          <Activity size={22} />
          <strong>{phase}</strong>
          <span>
            {session.type === 'load'
              ? 'Stops after the page displays and activity settles, or at 30 seconds.'
              : 'Stop recording when you’ve finished the action.'}
          </span>
        </div>
      ) : !recording ? (
        <div className="perf-panel__empty">
          <Activity size={22} aria-hidden="true" />
          <strong>Record a page load or interaction</strong>
          {!previewEnabled ? (
            <span>Open a saved app version to record its Preview.</span>
          ) : confirm ? (
            <span>Opens this draft in Preview and runs its configured actions. Timings stay in this tab.</span>
          ) : (
            <>
              <span id={warningId} className="perf-panel__warning">
                {RELOAD_WARNING}
              </span>
              <PageLoadButton aria-describedby={warningId} onClick={() => open('load')} />
            </>
          )}
        </div>
      ) : (
        <Suspense fallback={<div className="perf-panel__empty">Loading results…</div>}>
          <PerformanceResults
            getAppState={useStore.getState}
            recording={recording}
            surface="editor"
            canOpenSource={canOpenSource}
            onOpenQuery={({ entityId }) => openSource(querySource(entityId))}
            onOpenAction={recording.isCodeMode ? undefined : openSource}
            onViewDependencies={recording.isCodeMode ? undefined : viewDependencies}
          />
        </Suspense>
      )}
    </div>
  );
}
