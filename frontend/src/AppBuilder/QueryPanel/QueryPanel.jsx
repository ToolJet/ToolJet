import React, { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react';
import { Bug, FlaskConical, PanelBottomClose, PanelBottomOpen, ScanSearch } from 'lucide-react';
import { isEmpty, isEqual } from 'lodash';
import { diff } from 'deep-object-diff';
import cx from 'classnames';
import { shallow } from 'zustand/shallow';

import { useEventListener } from '@/_hooks/use-event-listener';
import useWindowResize from '@/_hooks/useWindowResize';
import useStore from '@/AppBuilder/_stores/store';
import { deepClone } from '@/_helpers/utilities/utils.helpers';
import FallbackBoundary from '@/_ui/ErrorBoundary/FallbackBoundary';
import { ToolTip } from '@/_components/ToolTip';
import RuntimeInspector from '@/AppBuilder/QueryPanel/RuntimeInspector/RuntimeInspector';
import RuntimeDebugger from '@/AppBuilder/QueryPanel/RuntimeDebugger/RuntimeDebugger';
import TestsTab from '@/AppBuilder/LeftSidebar/Debugger/SidebarDebugger/TestsTab';
import { useModuleContext } from '@/AppBuilder/_contexts/ModuleContext';
import { useCodePanelEdge } from '@/AppBuilder/_helpers/codeModeHooks';
import {
  getRuntimePanelItems,
  PANEL_MOTION,
  getRuntimePanelContentStyle,
  getRuntimePanelCommittedHeight,
  getRuntimePanelRightOffset,
  getRuntimePanelTheme,
  getRuntimeTabClickAction,
  getRuntimeToggleLabel,
} from '@/AppBuilder/panelLayout';

const RUNTIME_PANEL_ICONS = { inspect: ScanSearch, debugger: Bug, tests: FlaskConical };

const getDragTop = (clientY) => Math.min(Math.max((clientY / window.innerHeight) * 100, 45), 92);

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
  const tabRefs = useRef({});
  const [tabIndicator, setTabIndicator] = useState(null);
  const [renderPanelContent, setRenderPanelContent] = useState(isQueryPaneExpanded);
  const panelPreferences = useRef(
    JSON.parse(localStorage.getItem('runtimePanelPreferences')) ?? { isExpanded: false, panelTop: 70 }
  );
  const panelRef = useRef(null);
  const [height, setHeight] = useState(panelPreferences.current.panelTop ?? 70);
  const [isResizeHandleActive, setResizeHandleActive] = useState(false);
  const [windowSize] = useWindowResize();

  useEffect(() => {
    const unsubscribe = useStore.subscribe(({ queryPanel: { selectedQuery } }, prevState) => {
      if (isEmpty(prevState?.queryPanel?.selectedQuery) || isEmpty(selectedQuery)) return;
      if (prevState?.queryPanel?.selectedQuery?.id !== selectedQuery.id) return;
      const formattedQuery = deepClone(selectedQuery);
      const formattedPreviousQuery = deepClone(prevState?.queryPanel?.selectedQuery || {});
      delete formattedQuery.updated_at;
      delete formattedPreviousQuery.updated_at;
      const queryDiff = diff(formattedPreviousQuery, formattedQuery);
      const onlyNameChanged = Object.keys(queryDiff).length === 1 && 'name' in queryDiff;
      if (!isEqual(formattedQuery, formattedPreviousQuery) && !onlyNameChanged) {
        useStore.getState().dataQuery.saveData(selectedQuery);
      }
    });
    return unsubscribe;
  }, []);

  // A drag commits once, on release, so the canvas does not re-layout on every move.
  useEffect(() => {
    if (isDraggingQueryPane) return;
    setQueryPanelHeight(getRuntimePanelCommittedHeight(isQueryPaneExpanded, height, windowSize.height));
  }, [windowSize.height, isQueryPaneExpanded, isDraggingQueryPane, height, setQueryPanelHeight]);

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

  // Sliding underline: measured from the active tab so it glides between tabs of different widths.
  useLayoutEffect(() => {
    const tab = tabRefs.current[activeTab];
    if (tab) setTabIndicator({ left: tab.offsetLeft, width: tab.offsetWidth });
  }, [activeTab, unreadErrorCount]);

  const onMouseMove = useCallback(
    (event) => {
      if (!panelRef.current) return;
      const panelTop = Math.round(panelRef.current.getBoundingClientRect().top);
      const overHandle = event.clientY >= panelTop && event.clientY <= panelTop + 3;
      if (overHandle !== isResizeHandleActive) setResizeHandleActive(overHandle);
      if (isDraggingQueryPane) setHeight(getDragTop(event.clientY));
    },
    [isDraggingQueryPane, isResizeHandleActive]
  );

  useEventListener('mousemove', onMouseMove);
  useEventListener(
    'mouseup',
    (event) => {
      if (!isDraggingQueryPane) return;
      // Taken from the release point, because `height` is a render behind when the last move and the
      // release land in the same frame.
      const panelTop = getDragTop(event.clientY);
      setIsDraggingQueryPane(false);
      setHeight(panelTop);
      persistPanel(true, panelTop);
    },
    document
  );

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
      <div className="query-pane runtime-panel-bar" style={runtimePanelBarStyle}>
        {runtimePanelItems.map(({ id, label }) => {
          const Icon = RUNTIME_PANEL_ICONS[id];
          return (
            <button
              key={id}
              ref={(node) => {
                tabRefs.current[id] = node;
              }}
              className={cx('runtime-panel-tab', { active: activeTab === id })}
              onClick={() => selectTab(id)}
              data-cy={`runtime-panel-tab-${id}`}
            >
              {Icon && <Icon size={14} aria-hidden="true" />}
              <span>{label}</span>
              {id === 'debugger' && unreadErrorCount > 0 && (
                <span className="runtime-panel-badge">{unreadErrorCount}</span>
              )}
            </button>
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
        ref={panelRef}
        className={cx('tj-panel query-pane runtime-panel-content', isQueryPaneExpanded ? 'expanded' : 'collapsed')}
        data-state={isQueryPaneExpanded ? 'open' : 'closed'}
        style={{
          ...getRuntimePanelContentStyle(isQueryPaneExpanded, height),
          ...rightPanelOffset,
          cursor: isDraggingQueryPane || isResizeHandleActive ? 'row-resize' : 'default',
        }}
        onMouseDown={(event) => {
          if (!isResizeHandleActive) return;
          event.preventDefault();
          setIsDraggingQueryPane(true);
        }}
      >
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
                {activeTab === 'debugger' && <RuntimeDebugger darkMode={darkMode} onClose={toggleRuntimePanel} />}
                {activeTab === 'tests' && <TestsTab />}
              </div>
            </div>
          </FallbackBoundary>
        )}
      </div>
    </div>
  );
};
