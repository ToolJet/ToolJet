import { create, zustandDevTools } from './utils';
import { createUserSlice } from './slices/userSlice';
import { createOrganizationSlice } from './slices/organizationSlice';
import { createAppSlice } from './slices/appSlice';
import { createLoaderSlice } from './slices/loaderSlice';
import { createLeftSideBarSlice } from './slices/leftSideBarSlice';
import { createComponentsSlice } from './slices/componentsSlice';
import { createFlexContainerSlice } from './slices/flexContainerSlice';
import { createRightSideBarSlice } from './slices/rightSideBarSlice';
import { createModeSlice } from './slices/modeSlice';
import { createQueryPanelSlice } from './slices/queryPanelSlice';
import { createDataQuerySlice } from './slices/dataQuerySlice';
import { createDataSourceSlice } from './slices/dataSourceSlice';
import { createUndoRedoSlice } from './slices/undoRedoSlice';
import { createLayoutSlice } from './slices/layoutSlice';
import { immer } from 'zustand/middleware/immer';
// eslint-disable-next-line import/no-unresolved
import { enableMapSet } from 'immer';
import { createResolvedSlice } from './slices/resolvedSlice';
import { createEnvironmentsAndVersionsSlice } from './slices/environmentsAndVersionsSlice';
import { createAppVersionSlice } from './slices/appVersionSlice';
import { createPageMenuSlice } from './slices/pageMenuSlice';
import { createLicenseSlice } from './slices/licenseSlice';
import { createDependencySlice } from './slices/dependencySlice';
import { createGridSlice } from './slices/gridSlice';
import { createEventsSlice } from './slices/eventsSlice';
import { createMultiplayerSlice } from './slices/multiplayerSlice';
import { createCodeHinterSlice } from './slices/codeHinterSlice';
import { createDebuggerSlice } from './slices/debuggerSlice';
import { createGitSyncSlice } from './slices/gitSyncSlice';
import { createAiSlice } from './slices/aiSlice';
import { createFixWithAiSlice } from './slices/fixWithAi';
import { createWhiteLabellingSlice } from './slices/whiteLabellingSlice';
import { createFormComponentSlice } from './slices/componentSlices/formComponentSlice';
import { createInspectorSlice } from './slices/inspectorSlice';
import { createCodeSearchSlice } from './slices/codeSearchSlice';
import { createModuleSlice } from './slices/moduleSlice';
import { createLibrarySlice } from './slices/librarySlice';
import { createDataQueryFolderSlice } from './slices/dataQueryFolderSlice';
import { createEditorOverlaySlice } from './slices/editorOverlaySlice';
import { listViewComponentSlice } from './slices/componentSlices/listViewComponentSlice';
import { tableComponentSlice } from './slices/componentSlices/tableComponentSlice';
import { createBranchSlice } from './slices/branchSlice';
import { createVariablesSlice } from './slices/variablesSlice';
import * as compareGuard from '@ee/modules/CodeMode/AppBuilder/CodeDiff/compareGuard';

const exposeCompareProbe = compareGuard.exposeCompareProbe ?? (() => {});
enableMapSet();

const useStore = create(
  zustandDevTools(
    immer((...state) => ({
      ...createUserSlice(...state),
      ...createOrganizationSlice(...state),
      ...createAppSlice(...state),
      ...createLoaderSlice(...state),
      ...createLeftSideBarSlice(...state),
      ...createFlexContainerSlice(...state),
      ...createComponentsSlice(...state),
      ...createRightSideBarSlice(...state),
      ...createModeSlice(...state),
      ...createQueryPanelSlice(...state),
      ...createDataSourceSlice(...state),
      ...createDataQuerySlice(...state),
      ...createUndoRedoSlice(...state),
      ...createResolvedSlice(...state),
      ...createLayoutSlice(...state),
      ...createEnvironmentsAndVersionsSlice(...state),
      ...createAppVersionSlice(...state),
      ...createPageMenuSlice(...state),
      ...createLicenseSlice(...state),
      ...createDependencySlice(...state),
      ...createGridSlice(...state),
      ...createEventsSlice(...state),
      ...createMultiplayerSlice(...state),
      ...createCodeHinterSlice(...state),
      ...createDebuggerSlice(...state),
      ...createGitSyncSlice(...state),
      ...createAiSlice(...state),
      ...createFixWithAiSlice(...state),
      ...createWhiteLabellingSlice(...state),
      ...createInspectorSlice(...state),
      ...createCodeSearchSlice(...state),
      ...createModuleSlice(...state),
      ...createLibrarySlice(...state),
      ...createDataQueryFolderSlice(...state),
      ...createEditorOverlaySlice(...state),
      // component slices
      ...createFormComponentSlice(...state),
      ...listViewComponentSlice(...state),
      ...tableComponentSlice(...state),
      ...createBranchSlice(...state),
      ...createVariablesSlice(...state),
    })),
    { name: 'App Builder Store', anonymousActionType: 'unknown' }
  )
);

// Dynamic height: a module whose saved layout changes (a widget moved, added or deleted, a page or layout switched) is
// placed again (dynamicHeight/scheduler.js watchSavedLayouts).
useStore.subscribe(useStore.getState().getDynamicHeightScheduler().watchSavedLayouts);

exposeCompareProbe(() => useStore.getState());

export default useStore;
