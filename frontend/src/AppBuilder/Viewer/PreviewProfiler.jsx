import React, { forwardRef, lazy, Suspense, useCallback, useImperativeHandle, useLayoutEffect, useState } from 'react';
import { createPortal } from 'react-dom';
import { Activity, RotateCw, Square, Trash2, X } from 'lucide-react';
import useStore from '@/AppBuilder/_stores/store';
import { createPreviewCapture } from '@/AppBuilder/QueryPanel/Performance/previewConnection';
import './previewProfiler.scss';

const PerformanceResults = lazy(() => import('@/AppBuilder/QueryPanel/Performance/PerformanceResults'));
const RELOAD_KEY = 'tooljetProfileReload';
const HEIGHT_KEY = 'tooljetProfilerHeight';
const MIN_HEIGHT = 200;
// Matches the panel's CSS max-height so the handle never reports a size the panel cannot take.
const maxHeight = () => Math.max(MIN_HEIGHT, Math.floor(window.innerHeight * 0.85));
const clampHeight = (value) => Math.round(Math.min(maxHeight(), Math.max(MIN_HEIGHT, value)));
const defaultHeight = () => clampHeight(Math.min(640, Math.max(310, window.innerHeight * 0.46)));

function storedHeight() {
  try {
    const value = Number(window.sessionStorage.getItem(HEIGHT_KEY));
    return value > 0 ? clampHeight(value) : null;
  } catch {
    return null;
  }
}

// The results panel is pinned to the bottom edge, so its height is the distance from the pointer to that edge.
function ResizeHandle({ height, onChange }) {
  const STEP = { ArrowUp: 16, ArrowDown: -16, PageUp: 80, PageDown: -80 };
  const onKeyDown = (event) => {
    let next = null;
    if (event.key in STEP) next = height + STEP[event.key];
    else if (event.key === 'Home') next = MIN_HEIGHT;
    else if (event.key === 'End') next = maxHeight();
    if (next == null) return;
    event.preventDefault();
    onChange(clampHeight(next));
  };
  const onPointerDown = (event) => {
    if (event.button !== 0) return;
    event.preventDefault();
    const handle = event.currentTarget;
    handle.setPointerCapture?.(event.pointerId);
    const move = (e) => onChange(clampHeight(window.innerHeight - e.clientY));
    const end = (e) => {
      move(e);
      handle.releasePointerCapture?.(e.pointerId);
      handle.removeEventListener('pointermove', move);
      handle.removeEventListener('pointerup', end);
      handle.removeEventListener('pointercancel', end);
    };
    handle.addEventListener('pointermove', move);
    handle.addEventListener('pointerup', end);
    handle.addEventListener('pointercancel', end);
  };
  return (
    <div
      role="separator"
      aria-orientation="horizontal"
      aria-label="Resize Profiler"
      aria-valuemin={MIN_HEIGHT}
      aria-valuemax={maxHeight()}
      aria-valuenow={height}
      tabIndex={0}
      className="preview-profiler__resize"
      onKeyDown={onKeyDown}
      onPointerDown={onPointerDown}
    />
  );
}

export function getProfilerScope({
  isPreview,
  moduleMode,
  moduleId,
  appType,
  appId,
  versionId,
  environmentId,
  session,
}) {
  if (!isPreview || moduleMode || moduleId !== 'canvas' || appType === 'module' || window.top !== window) return null;
  const { pathname, search } = window.location;
  const params = new URLSearchParams(search);
  if (
    !appId ||
    !versionId ||
    !params.get('version') ||
    params.has('snapshot') ||
    params.has('compare') ||
    pathname.includes('/embed-apps/')
  )
    return null;
  const permissions = session?.app_group_permissions;
  if (
    !session?.current_user ||
    session.authentication_failed ||
    !(
      permissions?.is_all_editable ||
      (Array.isArray(permissions?.editable_apps_id) && permissions.editable_apps_id.includes(appId))
    )
  )
    return null;
  // Page switches stay in scope: an interaction can include Switch page, and its result stays valid.
  return JSON.stringify([appId, versionId, environmentId, params.get('env'), params.get('branch')]);
}

// The router replaces history.state before Viewer mounts. Store just a one-shot request in this tab.
// No recording, input, or query data crosses the reload.
export function prepareProfileReload(scope, isCodeMode, layout) {
  const url = new URL(window.location.href);
  if (layout === 'mobile') url.searchParams.set('layout', 'mobile');
  else if (url.searchParams.get('layout') === 'mobile') url.searchParams.delete('layout');
  window.sessionStorage.setItem(RELOAD_KEY, JSON.stringify({ scope, isCodeMode, at: Date.now() }));
  if (url.href !== window.location.href) window.history.replaceState(window.history.state, '', url);
}

function pendingLoad(scope) {
  try {
    const intent = JSON.parse(window.sessionStorage.getItem(RELOAD_KEY));
    if (intent?.scope !== scope) return null;
    const navigation = performance.getEntriesByType?.('navigation')[0];
    const age = Date.now() - intent.at;
    if ((navigation && navigation.type !== 'reload') || !Number.isFinite(age) || age < 0 || age >= 60000) return null;
    return { type: 'load', isCodeMode: intent.isCodeMode === true };
  } catch {
    // Session storage may be unavailable. Interaction capture remains usable.
    return null;
  }
}

const PreviewProfiler = forwardRef(function PreviewProfiler({ scope, darkMode }, ref) {
  const [api] = useState(createPreviewCapture);
  const [session, setSession] = useState(() => pendingLoad(scope));
  const [open, setOpen] = useState(!!session);
  const [started, setStarted] = useState(false);
  const [recording, setRecording] = useState(null);
  const [notice, setNotice] = useState('');
  const [confirmLoad, setConfirmLoad] = useState(false);
  const [height, setHeight] = useState(storedHeight);
  const resize = useCallback((value) => {
    setHeight(value);
    try {
      window.sessionStorage.setItem(HEIGHT_KEY, String(value));
    } catch {
      // The size simply resets on the next visit.
    }
  }, []);
  useImperativeHandle(ref, () => ({ open: () => setOpen(true) }), []);

  // The first render is read-only so that a StrictMode remount cannot consume the request twice.
  useLayoutEffect(() => {
    try {
      window.sessionStorage.removeItem(RELOAD_KEY);
    } catch {
      // Storage access is optional for ordinary previews.
    }
  }, []);

  const finish = useCallback(
    (message = '', endedBy = 'stop') => {
      const result = api.stop(endedBy);
      if (result) setRecording(result);
      setNotice(
        message ||
          (result
            ? ''
            : session.type === 'load'
              ? 'The page load was not recorded. Try again.'
              : 'No interaction captured. Click or type in the app to begin.')
      );
      setSession(null);
    },
    [api, session]
  );

  useLayoutEffect(() => {
    if (!session) return;
    const { type, isCodeMode } = session;
    const load = type === 'load';
    api.start(type, isCodeMode);
    const start = performance.now();
    let firstInput = null;
    const timer = window.setInterval(() => {
      const now = performance.now();
      if (load && api.isSettled()) finish('', 'settled');
      else if (load && now - start >= 30000) {
        finish('Stopped after 30 seconds. Some startup work may still be running.', 'timeout');
      } else if (!load && api.isRecording()) {
        // The two-minute limit counts from the first input.
        if (firstInput == null) {
          firstInput = now;
          setStarted(true);
        } else if (now - firstInput >= 120000) finish('Stopped after two minutes.', 'timeout');
      }
    }, 200);
    const leave = () => {
      api.cancel();
      setSession(null);
      setOpen(false);
    };
    window.addEventListener('pagehide', leave);
    return () => {
      window.removeEventListener('pagehide', leave);
      window.clearInterval(timer);
      api.cancel();
    };
  }, [api, session, finish]);

  const start = (type) => {
    const state = useStore.getState();
    const isCodeMode = state.appStore.modules.canvas.app.buildMode === 'code';
    setNotice('');
    setConfirmLoad(false);
    if (type === 'load') {
      try {
        prepareProfileReload(scope, isCodeMode, state.currentLayout);
        window.location.reload();
      } catch {
        setNotice('Could not start a page load recording. Allow session storage in this tab and try again.');
      }
    } else {
      setStarted(false);
      setSession({ type, isCodeMode });
    }
  };
  if (!open) return null;
  const results = !session && recording;
  const resultsHeight = clampHeight(height ?? defaultHeight());
  return createPortal(
    <section
      data-cy="preview-profiler"
      data-preview-control=""
      aria-label="Profiler"
      className={`preview-profiler${darkMode ? ' dark-theme theme-dark' : ''}${results ? ' has-results' : ''}`}
      style={results ? { height: resultsHeight } : undefined}
    >
      {results && <ResizeHandle height={resultsHeight} onChange={resize} />}
      <div className="preview-profiler__bar">
        <strong>
          <Activity size={16} aria-hidden="true" />
          Profiler
        </strong>
        {session ? (
          <>
            <span role="status" className="preview-profiler__status">
              <span className="preview-profiler__dot" />
              {session.type === 'load'
                ? 'Recording page load…'
                : started
                  ? 'Recording interaction…'
                  : 'Click or type in the app to begin.'}
            </span>
            <button type="button" onClick={() => setSession(null)}>
              Cancel
            </button>
            <button type="button" className="preview-profiler__stop" onClick={() => finish()}>
              <Square size={12} fill="currentColor" aria-hidden="true" /> Stop recording
            </button>
          </>
        ) : (
          <>
            <div className="preview-profiler__actions">
              <button
                type="button"
                className="preview-profiler__primary"
                onClick={() => setConfirmLoad(true)}
                title="Reload this preview and run its startup actions"
              >
                <RotateCw size={14} aria-hidden="true" /> Record page load
              </button>
              <button type="button" className="preview-profiler__secondary" onClick={() => start('interaction')}>
                <span className="preview-profiler__dot" />
                Record interaction
              </button>
            </div>
            {recording && (
              <button
                type="button"
                aria-label="Clear recording"
                title="Clear recording"
                onClick={() => {
                  setRecording(null);
                  setNotice('');
                }}
              >
                <Trash2 size={15} />
              </button>
            )}
          </>
        )}
        <button
          type="button"
          aria-label="Close profiler"
          title="Close profiler"
          onClick={() => {
            setOpen(false);
            setSession(null);
            setNotice('');
          }}
        >
          <X size={16} />
        </button>
      </div>
      {confirmLoad && !session && (
        <div role="alertdialog" aria-label="Confirm page load recording" className="preview-profiler__confirm">
          <span>
            This reloads the preview and runs its startup queries and actions again, including any that write data, in
            the selected environment.
          </span>
          <button type="button" className="preview-profiler__primary" onClick={() => start('load')}>
            Reload and record
          </button>
          <button type="button" onClick={() => setConfirmLoad(false)}>
            Cancel
          </button>
        </div>
      )}
      {notice && (
        <div role="status" className="preview-profiler__notice">
          {notice}
        </div>
      )}
      {!session && !recording && (
        <p>
          Page load reloads this preview and runs startup actions again. Interaction keeps your current screen and
          filters. Recordings stay in this tab. Use the editor’s Performance tab to open a query or action.
        </p>
      )}
      {results && (
        <Suspense fallback={<p>Loading results…</p>}>
          <PerformanceResults getAppState={useStore.getState} recording={recording} surface="preview" />
        </Suspense>
      )}
    </section>,
    document.body
  );
});

export default PreviewProfiler;
