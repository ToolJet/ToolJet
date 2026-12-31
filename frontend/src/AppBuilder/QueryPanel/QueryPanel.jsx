import LibraryQueryDependencyWarning from '@/AppBuilder/QueryLibrary/LibraryQueryDependencyWarning';
import React, { lazy, Suspense, useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react';
import { Activity, Bug, FlaskConical, PanelBottomClose, PanelBottomOpen, ScanSearch } from 'lucide-react';
import cx from 'classnames';
import { shallow } from 'zustand/shallow';

import { useEventListener } from '@/_hooks/use-event-listener';
import useWindowResize from '@/_hooks/useWindowResize';
import useStore from '@/AppBuilder/_stores/store';
import useQueryAutosave from '@/AppBuilder/QueryPanel/useQueryAutosave';
import FallbackBoundary from '@/_ui/ErrorBoundary/FallbackBoundary';
import { ToolTip } from '@/_components/ToolTip';
import RuntimeInspector from '@/AppBuilder/QueryPanel/RuntimeInspector/RuntimeInspector';
import RuntimeDebugger from '@/AppBuilder/QueryPanel/RuntimeDebugger/RuntimeDebugger';
import TestsTab from '@/AppBuilder/LeftSidebar/Debugger/SidebarDebugger/TestsTab';
import { useModuleContext } from '@/AppBuilder/_contexts/ModuleContext';
import { useCodePanelEdge } from '@/AppBuilder/_helpers/codeModeHooks';
import {
  getRuntimePanelItems,
  RUNTIME_PANEL_COLLAPSED_HEIGHT,
  PANEL_MOTION,
  getRuntimePanelContentStyle,
  getRuntimePanelCommittedHeight,
  getRuntimePanelRightOffset,
  getRuntimePanelTheme,
  getRuntimeTabClickAction,
  getRuntimeToggleLabel,
} from '@/AppBuilder/panelLayout';

const PerformancePanel = lazy(() => import('./Performance/PerformancePanel'));
const RUNTIME_PANEL_ICONS = { inspect: ScanSearch, debugger: Bug, performance: Activity, tests: FlaskConical };

const MIN_PERFORMANCE_HEIGHT = 200;

export const QueryPanel = ({ darkMode }) => {
  const { moduleId, appType } = useModuleContext();
  const setQueryPanelHeight = useStore((state) => state.queryPanel.setQueryPanelHeight);
  const isDraggingQueryPane = useStore((state) => state.queryPanel.isDraggingQueryPane, shallow);
  const setIsDraggingQueryPane = useStore((state) => state.queryPanel.setIsDraggingQueryPane, shallow);
  const isQueryPaneExpanded = useStore((state) => state.queryPanel.isQueryPaneExpanded, shallow);
  const setIsQueryPaneExpanded = useStore((state) => state.queryPanel.setIsQueryPaneExpanded, shallow);
  const isRightSidebarOpen = useStore((state) => state.isRightSidebarOpen);
  const activeRightSideBarTab = useStore((state) => state.activeRightSideBarTab);
  const queryPanelWidth = useStore((state) => state.queryPanel.queryPanelWidth);
  const codePanelLeft = useCodePanelEdge((state) => state.left);
  const unreadErrorCount = useStore((state) => state.debugger.unreadErrorCount);
  const resetUnreadErrorCount = useStore((state) => state.debugger.resetUnreadErrorCount);
  const isCodeApp = useStore((state) => state.appStore.modules[moduleId]?.app?.buildMode === 'code');
  const runtimePanelItems = getRuntimePanelItems(isCodeApp);
  const storedTab = useStore((state) => state.queryPanel.runtimePanelTab);
  // A tab the open app doesn't have (Tests, after switching to a visual app) falls back to the first one.
  const activeTab = runtimePanelItems.some((item) => item.id === storedTab) ? storedTab : runtimePanelItems[0].id;
  const setActiveTab = useStore((state) => state.queryPanel.setRuntimePanelTab);
  // -1 / 1 when moving left / right across the tabs; drives the content's enter slide.
  const [tabDirection, setTabDirection] = useState(0);
  const tabBar = useRef(null);
  const tabRefs = useRef({});
  const [compactTabs, setCompactTabs] = useState(false);
  const [tabIndicator, setTabIndicator] = useState(null);
  const [renderPanelContent, setRenderPanelContent] = useState(isQueryPaneExpanded);
  const panelPreferences = useRef(
    JSON.parse(localStorage.getItem('runtimePanelPreferences')) ?? { isExpanded: false, panelTop: 70 }
  );
  const drag = useRef(null);
  const resizeHandle = useRef(null);
  const [regularTop, setRegularTop] = useState(panelPreferences.current.panelTop ?? 70);
  const debuggerFilters = useRef(null);
  const performanceOpen = activeTab === 'performance';
  const [performanceTop, setPerformanceTop] = useState(null);
  const [{ height: viewportHeight }] = useWindowResize();
  // The drawer top is a viewport percentage. Keep 200px of Performance content above the tab bar
  // and leave at least 15% of the viewport for Preview, as in standalone Profiler.
  const minTop = performanceOpen ? 15 : 45;
  const maxTop = performanceOpen
    ? Math.max(minTop, 100 - ((MIN_PERFORMANCE_HEIGHT + RUNTIME_PANEL_COLLAPSED_HEIGHT) * 100) / viewportHeight)
    : 92;
  const getDragTop = (clientY) => Math.min(maxTop, Math.max(minTop, (clientY / viewportHeight) * 100));
  const preferredTop = performanceTop ?? Math.min(regularTop, 52);
  const panelTop = performanceOpen ? Math.min(preferredTop, maxTop) : regularTop;
  const setPanelTop = performanceOpen ? setPerformanceTop : setRegularTop;
  const [lastCapture, setLastCapture] = useState(null);
  const captureKey = useStore((state) =>
    [
      state.appStore.modules.canvas.app.appId,
      state.editingVersion?.id,
      state.selectedEnvironment?.id,
      state.modules.canvas.currentPageId,
    ].join(':')
  );
  useEffect(() => setLastCapture(null), [captureKey]);

  useQueryAutosave();

  // A drag commits once, on release, so the canvas does not re-layout on every move.
  useEffect(() => {
    if (isDraggingQueryPane) return;
    setQueryPanelHeight(getRuntimePanelCommittedHeight(isQueryPaneExpanded, panelTop, viewportHeight));
  }, [viewportHeight, isQueryPaneExpanded, isDraggingQueryPane, panelTop, setQueryPanelHeight]);

  useEffect(() => {
    if (isQueryPaneExpanded) {
      setRenderPanelContent(true);
      return undefined;
    }

    const exitTimer = window.setTimeout(() => setRenderPanelContent(false), PANEL_MOTION.durationMs);
    return () => window.clearTimeout(exitTimer);
  }, [isQueryPaneExpanded]);

  const persistPanel = useCallback((expanded, panelTop) => {
    panelPreferences.current = { isExpanded: expanded, panelTop: panelTop ?? panelPreferences.current.panelTop };
    localStorage.setItem('runtimePanelPreferences', JSON.stringify(panelPreferences.current));
  }, []);

  // Remembers the open state however the drawer was opened or closed (tabs, toggle, Inspect links).
  useEffect(() => {
    persistPanel(isQueryPaneExpanded);
  }, [isQueryPaneExpanded, persistPanel]);

  const toggleRuntimePanel = useCallback(() => {
    const expanded = !isQueryPaneExpanded;
    setIsQueryPaneExpanded(expanded);
    if (!expanded) setQueryPanelHeight(0);
  }, [isQueryPaneExpanded, setIsQueryPaneExpanded, setQueryPanelHeight]);

  const selectTab = (tab) => {
    if (getRuntimeTabClickAction(tab, activeTab, isQueryPaneExpanded) === 'close') {
      toggleRuntimePanel();
      return;
    }
    const tabIndex = (id) => runtimePanelItems.findIndex((item) => item.id === id);
    setTabDirection(Math.sign(tabIndex(tab) - tabIndex(activeTab)));
    setActiveTab(tab);
    if (tab === 'debugger') resetUnreadErrorCount();
    if (!isQueryPaneExpanded) setIsQueryPaneExpanded(true);
  };

  // The query and code sidebars can leave as little as 226px for the drawer, even on a wide screen.
  useLayoutEffect(() => {
    if (!window.ResizeObserver) return;
    // A Code mode app has one more tab to fit.
    const minWidth = isCodeApp ? 430 : 350;
    const observer = new ResizeObserver(([entry]) => setCompactTabs(entry.contentRect.width < minWidth));
    observer.observe(tabBar.current);
    return () => observer.disconnect();
  }, [isCodeApp]);

  // Sliding underline: measured from the active tab so it glides between tabs of different widths.
  useLayoutEffect(() => {
    const tab = tabRefs.current[activeTab];
    if (tab) setTabIndicator({ left: tab.offsetLeft, width: tab.offsetWidth });
  }, [activeTab, unreadErrorCount, compactTabs]);

  const commitTop = (top) => {
    setPanelTop(top);
    if (!performanceOpen) persistPanel(true, top);
  };

  const startResize = (event) => {
    if (!isQueryPaneExpanded || drag.current || event.button !== 0) return;
    // The top border belongs to the drawer itself. Everything below the handle remains interactive.
    const onBorder =
      event.target === event.currentTarget && event.clientY <= event.currentTarget.getBoundingClientRect().top + 3;
    if (event.target !== resizeHandle.current && !onBorder) return;
    event.preventDefault();
    const { pointerId, clientY } = event;
    // Capture before the pointer can cross into the recording iframe and take the release with it.
    if (pointerId != null) resizeHandle.current.setPointerCapture(pointerId);
    const offset = pointerId == null ? 0 : clientY - (panelTop * viewportHeight) / 100;
    drag.current = { pointerId, offset, top: panelTop };
    setIsDraggingQueryPane(true);
  };

  const moveResize = (event) => {
    const active = drag.current;
    if (!active || active.pointerId !== event.pointerId) return;
    active.top = getDragTop(event.clientY - active.offset);
    setPanelTop(active.top);
  };

  const endResize = (event) => {
    const active = drag.current;
    if (!active || active.pointerId !== event.pointerId) return;
    drag.current = null;
    // The last move and release can share a frame. Cancel and capture loss have no useful coordinates.
    const released = event.type === 'pointerup' || event.type === 'mouseup';
    commitTop(released ? getDragTop(event.clientY - active.offset) : active.top);
    setIsDraggingQueryPane(false);
  };

  useEventListener('mousemove', moveResize);
  useEventListener('mouseup', endResize, document);

  const rightPanelOffset = {
    right: getRuntimePanelRightOffset(isRightSidebarOpen, activeRightSideBarTab, queryPanelWidth, codePanelLeft),
  };
  const runtimePanelTheme = getRuntimePanelTheme(darkMode);
  const runtimePanelBarStyle = {
    ...rightPanelOffset,
    ...(codePanelLeft != null && { zIndex: 14 }),
    '--runtime-panel-background': runtimePanelTheme.panel,
    '--runtime-panel-text': runtimePanelTheme.text,
    '--runtime-panel-muted': runtimePanelTheme.muted,
    '--runtime-panel-border': runtimePanelTheme.border,
    '--runtime-panel-accent': runtimePanelTheme.accent,
  };

  return (
    <div className={cx('runtime-panel', { 'dark-theme theme-dark': darkMode })}>
      <LibraryQueryDependencyWarning darkMode={darkMode} />
      <div ref={tabBar} className="query-pane runtime-panel-bar" style={runtimePanelBarStyle}>
        {runtimePanelItems.map(({ id, label }) => {
          const Icon = RUNTIME_PANEL_ICONS[id];
          return (
            <ToolTip key={id} message={label} show={compactTabs}>
              <button
                ref={(node) => {
                  tabRefs.current[id] = node;
                }}
                className={cx('runtime-panel-tab', { active: activeTab === id, 'is-compact': compactTabs })}
                onClick={() => selectTab(id)}
                data-cy={`runtime-panel-tab-${id}`}
              >
                {Icon && <Icon size={14} aria-hidden="true" />}
                <span className={compactTabs ? 'visually-hidden' : undefined}>{label}</span>
                {id === 'debugger' && unreadErrorCount > 0 && (
                  <span className="runtime-panel-badge">{unreadErrorCount}</span>
                )}
              </button>
            </ToolTip>
          );
        })}
        {tabIndicator && (
          <span
            className="runtime-panel-tab-indicator"
            style={{ width: tabIndicator.width, transform: `translateX(${tabIndicator.left}px)` }}
            aria-hidden="true"
          />
        )}
        <ToolTip message={getRuntimeToggleLabel(isQueryPaneExpanded, activeTab)} placement="top">
          <button
            className="runtime-panel-toggle"
            onClick={toggleRuntimePanel}
            aria-label={getRuntimeToggleLabel(isQueryPaneExpanded, activeTab)}
            // Kept from the old Queries toggle: Cypress specs open and close the bottom panel through it.
            data-cy="query-manager-toggle-button"
          >
            {isQueryPaneExpanded ? <PanelBottomClose size={14} /> : <PanelBottomOpen size={14} />}
          </button>
        </ToolTip>
      </div>
      <div
        className={cx('tj-panel query-pane runtime-panel-content', isQueryPaneExpanded ? 'expanded' : 'collapsed')}
        data-state={isQueryPaneExpanded ? 'open' : 'closed'}
        data-resizing={isDraggingQueryPane}
        style={{
          ...getRuntimePanelContentStyle(isQueryPaneExpanded, panelTop),
          ...rightPanelOffset,
        }}
        onPointerDown={startResize}
        onMouseDown={startResize}
      >
        {isQueryPaneExpanded && (
          <div
            ref={resizeHandle}
            className="runtime-panel-resize"
            role="separator"
            aria-label="Resize runtime panel"
            aria-orientation="horizontal"
            aria-valuemin={Math.round(100 - maxTop)}
            aria-valuemax={100 - minTop}
            aria-valuenow={Math.round(100 - panelTop)}
            tabIndex={0}
            onPointerMove={moveResize}
            onPointerUp={endResize}
            onPointerCancel={endResize}
            onLostPointerCapture={endResize}
            onKeyDown={(event) => {
              if (event.key !== 'ArrowUp' && event.key !== 'ArrowDown') return;
              event.preventDefault();
              commitTop(getDragTop((panelTop * viewportHeight) / 100 + (event.key === 'ArrowUp' ? -16 : 16)));
            }}
          />
        )}
        {renderPanelContent && (
          <FallbackBoundary label="Runtime panel" location="Runtime Panel" darkMode={darkMode} resetKeys={[activeTab]}>
            <div className="runtime-panel-body">
              {/* Keyed by tab so each switch replays the enter animation. */}
              <div
                key={activeTab}
                className="runtime-panel-view"
                style={{ '--runtime-panel-view-offset': `${tabDirection * 12}px` }}
              >
                {activeTab === 'inspect' && (
                  <RuntimeInspector
                    darkMode={darkMode}
                    moduleId={moduleId}
                    appType={appType}
                    onClose={toggleRuntimePanel}
                  />
                )}
                {activeTab === 'debugger' && (
                  <RuntimeDebugger darkMode={darkMode} onClose={toggleRuntimePanel} filtersRef={debuggerFilters} />
                )}
                {performanceOpen && (
                  <Suspense fallback={<div className="runtime-inspector" />}>
                    <PerformancePanel
                      key={captureKey}
                      onClose={toggleRuntimePanel}
                      recording={lastCapture?.key === captureKey ? lastCapture.result : null}
                      onRecording={(result) => setLastCapture(result ? { key: captureKey, result } : null)}
                      previewBottom={100 - panelTop}
                    />
                  </Suspense>
                )}
                {activeTab === 'tests' && <TestsTab />}
              </div>
            </div>
          </FallbackBoundary>
        )}
      </div>
    </div>
  );
};
