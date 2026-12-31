import React, { Suspense, useMemo, useRef, useCallback, useEffect } from 'react';
import { useTranslation } from 'react-i18next';
import useStore from '@/AppBuilder/_stores/store';
import useAppData from '@/AppBuilder/_hooks/useAppData';
import { TJLoader } from '@/_ui/TJLoader/TJLoader';
import './viewer.scss';
import ErrorBoundary from '@/_ui/ErrorBoundary';
import cx from 'classnames';
import { DndProvider } from 'react-dnd';
import { HTML5Backend } from 'react-dnd-html5-backend';
import AppCanvas from '@/AppBuilder/AppCanvas';
import { shallow } from 'zustand/shallow';
import Popups from '../Popups';
import { ModuleProvider } from '@/AppBuilder/_contexts/ModuleContext';
import { getPatToken, setPatToken } from '@/AppBuilder/EmbedApp';
import Spinner from '@/_ui/Spinner';
import TooljetBanner from './TooljetBanner';
import PreviewHeader from './PreviewHeader';
import { authenticationService } from '@/_services';
import PreviewProfiler, { getProfilerScope } from './PreviewProfiler';
import { useAutoMobileLayout } from '@/AppBuilder/_hooks/useAutoMobileLayout';
import { useCompareOverlayBridge } from './useCompareOverlayBridge';
import { useIsAppPreview } from '@/AppBuilder/_hooks/useIsAppPreview';
import { connectPreview } from '@/AppBuilder/QueryPanel/Performance/previewConnection';
import { useCodePage, viewerLayoutFor } from '@/AppBuilder/_helpers/codeModeHooks';

export const Viewer = ({
  id: appId,
  darkMode,
  moduleId = 'canvas',
  switchDarkMode,
  environmentId,
  environmentName,
  versionId,
  currentVersionId,
  appDataRevision,
  moduleMode = false,
  isHydrating = false,
  slug: appSlug,
  componentName,
} = {}) => {
  const DEFAULT_CANVAS_WIDTH = 1292;
  const { t } = useTranslation();
  const isPreview = useIsAppPreview();
  React.useLayoutEffect(() => connectPreview(window.frameElement, isPreview && !moduleMode), [isPreview, moduleMode]);
  const appType = useAppData(
    appId,
    moduleId,
    darkMode,
    'view',
    { environmentId, environmentName, versionId, componentName, currentVersionId, appDataRevision },
    moduleMode,
    false,
    appSlug
  );
  // In a compare view frame: opens the dialog a changed component sits in, when asked.
  useCompareOverlayBridge(moduleId, !moduleMode);
  const temporaryLayouts = useStore((state) => state.temporaryLayouts, shallow);
  const checkIfLicenseNotValid = useStore((state) => state.checkIfLicenseNotValid, shallow);
  const triggerCanvasUpdater = useStore((state) => state.triggerCanvasUpdater, shallow);

  const {
    isEditorLoading,
    currentMode,
    currentLayout,
    editingVersion,
    selectedVersion,
    currentCanvasWidth,
    globalSettings,
    pageSettings,
    updateCanvasHeight,
    isMaintenanceOn,
    setIsViewer,
    toggleCurrentLayout,
    isReleasedVersionId,
  } = useStore(
    (state) => ({
      isEditorLoading: state.loaderStore.modules[moduleId].isEditorLoading,
      currentMode: state.modeStore.modules[moduleId].currentMode,
      currentLayout: state.currentLayout,
      editingVersion: state.editingVersion,
      selectedVersion: state.selectedVersion,
      currentCanvasWidth: state.currentCanvasWidth,
      globalSettings: state.globalSettings,
      pageSettings: state.pageSettings,
      updateCanvasHeight: state.updateCanvasBottomHeight,
      isMaintenanceOn: state.appStore.modules[moduleId].app.isMaintenanceOn,
      setIsViewer: state.setIsViewer,
      toggleCurrentLayout: state.toggleCurrentLayout,
      isReleasedVersionId: state?.releasedVersionId == state.currentVersionId || state.isVersionReleased,
    }),
    shallow
  );

  const getCurrentPageComponents = useStore((state) => state.getCurrentPageComponents(moduleId), shallow);
  const currentPageComponents = useMemo(() => getCurrentPageComponents, [getCurrentPageComponents]);
  const isPagesSidebarHidden = useStore((state) => state.getPagesSidebarVisibility('canvas'), shallow);
  const deviceWindowWidth = window.screen.width - 5;

  // Stack the current page's mobile layout on the fly (no persist) so every page aligns.
  // Pass moduleId explicitly — this runs above Viewer's own ModuleProvider.
  useAutoMobileLayout(currentLayout, moduleId);

  const hideSidebar = moduleMode || isPagesSidebarHidden || appType === 'module';

  const computeCanvasMaxWidth = useCallback(() => {
    if (globalSettings?.maxCanvasWidth) {
      return globalSettings.maxCanvasWidth;
    }
    if (globalSettings?.canvasMaxWidthType === 'px') {
      return (+globalSettings?.canvasMaxWidth || DEFAULT_CANVAS_WIDTH) - (!hideSidebar ? 200 : 0);
    }
    if (globalSettings?.canvasMaxWidthType === '%') {
      return +globalSettings?.canvasMaxWidth + '%';
    }
    return DEFAULT_CANVAS_WIDTH;
  }, [globalSettings, hideSidebar]);

  const { definition: { properties = {} } = {} } = pageSettings ?? {};
  const { position } = properties ?? {};

  const canvasRef = useRef(null);
  const viewerWrapperRef = useRef(null);
  const isMobilePreviewMode = !moduleMode && selectedVersion?.id && currentLayout === 'mobile';
  const isAppLoaded = !!editingVersion;

  const showHeader = !globalSettings?.hideHeader && isAppLoaded;
  const isLicenseNotValid = checkIfLicenseNotValid();

  useEffect(() => {
    if (window.name && !getPatToken()) {
      try {
        const patToken = window.name;
        setPatToken(patToken); // restore it in memory
      } catch (e) {
        console.error('Invalid PAT in window.name');
      }
    }
  }, []);

  useEffect(() => {
    updateCanvasHeight(currentPageComponents, moduleId);
  }, [currentPageComponents, moduleId, updateCanvasHeight, temporaryLayouts, triggerCanvasUpdater]);

  const changeToDarkMode = (newMode) => {
    switchDarkMode(newMode);
  };
  const { isCodePage } = useCodePage(moduleId);
  useEffect(() => {
    if (moduleMode) return;
    // Force mobile when preview was launched from mobile (?layout=mobile), else detect by width.
    const forcedMobile = new URLSearchParams(window.location.search).get('layout') === 'mobile';
    toggleCurrentLayout(viewerLayoutFor({ width: deviceWindowWidth, forcedMobile, isCodePage }));
  }, [isCodePage]);
  useEffect(() => {
    if (moduleMode) return;
    setIsViewer(true, moduleId);
    return () => {
      setIsViewer(false, moduleId);
    };
  }, []);

  // Keep the same recorder mounted through the loading screen and header layout changes.
  const profilerRef = useRef(null);
  const scope =
    isPreview &&
    getProfilerScope({
      isPreview,
      appType,
      appId,
      versionId,
      environmentId,
      moduleId,
      moduleMode,
      session: authenticationService.currentSessionValue,
    });
  const profiler = scope ? <PreviewProfiler key={scope} ref={profilerRef} scope={scope} darkMode={darkMode} /> : null;
  const onOpenProfiler = profiler ? () => profilerRef.current?.open() : undefined;

  if (isEditorLoading || isHydrating) {
    return (
      <div className={cx('apploader', { 'dark-theme theme-dark': darkMode, 'module-mode': moduleMode })}>
        {moduleMode ? <Spinner /> : <TJLoader />}
        {profiler}
      </div>
    );
  } else if (isMaintenanceOn) {
    return (
      <div className="maintenance_container">
        <div className="card">
          <div className="card-body" style={{ display: 'flex', alignItems: 'center', justifyContent: 'center' }}>
            <h3>{t('viewer', 'Sorry!. This app is under maintenance')}</h3>
          </div>
        </div>
      </div>
    );
  } else {
    return (
      <div className={cx('wrapper', { editor: currentMode === 'edit' })}>
        <ErrorBoundary>
          <Suspense fallback={<div>Loading...</div>}>
            <div
              ref={viewerWrapperRef}
              className={cx('viewer wrapper', {
                'mobile-layout': currentLayout,
                'offset-top-bar-navigation': !isReleasedVersionId,
                'mobile-view': currentLayout === 'mobile',
              })}
              style={{
                '--preview-header-height': !isReleasedVersionId
                  ? currentLayout === 'mobile'
                    ? '44px'
                    : '32px'
                  : '0px',
              }}
            >
              <DndProvider backend={HTML5Backend}>
                <ModuleProvider moduleId={moduleId} isModuleMode={moduleMode} appType={appType} isModuleEditor={false}>
                  {currentLayout === 'desktop' && !moduleMode && (
                    <PreviewHeader
                      showHeader={showHeader}
                      currentLayout={currentLayout}
                      darkMode={darkMode}
                      onOpenProfiler={onOpenProfiler}
                    />
                  )}
                  <div className="sub-section">
                    <div className="main">
                      <div
                        className="canvas-container align-items-center"
                        style={{
                          backgroundColor: 'inherit',
                        }}
                      >
                        <div className={`areas d-flex flex-rows app-${appId}`}>
                          <div
                            className={cx('flex-grow-1 d-flex justify-content-center canvas-box', {
                              'w-100': moduleMode || appType === 'module' || currentLayout === 'mobile',
                            })}
                            style={{
                              backgroundColor: isMobilePreviewMode ? '#ACB2B9' : 'unset',
                              marginLeft:
                                isPagesSidebarHidden || currentLayout === 'mobile'
                                  ? 'auto'
                                  : position === 'top'
                                    ? '0px'
                                    : '256px',
                            }}
                          >
                            <div
                              className="canvas-area"
                              ref={canvasRef}
                              style={{
                                width: isMobilePreviewMode ? '450px' : currentCanvasWidth,
                                maxWidth: isMobilePreviewMode ? '450px' : computeCanvasMaxWidth(),
                                margin: 0,
                                padding: 0,
                                position: 'relative',
                              }}
                            >
                              {currentLayout === 'mobile' && isMobilePreviewMode && (
                                <PreviewHeader
                                  onOpenProfiler={onOpenProfiler}
                                  showHeader={showHeader}
                                  currentLayout={currentLayout}
                                  darkMode={darkMode}
                                />
                              )}
                              <AppCanvas
                                moduleId={moduleId}
                                appId={appId}
                                appType={appType}
                                isViewer={true}
                                switchDarkMode={changeToDarkMode}
                                darkMode={darkMode}
                              />
                            </div>
                            {isLicenseNotValid && isAppLoaded && !moduleMode && <TooljetBanner isDarkMode={darkMode} />}
                            {isMobilePreviewMode && <div className="hide-drawer-transition" style={{ right: 0 }}></div>}
                            {isMobilePreviewMode && <div className="hide-drawer-transition" style={{ left: 0 }}></div>}
                          </div>
                        </div>
                      </div>
                    </div>
                  </div>
                </ModuleProvider>
              </DndProvider>
            </div>
          </Suspense>
          <Popups darkMode={darkMode} />
        </ErrorBoundary>
        {profiler}
      </div>
    );
  }
};
