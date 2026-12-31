import ComponentPermissionDialog from '@/AppBuilder/Shared/ComponentMenu/ComponentPermissionDialog';
import React, { Suspense, useEffect } from 'react';
import useStore from '@/AppBuilder/_stores/store';
import useAppData from '@/AppBuilder/_hooks/useAppData';
import { TJLoader } from '@/_ui/TJLoader/TJLoader';
import FallbackBoundary from '@/_ui/ErrorBoundary/FallbackBoundary';
import cx from 'classnames';
import { DndProvider } from 'react-dnd';
import { HTML5Backend } from 'react-dnd-html5-backend';
import AppCanvas from '@/AppBuilder/AppCanvas';
import RightSideBar from '@/AppBuilder/RightSideBar';
import QueryPanel from '@/AppBuilder/QueryPanel';
import QueryCodeEditorTabs from '@/AppBuilder/QueryManager/CodeEditorTab/QueryCodeEditorTabs';
import RealtimeCursors from '@/AppBuilder/RealtimeCursors';
import EditorHeader from '@/AppBuilder/Header';
import LeftSidebar from '@/AppBuilder/LeftSidebar';
import { DeletePageConfirmationModal } from '@/AppBuilder/RightSideBar/PageSettingsTab/PageMenu/DeletePageConfirmationModal';
import { QueryPermissionModal } from '@/AppBuilder/QueryPanel/QueryPermissionModal';
import QueryDeleteConfirmation from '@/AppBuilder/QueryPanel/QueryDeleteConfirmation';
import { PagePermissionModal } from '@/AppBuilder/RightSideBar/PageSettingsTab/PagePermissionModal';
import Popups from './Popups';
import { ModuleProvider } from '@/AppBuilder/_contexts/ModuleContext';
import { shallow } from 'zustand/shallow';
import { useNavigate } from 'react-router-dom';
import * as Sentry from '@sentry/react';
import { getErrorContext } from '@/_ui/ErrorBoundary/errorReport';
import useCustomComponentDevPreviewSync from '@/AppBuilder/_hooks/useCustomComponentDevPreviewSync';
import { AppBuilderTooltipProvider } from '@/AppBuilder/_contexts/AppBuilderTooltipContext';
import useAppBuilderChrome from '@/AppBuilder/_hooks/useAppBuilderChrome';
import useBackgroundJobSwitchers from '@/AppBuilder/_hooks/useBackgroundJobSwitchers';

// const EditorHeader = lazy(() => import('@/AppBuilder/Header'));
// const LeftSidebar = lazy(() => import('@/AppBuilder/LeftSidebar'));
// const AppCanvas = lazy(() => import('@/AppBuilder/AppCanvas'));
// const RightSideBar = lazy(() => import('@/AppBuilder/RightSideBar'));
// const QueryPanel = lazy(() => import('@/AppBuilder/QueryPanel'));

// TODO: split Loader into separate component and remove editor loading state from Editor
export const Editor = ({ id: appId, darkMode, moduleId = 'canvas', switchDarkMode, appType = 'front-end' }) => {
  const isModuleEditor = appType === 'module';
  // Module read-only (Build-with vs Edit) is resolved inside useAppData from the session.
  useAppData(appId, moduleId, darkMode, 'edit', {}, isModuleEditor, isModuleEditor);
  const isEditorLoading = useStore((state) => state.loaderStore.modules[moduleId].isEditorLoading, shallow);
  const currentMode = useStore((state) => state.modeStore.modules[moduleId].currentMode, shallow);
  const hasModuleAccess = useStore((state) => state.license.featureAccess?.modulesEnabled);

  const updateIsTJDarkMode = useStore((state) => state.updateIsTJDarkMode, shallow);
  const setCurrentLayout = useStore((state) => state.setCurrentLayout, shallow);
  const navigate = useNavigate();
  const featureAccess = useStore((state) => state?.license?.featureAccess, shallow);
  const multiPlayerEditEnabled = featureAccess?.multiPlayerEdit ?? false;

  const changeToDarkMode = (newMode) => {
    updateIsTJDarkMode(newMode);
    switchDarkMode(newMode);
  };

  useEffect(() => {
    if (hasModuleAccess === false && isModuleEditor) {
      navigate('/error/restricted');
    }
  }, [hasModuleAccess, isModuleEditor]);

  // Store survives navigation between apps. Keyed on appId so page switches keep the current layout.
  useEffect(() => {
    setCurrentLayout('desktop');
  }, [appId, setCurrentLayout]);
  const currentVersionId = useStore((state) => state.currentVersionId, shallow);

  // Tag every Sentry event raised while the editor is open — including handler/async
  // errors that bypass the FallbackBoundaries — with the AppBuilder context.
  useEffect(() => {
    if (isEditorLoading) return;
    const ctx = getErrorContext();
    const scope = Sentry.getCurrentScope();
    scope.setTags({
      source: 'AppBuilder',
      appId: ctx.appId || 'n/a',
      versionId: ctx.versionId || 'n/a',
      organizationId: ctx.organizationId || 'n/a',
    });
    return () => {
      // Leaving the editor — drop the tags so other pages aren't mislabelled.
      scope.setTags({
        source: undefined,
        appId: undefined,
        versionId: undefined,
        organizationId: undefined,
      });
    };
  }, [isEditorLoading, appId, currentVersionId]);

  useCustomComponentDevPreviewSync(appId);
  useAppBuilderChrome(currentMode === 'edit', darkMode);
  useBackgroundJobSwitchers(appId);

  //TODO: This can be added to the mode slice and set based on the mode
  if (isEditorLoading) {
    return (
      <div className={cx('apploader', { 'dark-theme theme-dark': darkMode })}>
        <TJLoader />
      </div>
    );
  }
  return (
    <div className={cx('wrapper', { editor: currentMode === 'edit' })}>
      {/* Last-resort boundary — catches anything the panel-level boundaries miss. */}
      <FallbackBoundary label="App builder" location="Editor" darkMode={darkMode}>
        <AppBuilderTooltipProvider>
          <ModuleProvider moduleId={moduleId} appType={appType} isModuleMode={false} isModuleEditor={isModuleEditor}>
            <Suspense fallback={<div>Loading...</div>}>
              <EditorHeader darkMode={darkMode} appType={appType} />
            </Suspense>

            {window?.public_config?.ENABLE_MULTIPLAYER_EDITING === 'true' && multiPlayerEditEnabled && (
              <RealtimeCursors />
            )}
            <DndProvider backend={HTML5Backend}>
              <Suspense fallback={<div>Loading...</div>}>
                <LeftSidebar switchDarkMode={changeToDarkMode} darkMode={darkMode} />
              </Suspense>
              <AppCanvas moduleId={moduleId} appId={appId} switchDarkMode={switchDarkMode} darkMode={darkMode} />
              <QueryPanel darkMode={darkMode} />
              <QueryCodeEditorTabs darkMode={darkMode} />
              <RightSideBar darkMode={darkMode} />
            </DndProvider>
            <DeletePageConfirmationModal darkMode={darkMode} />
            <QueryPermissionModal darkMode={darkMode} />
            <QueryDeleteConfirmation darkMode={darkMode} />
            <PagePermissionModal darkMode={darkMode} />
            <ComponentPermissionDialog darkMode={darkMode} />
            <Popups darkMode={darkMode} />
          </ModuleProvider>
        </AppBuilderTooltipProvider>
      </FallbackBoundary>
    </div>
  );
};
