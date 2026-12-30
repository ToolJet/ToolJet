import { getEditionSpecificSlice } from '@/modules/common/helpers/getEditionSpecificSlice';
import { toast } from 'react-hot-toast';
import { AsyncQueryHandler } from '@/AppBuilder/_utils/async-query-handler';
import _, { isEmpty } from 'lodash';
import { resolveReferences, loadPyodide, hasCircularDependency } from '@/_helpers/utils';
import { fetchOAuthToken, fetchOauthTokenForSlackAndGSheet } from '@/AppBuilder/_utils/auth';
import { dataqueryService, workflowExecutionsService } from '@/_services';
import moment from 'moment';
import axios from 'axios';
import { validateMultilineCode } from '@/_helpers/utility';
import { convertMapSet, getQueryVariables, isStreamingQuery } from '@/AppBuilder/_utils/queryPanel';
import { openQueryStream } from '@/AppBuilder/_utils/queryStreamClient';
import {
  getStreamState,
  registerQueryStream,
  unregisterQueryStream,
  closeQueryStream,
} from '@/AppBuilder/_utils/queryStreams';
import { getPreviewQueryParams } from '@/_helpers/routes';
import { queryAbortControllers, isAbortError } from '@/AppBuilder/_utils/queryAbort';
import { ABORT_UNSUPPORTED_KINDS, defaultSources, TJ_QUERY_ERROR_TYPE } from '@/AppBuilder/QueryManager/constants';
import { timerRegistry } from '@/AppBuilder/_helpers/timerRegistry';
import { deepClone } from '@/_helpers/utilities/utils.helpers';
import { LIBRARY_KIND, libraryTemplateState, mergeLibraryInputs, runArgNames } from '@/AppBuilder/_utils/libraryQuery';
import {
  isQueryLibraryMode,
  libraryRunBlocker,
  libraryRunEnvironment,
  viewedSavedLibraryVersion,
  withViewedLibraryVersion,
  viewedLibraryDraft,
  viewedLibraryVersionId,
} from '@/AppBuilder/_stores/slices/queryLibrarySlice';
import { canRefreshQueryCache } from '@/AppBuilder/_utils/queryResponseCache';
import {
  reconcileQueryPeriodicRun,
  pauseQueryPeriodicRun,
  resumeQueryPeriodicRun,
} from '@/AppBuilder/_stores/slices/componentsSlice';
import { QUERY_PANEL_RESIZE, parseStoredQueryPanelWidth } from '@/AppBuilder/panelLayout';
import { RIGHT_SIDE_BAR_TAB } from '@/AppBuilder/RightSideBar/rightSidebarConstants';
import { emptyPreviewParameters } from '@/AppBuilder/QueryManager/Components/previewParameters';
import * as compareGuard from '@ee/modules/CodeMode/AppBuilder/CodeDiff/compareGuard';
import * as strictMode from '@ee/modules/CodeMode/AppBuilder/Widgets/LibraryComponent/isolation/strictMode';
import { classifyWorkflowEvent, syncWorkflowOutcome } from './workflowQueryResults';

const BLOCKED_WRITE_MESSAGE = compareGuard.BLOCKED_WRITE_MESSAGE ?? '';
const writeBlockedInCompare = compareGuard.writeBlockedInCompare ?? (() => false);

const runtimePanelPreferences = JSON.parse(localStorage.getItem('runtimePanelPreferences')) ?? {};

const readStoredQueryPanelWidth = () => {
  try {
    return parseStoredQueryPanelWidth(localStorage.getItem(QUERY_PANEL_RESIZE.storageKey));
  } catch {
    return null;
  }
};

// tj-403 = data-source query-run permission denied; toast in every mode, unlike ordinary query failures
const toastIfQueryRunRestricted = (errorData) => {
  if (errorData?.data?.type === TJ_QUERY_ERROR_TYPE.FORBIDDEN) toast.error(errorData.data.responseObject.responseBody);
};

const resolveLibraryDefault = (value) => resolveReferences(value, undefined);

// Inputs in the library editor have no consumer to bind them: `input` is each declared input's default, unless the
// run itself was given values for it.
const libraryEditorInput = (query, supplied = {}) =>
  mergeLibraryInputs(query?.options?.inputs, supplied ?? {}, resolveLibraryDefault);

// The library editor runs on the environment its version dropdown shows; everything else on the app's.
const runEnvironment = (state, moduleId, queryId) =>
  (isQueryLibraryMode(state) && libraryRunEnvironment(state, queryId)) || state.selectedEnvironment;

const libraryFailure = ({ message, description = message, data }) => ({
  status: 'failed',
  message,
  description,
  data: data ?? { message, description },
});

// The result fields a failed or aborted run leaves on the query. A run start no longer blanks the
// query (bound components keep the previous result while it loads), so a run that settles without
// a result writes this blank itself: the query ends up exactly as it did when the start blanked it.
const clearedQueryResult = () => ({
  data: [],
  rawData: [],
  metadata: undefined,
  request: undefined,
  response: undefined,
  responseHeaders: undefined,
  error: undefined,
});

// Rendering a point in app history: normal runs send its snapshotId (dataqueryService.run), but the stream routes
// can't run a query as it was then, so live queries don't stream there.
const isRenderingHistorySnapshot = () =>
  !!getPreviewQueryParams().snapshot && window.location.pathname.includes('/applications/');
// Newest `max` items. A size of 0 (the server accepts it) keeps nothing: slice(-0) would keep the whole array and the
// buffer would grow without bound. With 0, data stays empty and each batch is still exposed as rawData / onMessage.
const lastItems = (items, max) => (max > 0 ? items.slice(-max) : []);
const SNAPSHOT_STREAM_MESSAGE = "Live queries don't stream while viewing an app history snapshot.";

const initialState = {
  isQueryPaneExpanded: runtimePanelPreferences?.isExpanded ?? false,
  // The runtime drawer's tab ('inspect' | 'debugger').
  runtimePanelTab: 'inspect',
  isDraggingQueryPane: false,
  // eslint-disable-next-line no-constant-binary-expression
  queryPanelHeight: runtimePanelPreferences?.isExpanded ? 30 : 0,
  selectedQuery: null,
  queryHydrationRevision: 0,
  previewPanelHeight: 0,
  // Dragged width of the right-side query panel in px; null keeps the default width.
  queryPanelWidth: readStoredQueryPanelWidth(),
  selectedDataSource: null,
  queryToBeRun: null,
  previewLoading: false,
  queryPreviewData: '',
  queryPreviewCache: undefined,
  // The parameters the last Preview ran with no value, which Preview names under its result.
  previewEmptyParameters: [],
  showCreateQuery: false,
  nameInputFocused: false,
  previewPanelExpanded: false,
  loadingDataQueries: false,
  isPreviewQueryLoading: false,
  queryPanelSearchTem: '',
  showQueryPermissionModal: false,
  targetBtnForMenu: null,
  menuQueryId: null,
  showQueryHandlerMenu: false,
  showDeleteConfirmation: false,
  renamingQueryId: null,
  deletingQueryId: null,
  asyncQueryRuns: [],
  // Queries whose code editor is open in a separate browser tab (see QueryManager/CodeEditorTab).
  codeEditorTabQueryIds: [],
};

// Which version and environment a run or a live stream targets. Released and public apps send no environment,
// so the server picks the released one. The live selectedEnvironment wins over the per-module
// currentAppEnvironmentId, which is frozen at mount for embedded modules.
export const resolveRunTarget = (state, moduleId) => {
  const { appStore, selectedEnvironment, isPublicAccess, currentVersionId } = state;
  const { currentAppEnvironmentId, environmentId } = appStore.modules[moduleId]?.app ?? {};
  const isReleasedApp = appStore.modules.canvas.app?.isReleasedApp;
  // IMPORTANT: This logic needs to be changed when we implement the module versioning
  // For a module, read the resolved DB version UUID from the loaded module state, not from the component
  // property (which stores a stable version name for GitSync portability).
  const versionId = moduleId !== 'canvas' ? appStore.modules[moduleId]?.app?.currentVersionId : currentVersionId;
  const targetEnvironmentId =
    isPublicAccess || isReleasedApp ? undefined : selectedEnvironment?.id || (currentAppEnvironmentId ?? environmentId);
  return { versionId, environmentId: targetEnvironmentId };
};

export const createQueryPanelSlice = (set, get) => ({
  queryPanel: {
    ...initialState,
    openCodeEditorTab: (queryId) =>
      set(
        (state) => {
          if (!state.queryPanel.codeEditorTabQueryIds.includes(queryId)) {
            state.queryPanel.codeEditorTabQueryIds.push(queryId);
          }
        },
        false,
        'openCodeEditorTab'
      ),
    closeCodeEditorTab: (queryId) =>
      set(
        (state) => {
          state.queryPanel.codeEditorTabQueryIds = state.queryPanel.codeEditorTabQueryIds.filter(
            (id) => id !== queryId
          );
        },
        false,
        'closeCodeEditorTab'
      ),
    setQueryPanelSearchTerm: (searchTerm) =>
      set(
        (state) => {
          state.queryPanel.queryPanelSearchTem = searchTerm;
        },
        false,
        'setQueryPanelSearchTerm'
      ),
    setIsDraggingQueryPane: (isDraggingQueryPane) =>
      set(
        (state) => {
          state.queryPanel.isDraggingQueryPane = isDraggingQueryPane;
        },
        false,
        'setIsDraggingQueryPane'
      ),
    setIsQueryPaneExpanded: (isQueryPaneExpanded) =>
      set(
        (state) => {
          state.queryPanel.isQueryPaneExpanded = isQueryPaneExpanded;
        },
        false,
        'setIsQueryPaneExpanded'
      ),
    setRuntimePanelTab: (runtimePanelTab) =>
      set(
        (state) => {
          state.queryPanel.runtimePanelTab = runtimePanelTab;
        },
        false,
        'setRuntimePanelTab'
      ),
    // Every "inspect this" entry point (Open inspector, Entity usage links) lands here.
    openRuntimeInspector: (path) => {
      get().setSelectedNodePath(path);
      set(
        (state) => {
          state.queryPanel.runtimePanelTab = 'inspect';
          state.queryPanel.isQueryPaneExpanded = true;
        },
        false,
        'openRuntimeInspector'
      );
    },
    setQueryPanelHeight: (queryPanelHeight) => {
      const currentQueryPanelHeight = get().queryPanel.queryPanelHeight;
      if (currentQueryPanelHeight === queryPanelHeight) return;
      set(
        (state) => {
          state.queryPanel.queryPanelHeight = queryPanelHeight;
        },
        false,
        'setQueryPanelHeight'
      );
    }, // updateQueryPanelHeight
    // Selecting a different query also shows its editor in the right panel. Selections the editor makes
    // by itself (first query on load or version switch, next query after a delete) pass `reveal: false`
    // so they never open the right panel or replace what the user has open there.
    setSelectedQuery: (queryId, moduleId = 'canvas', { fromServer = false, reveal = true } = {}) => {
      if (isQueryLibraryMode(get()) && get().queryPanel.selectedQuery?.id !== queryId) {
        get().dataQuery.saveData.flush?.();
        for (const controller of queryAbortControllers.values()) controller.abort();
        queryAbortControllers.clear();
        get().queryPanel.setPreviewData('');
      }
      set((state) => {
        const isNewSelection = state.queryPanel.selectedQuery?.id !== queryId;
        if (queryId === null) {
          state.queryPanel.selectedQuery = null;
          state.queryPanel.selectedDataSource = null;
          return;
        }

        const query = withViewedLibraryVersion(
          get(),
          get().dataQuery.queries.modules[moduleId].find((query) => query.id === queryId)
        );
        if (!query) {
          // Unknown/stale id: treat as a deselection rather than leaving `undefined`
          state.queryPanel.selectedQuery = null;
          state.queryPanel.selectedDataSource = null;
          return;
        }

        // Keep the query and its datasource in sync within a single state update.
        // So query editors which key off selectedQuery and read selectedDataSource,
        // never render against a stale datasource.
        if (fromServer) state.queryPanel.queryHydrationRevision += 1;
        state.queryPanel.selectedQuery = query;
        state.queryPanel.selectedDataSource = get().queryPanel.resolveDataSourceForQuery(query);
        if (reveal && isNewSelection) {
          state.activeRightSideBarTab = RIGHT_SIDE_BAR_TAB.QUERY;
          state.isRightSidebarOpen = true;
        }
      });
      if (isQueryLibraryMode(get())) get().dataQuery.refreshLibrarySaveStatus?.();
    },
    // Resolves the datasource a query belongs to from the loaded datasource lists, falling back to the
    // built-in/default sources (REST API, RunJS, RunPy, etc.). Single source of truth used both when a query
    // is selected and when the datasource lists change (see QueryManager).
    resolveDataSourceForQuery: (query) => {
      if (!query) return null;
      const { dataSources, globalDataSources, sampleDataSource } = get();
      const selectedDS = [...dataSources, ...globalDataSources, !!sampleDataSource && sampleDataSource]
        .filter(Boolean)
        .find((datasource) => datasource.id === query?.data_source_id);
      // Library static sources are real rows with ids, so a source-less library REST/ToolJet DB draft lost its
      // source (deleted -> SET NULL). Leave it unresolved so the editor offers the Source selector, like any other kind.
      if (isQueryLibraryMode(get()) && !selectedDS && !['runjs', 'runpy'].includes(query?.kind)) return null;
      if (
        query?.kind in defaultSources &&
        (!query?.data_source_id || ['runjs', 'runpy'].includes(query?.data_source_id) || !selectedDS)
      ) {
        return defaultSources[query?.kind];
      }
      return selectedDS || null;
    },
    setIsPreviewQueryLoading: (isPreviewQueryLoading) =>
      set(
        (state) => {
          state.queryPanel.isPreviewQueryLoading = isPreviewQueryLoading;
        },
        false,
        'setIsPreviewQueryLoading'
      ),

    setPreviewPanelHeight: (newHeight) => {
      const currentPreviewPanelHeight = get().queryPanel.previewPanelHeight;
      if (currentPreviewPanelHeight === newHeight) return;
      set(
        (state) => {
          state.queryPanel.previewPanelHeight = newHeight;
        },
        false,
        'setPreviewPanelHeight'
      );
    }, // updatePreviewPanelHeight

    // Called on every drag frame; persist only when the drag ends, so a drag writes storage once.
    setQueryPanelWidth: (width, { persist = false } = {}) => {
      if (get().queryPanel.queryPanelWidth !== width) {
        set(
          (state) => {
            state.queryPanel.queryPanelWidth = width;
          },
          false,
          'setQueryPanelWidth'
        );
      }
      if (!persist) return;
      try {
        localStorage.setItem(QUERY_PANEL_RESIZE.storageKey, String(width));
      } catch {
        // Storage can be unavailable (private mode, quota); the width still holds for this session.
      }
    },
    setSelectedDataSource: (dataSource = null) =>
      set(
        (state) => {
          state.queryPanel.selectedDataSource = dataSource;
        },
        false,
        'setSelectedDataSource'
      ),
    setQueryToBeRun: (query) =>
      set(
        (state) => {
          state.queryPanel.queryToBeRun = query;
        },
        false,
        'setQueryToBeRun'
      ),
    setPreviewLoading: (status) =>
      set(
        (state) => {
          state.queryPanel.previewLoading = status;
        },
        false,
        'setPreviewLoading'
      ),
    setPreviewData: (data, cache) =>
      set(
        (state) => {
          state.queryPanel.queryPreviewData = data;
          state.queryPanel.queryPreviewCache = cache;
        },
        false,
        'setPreviewData'
      ),
    setShowCreateQuery: (showCreateQuery) =>
      set(
        (state) => {
          state.queryPanel.showCreateQuery = showCreateQuery;
        },
        false,
        'setShowCreateQuery'
      ),
    setNameInputFocused: (nameInputFocused) =>
      set(
        (state) => {
          state.queryPanel.nameInputFocused = nameInputFocused;
        },
        false,
        'setNameInputFocused'
      ),
    setPreviewPanelExpanded: (previewPanelExpanded) =>
      set(
        (state) => {
          state.queryPanel.previewPanelExpanded = previewPanelExpanded;
        },
        false,
        'setPreviewPanelExpanded'
      ),
    setLoadingDataQueries: (loadingDataQueries) =>
      set(
        (state) => {
          state.queryPanel.loadingDataQueries = loadingDataQueries;
        },
        false,
        'setLoadingDataQueries'
      ),

    setAsyncQueryRuns: (updater) =>
      set(
        (state) => {
          if (typeof updater === 'function') {
            state.queryPanel.asyncQueryRuns = updater(state.queryPanel.asyncQueryRuns);
          } else {
            state.queryPanel.asyncQueryRuns = updater;
          }
        },
        false,
        'setAsyncQueryRuns'
      ),

    onQueryConfirmOrCancel: (queryConfirmationData, isConfirm = false, mode = 'edit', moduleId = 'canvas') => {
      const { queryPanel, dataQuery, setResolvedQuery } = get();
      const { runQuery } = queryPanel;
      const { queryConfirmationList } = dataQuery;
      const filtertedQueryConfirmation = queryConfirmationList.filter(
        (query) => query.queryId !== queryConfirmationData.queryId
      );

      set(
        (state) => {
          state.dataQuery.queryConfirmationList = filtertedQueryConfirmation;
        },
        false,
        'removeQueryConfirmationItem'
      );

      isConfirm &&
        runQuery(
          queryConfirmationData.queryId,
          queryConfirmationData.queryName,
          true,
          mode,
          queryConfirmationData.parameters,
          undefined,
          undefined,
          queryConfirmationData.shouldSetPreviewData,
          false,
          moduleId,
          undefined,
          queryConfirmationData.runOptions
        );

      !isConfirm &&
        setResolvedQuery(
          queryConfirmationData.queryId,
          {
            isLoading: false,
          },
          moduleId
        );
    },

    createWorkflowAsyncHandler: ({
      executionId,
      queryId,
      processQueryResults,
      handleFailure,
      shouldSetPreviewData,
      setPreviewData,
      setResolvedQuery,
    }) => {
      const asyncHandler = new AsyncQueryHandler({
        streamSSE: (jobId) => {
          return workflowExecutionsService.streamSSE(jobId);
        },
        extractJobId: () => executionId,
        classifyEventStatus: classifyWorkflowEvent,
        callbacks: {
          onProgress: (progressData) => {
            // Update UI with progress information
            if (shouldSetPreviewData) {
              setPreviewData({ ...progressData });
            }
            setResolvedQuery(queryId, {
              isLoading: true,
              progress: progressData.progress,
              currentData: progressData.partialData || [],
            });
          },
          onComplete: async (result) => {
            await processQueryResults(result);
            // Remove the AsyncQueryHandler instance from asyncQueryRuns on completion
            get().queryPanel.setAsyncQueryRuns((currentRuns) =>
              currentRuns.filter((handler) => handler.jobId !== asyncHandler.jobId)
            );
          },
          onError: (e) => {
            const cleanData = typeof e?.error === 'object' ? { ...e.error } : e?.error;
            if (cleanData?.metadata) delete cleanData.metadata; // Remove metadata from the data object if present

            handleFailure({
              status: 'failed',
              message: e?.error?.message || 'Error running workflow',
              description: e?.error?.description || null,
              data: cleanData,
              metadata: e?.error?.metadata,
            });
            // Remove the AsyncQueryHandler instance from asyncQueryRuns on error
            get().queryPanel.setAsyncQueryRuns((currentRuns) =>
              currentRuns.filter((handler) => handler.jobId !== asyncHandler.jobId)
            );
          },
          onCancel: (data) => {
            handleFailure({
              status: 'cancelled',
              message: 'Workflow execution cancelled',
              description: data?.error?.message || 'User cancelled the workflow execution',
              data: data?.error,
            });
            // Remove the AsyncQueryHandler instance from asyncQueryRuns on cancellation
            get().queryPanel.setAsyncQueryRuns((currentRuns) =>
              currentRuns.filter((handler) => handler.jobId !== asyncHandler.jobId)
            );
          },
        },
      });

      return asyncHandler;
    },
    // Stop a query's periodic re-run at runtime (pausePeriodicRun CSA). The pause is
    // sticky: reconcile won't auto-restart it on the next manual run / option edit.
    pausePeriodicRun: (queryId, moduleId = 'canvas') => {
      pauseQueryPeriodicRun(queryId, moduleId);
    },
    // Resume a paused periodic re-run (resumePeriodicRun CSA).
    resumePeriodicRun: (queryId, moduleId = 'canvas') => {
      resumeQueryPeriodicRun(queryId, moduleId, get);
    },
    resetQuery: (queryId, moduleId = 'canvas') => {
      // A live query stops streaming and forgets its buffer and offsets: the next run starts from the latest.
      closeQueryStream(moduleId, queryId, { forgetState: true });
      const { setResolvedQuery, dataQuery } = get();
      // Only live queries carry the stream keys; other queries reset exactly as before.
      const isLive = isStreamingQuery(dataQuery.queries.modules?.[moduleId]?.find((query) => query.id === queryId));
      setResolvedQuery(
        queryId,
        {
          isLoading: false,
          data: [],
          rawData: [],
          id: queryId,
          metadata: undefined,
          request: undefined,
          response: undefined,
          responseHeaders: undefined,
          error: undefined,
          ...(isLive ? { isStreaming: false, streamStatus: 'closed', droppedCount: 0 } : {}),
        },
        moduleId,
        true
      );
    },

    runQuery: (
      queryId,
      queryName,
      confirmed = undefined,
      mode = 'edit',
      userSuppliedParameters = {},
      component,
      eventId,
      shouldSetPreviewData = false,
      isOnLoad = false,
      moduleId = 'canvas',
      callbackFns = undefined,
      runOptions = undefined // { refreshCache: true }: clear the EE response cache, run, and cache the result
    ) => {
      const {
        eventsSlice,
        dataQuery: dataQuerySlice,
        queryPanel,
        setResolvedQuery,
        appStore,
        currentVersionId,
        modeStore,
      } = get();
      const librarySession = get().queryLibrary.sessionId;
      const librarySelection = viewedLibraryVersionId(get(), queryId);
      const libraryQueryId = get().queryPanel.selectedQuery?.id;
      const obsolete = () =>
        librarySession !== get().queryLibrary.sessionId ||
        (isQueryLibraryMode(get()) &&
          (librarySelection !== viewedLibraryVersionId(get(), queryId) ||
            libraryQueryId !== get().queryPanel.selectedQuery?.id));
      const selectedEnvironment = runEnvironment(get(), moduleId, queryId);
      const {
        queryPreviewData,
        setPreviewLoading,
        setPreviewData,
        setPreviewPanelExpanded,
        executeRunPycode,
        runTransformation,
        triggerWorkflow,
        executeMultilineJS,
      } = queryPanel;
      const queryUpdatePromise = dataQuerySlice.queryUpdates[queryId];
      if (queryUpdatePromise) {
        setResolvedQuery(queryId, {
          isLoading: true,
        });
        return queryUpdatePromise.then(() =>
          get().queryPanel.runQuery(
            queryId,
            queryName,
            confirmed,
            mode,
            userSuppliedParameters,
            component,
            eventId,
            shouldSetPreviewData,
            isOnLoad,
            moduleId,
            callbackFns,
            runOptions
          )
        );
      }
      //! TODO get this using get() when migrated into slice

      const { onEvent } = eventsSlice;
      const { queryConfirmationList } = dataQuerySlice;

      //for resetting the hints when the query is run for large number of items and also child attributes
      //   const resolveStoreActions = useResolveStore.getState().actions;
      //   resolveStoreActions.resetHintsByKey(`queries.${queryName}`);

      let parameters = userSuppliedParameters;

      // In the library editor a shown saved version runs with its own options, which are never written to the draft.
      const query = withViewedLibraryVersion(
        get(),
        dataQuerySlice.queries.modules?.[moduleId].find((query) => query.id === queryId)
      );
      const isSavedLibraryVersion = !!viewedSavedLibraryVersion(get(), queryId);
      const events = eventsSlice?.module?.[moduleId]?.events || [];
      const queryEvents = events.filter((event) => event.target === 'data_query' && event.sourceId === queryId);
      // const queryEvents = [];

      let dataQuery = {};

      //for viewer we will only get the environment id from the url
      const { currentAppEnvironmentId, environmentId } = appStore.modules[moduleId]?.app ?? {};

      if (shouldSetPreviewData) {
        setPreviewPanelExpanded(true);
        setPreviewLoading(true);
        setResolvedQuery(
          queryId,
          {
            isLoading: true,
          },
          moduleId
        );

        queryPreviewData && setPreviewData('');
      }
      if (query) {
        dataQuery = JSON.parse(JSON.stringify(query));
      } else {
        throw new Error('No query selected');
      }

      if (writeBlockedInCompare(dataQuery)) {
        setResolvedQuery(queryId, { isLoading: false }, moduleId);
        return Promise.resolve({ status: 'failed', message: BLOCKED_WRITE_MESSAGE });
      }

      const refusal = strictMode.strictRefusal?.(dataQuery);
      if (refusal) {
        setResolvedQuery(queryId, { isLoading: false, error: { status: 'failed', message: refusal } }, moduleId);
        get().debugger.log({
          logLevel: 'error',
          type: 'query',
          kind: query.kind,
          key: query.name,
          message: refusal,
          errorTarget: 'Queries',
          error: { message: refusal },
          isQuerySuccessLog: false,
        });
        return Promise.resolve({ status: 'failed', message: refusal });
      }

      if (_.isEmpty(parameters)) {
        parameters = dataQuery.options?.parameters?.reduce(
          (parameters, parameter) => ({
            ...parameters,
            [parameter.name]: resolveReferences(parameter.defaultValue, undefined),
          }),
          {}
        );
      }

      const exposedValues = get().getAllExposedValues(moduleId);
      const queryState = isQueryLibraryMode(get())
        ? libraryTemplateState(exposedValues, libraryEditorInput(query, parameters))
        : { ...exposedValues, parameters };

      const options = getQueryVariables(dataQuery.options, queryState, {
        components: get().getComponentNameIdMapping(moduleId),
        queries: get().getQueryNameIdMapping(moduleId),
      });
      const disableQueryExpr = dataQuery.options?.disableQuery;
      if (disableQueryExpr) {
        const resolvedDisable = get().getResolvedValue(disableQueryExpr, queryState, moduleId);
        if (resolvedDisable) {
          const messageExpr = dataQuery.options?.disabledMessage;
          const resolvedMessage = messageExpr ? get().getResolvedValue(messageExpr, queryState, moduleId) : '';
          const trimmedMsg = typeof resolvedMessage === 'string' ? resolvedMessage.trim() : '';
          if (trimmedMsg) {
            toast(trimmedMsg, {
              icon: '⚠️',
            });
          }
          if (shouldSetPreviewData) {
            setPreviewLoading(false);
          }
          setResolvedQuery(queryId, { isLoading: false }, moduleId);
          get().debugger.log({
            logLevel: 'info',
            type: 'query',
            kind: query.kind,
            key: query.name,
            message: `Query skipped${trimmedMsg ? `: ${trimmedMsg}` : ''}`,
            errorTarget: 'Queries',
          });
          return;
        }
      }
      const shouldConfirm = !!get().getResolvedValue(dataQuery.options?.requestConfirmation, {}, moduleId);
      if (shouldConfirm) {
        const rawMessage = dataQuery.options?.confirmationMessage;
        const confirmationMessage = rawMessage ? get().getResolvedValue(rawMessage, {}, moduleId) : undefined;
        const queryConfirmation = {
          queryId,
          queryName,
          shouldSetPreviewData,
          parameters,
          confirmationMessage,
          // Kept so Yes resumes the same kind of run: a refresh stays a refresh.
          runOptions,
        };

        if (confirmed === undefined) {
          setPreviewLoading(false);
          if (!queryConfirmationList.some((query) => queryId === query.queryId)) {
            set(
              (state) => {
                state.dataQuery.queryConfirmationList = [...queryConfirmationList, queryConfirmation];
              },
              false,
              'setQueryConfirmationList'
            );
          }
          return;
        }
      }

      // Query is committed to executing now — start/refresh its periodic timer if
      // "Run this query periodically" is on. Idempotent: a tick re-running the query
      // re-enters here and no-ops when the resolved interval is unchanged. Skipped when the toggle is
      // off: an existing timer then just idles (the tick and updateDataQuery reconcile handle it).
      if (dataQuery.options?.runPeriodically) reconcileQueryPeriodicRun(queryId, moduleId, get);

      // Handler for transformation and completion of query results
      const processQueryResults = async (data, rawData = null) => {
        let finalData = data?.data;
        rawData = rawData || data;

        if (dataQuery.options.enableTransformation) {
          const language = query.options.transformationLanguage;
          finalData = await runTransformation(
            finalData,
            query.options.transformations?.[language] ?? query.options.transformation,
            query.options.transformationLanguage,
            query,
            mode,
            moduleId,
            parameters
          );

          if (finalData.status === 'failed') {
            handleFailure(finalData);
            return finalData;
          }
        }

        if (obsolete()) return { status: 'aborted' };
        if (shouldSetPreviewData) {
          setPreviewLoading(false);
          setPreviewData(finalData, data?.metadata?.cache);
        }

        if (dataQuery.options.showSuccessNotification) {
          const notificationDuration = dataQuery.options.notificationDuration * 1000 || 5000;
          toast.success(dataQuery.options.successMessage, {
            duration: notificationDuration,
          });
        }

        get().debugger.log({
          logLevel: 'success',
          type: 'query',
          kind: query.kind,
          key: query.name,
          message: 'Query executed successfully',
          isQuerySuccessLog: true,
          errorTarget: 'Queries',
        });

        setResolvedQuery(
          queryId,
          {
            isLoading: false,
            data: finalData,
            rawData,
            metadata: data?.metadata,
            request: data?.metadata?.request,
            response: data?.metadata?.response,
            responseHeaders: data?.metadata?.responseHeaders,
            error: undefined,
          },
          moduleId
        );
        const successData = { status: 'ok', data: finalData };
        onEvent('onDataQuerySuccess', queryEvents, {}, mode, moduleId);
        if (callbackFns?.onSuccess) callbackFns.onSuccess(successData);
        return successData;
      };

      // Handler for query failures
      const handleFailure = (errorData) => {
        toastIfQueryRunRestricted(errorData);
        if (obsolete()) return { status: 'aborted' };
        if (shouldSetPreviewData) {
          setPreviewLoading(false);
          setPreviewData(errorData);
        }

        get().debugger.log({
          logLevel: 'error',
          type: 'query',
          kind: query.kind,
          key: query.name,
          message: errorData?.description,
          errorTarget: 'Queries',
          error:
            query.kind === 'restapi' && errorData?.data?.type !== TJ_QUERY_ERROR_TYPE.UNAUTHORIZED
              ? {
                  substitutedVariables: options,
                  request: errorData?.data?.requestObject,
                  response: errorData?.data?.responseObject,
                }
              : errorData,
          isQuerySuccessLog: false,
        });

        setResolvedQuery(
          queryId,
          {
            isLoading: false,
            ...clearedQueryResult(),
            ...(errorData?.data?.type === TJ_QUERY_ERROR_TYPE.UNAUTHORIZED
              ? {
                  metadata: errorData?.metadata,
                  response: errorData?.data?.responseObject,
                }
              : query.kind === 'restapi'
                ? {
                    metadata: errorData?.metadata,
                    request: errorData?.data?.requestObject,
                    response: errorData?.data?.responseObject,
                    responseHeaders: errorData?.data?.responseHeaders,
                  }
                : query.kind === 'workflows'
                  ? { metadata: errorData?.metadata, response: errorData?.metadata?.response }
                  : {}),
          },
          moduleId
        );

        setResolvedQuery(
          queryId,
          {
            isLoading: false,
            error: errorData,
          },
          moduleId
        );

        onEvent('onDataQueryFailure', queryEvents);
        if (callbackFns?.onFailure) callbackFns.onFailure(errorData);
        return errorData;
      };

      if (isStreamingQuery(query)) {
        return get().queryPanel.startQueryStream({
          query,
          queryId,
          options,
          mode,
          moduleId,
          shouldSetPreviewData,
          preview: runOptions?.streamPreview === true,
          resumed: runOptions?.resumeStream === true,
          callbackFns,
          parameters,
        });
      }

      // eslint-disable-next-line no-unused-vars
      return new Promise(function (resolve, reject) {
        if (shouldSetPreviewData) {
          setPreviewLoading(true);
          queryPreviewData && setPreviewData('');
        }

        // Only flag the run as loading: the previous result (and error) stays until this run
        // settles, so bound components don't go blank. `isLoading` is the loading signal. Failure
        // and abort write clearedQueryResult() when they settle, so the end state is unchanged.
        setResolvedQuery(queryId, { isLoading: true }, moduleId);

        // Create AbortController only for fetch-based kinds. For runjs/runpy/workflows,
        // controller.abort() has no effect on the underlying execution, so registering one
        // would leave a misleading "aborted-but-still-running" state.
        const isAbortable = !ABORT_UNSUPPORTED_KINDS.has(query.kind);
        const abortController = isAbortable ? new AbortController() : null;
        if (abortController) {
          queryAbortControllers.set(queryId, abortController);
        }

        // Refresh clears every user's cached responses, so a public app's viewers get a normal run.
        // The server enforces the same rule.
        // Without caching on the query or the license, refresh is a plain run: no cache instruction is sent.
        const refreshCache =
          runOptions?.refreshCache === true &&
          canRefreshQueryCache(get(), query) &&
          !(appStore.modules.canvas.app?.isPublic && modeStore.modules.canvas.currentMode === 'view');

        let queryExecutionPromise = null;
        const libraryBlocker = libraryRunBlocker(get(), query);
        if (libraryBlocker) {
          queryExecutionPromise = Promise.resolve(libraryFailure({ message: libraryBlocker }));
        } else if (query.kind === 'runjs' && isQueryLibraryMode(get())) {
          queryExecutionPromise = get().queryPanel.runLibraryEditorJS(query, parameters, moduleId);
        } else if (query.kind === 'runjs') {
          queryExecutionPromise = executeMultilineJS(query.options?.code, query?.id, false, mode, parameters, moduleId);
        } else if (query.kind === 'runpy') {
          queryExecutionPromise = executeRunPycode(query.options?.code, query, false, mode, queryState, moduleId);
        } else if (query.kind === 'workflows') {
          queryExecutionPromise = triggerWorkflow(
            moduleId,
            query,
            query.options?.workflowId,
            query.options?.syncExecution,
            query.options?.params,
            // Live env first: per-module currentAppEnvironmentId is set once at mount (useAppData)
            // and never updated on later env switches, so embedded modules would stay pinned to
            // whatever env was active when they first mounted. Only fall back to it for released/
            // public views, where selectedEnvironment is never populated.
            selectedEnvironment?.id || (currentAppEnvironmentId ?? environmentId),
            query.options?.workflowVersionId,
            refreshCache
          );
        } else if (query.kind === LIBRARY_KIND) {
          queryExecutionPromise = get().queryPanel.runLibraryQuery(query, moduleId, {
            runInputs: parameters,
            signal: abortController?.signal,
          });
        } else if (isQueryLibraryMode(get())) {
          const libraryVersionId = viewedSavedLibraryVersion(get(), queryId)?.id;
          queryExecutionPromise = get().queryPanel.runStandaloneLibraryQuery(
            queryId,
            selectedEnvironment?.id,
            libraryVersionId
              ? { libraryVersionId }
              : {
                  draftId: viewedLibraryDraft(get(), query.id)?.id,
                  options: query.options,
                  inputs: parameters,
                },
            abortController?.signal,
            { workspaceId: get().queryLibrary.workspaceId }
          );
        } else if (isSavedLibraryVersion) {
          // The builder run endpoint runs (and saves) the query row, which is the draft; preview runs the options sent.
          queryExecutionPromise = isQueryLibraryMode(get())
            ? get().queryPanel.runStandaloneLibraryQuery(
                query.id,
                selectedEnvironment?.id,
                viewedSavedLibraryVersion(get(), query.id)?.id
                  ? { libraryVersionId: viewedSavedLibraryVersion(get(), query.id).id }
                  : {
                      draftId: viewedLibraryDraft(get(), query.id)?.id,
                      options: query.options,
                      inputs: parameters,
                    },
                abortController?.signal,
                { workspaceId: get().queryLibrary.workspaceId }
              )
            : dataqueryService.preview(
                query,
                options,
                currentVersionId,
                selectedEnvironment?.id,
                abortController?.signal
              );
        } else {
          const { versionId, environmentId: runEnvironmentId } = resolveRunTarget(get(), moduleId);
          queryExecutionPromise = dataqueryService.run(
            queryId,
            options,
            // The server saves the options a run sends. In an app built in code, where an AI turn or the CLI changes
            // queries under an open editor, only a run from the query panel (Run, or its shortcut) sends them:
            // page-load, event and code runs send none, so this editor's copy, which can be older than the stored
            // query, never overwrites it. Visual apps keep sending them, as before.
            shouldSetPreviewData || get().appStore.modules[moduleId]?.app?.buildMode !== 'code'
              ? query?.options
              : undefined,
            versionId,
            runEnvironmentId,
            modeStore.modules.canvas.currentMode,
            abortController?.signal,
            refreshCache
          );
        }

        queryExecutionPromise
          .then(async (data) => {
            if (obsolete()) {
              resolve({ status: 'aborted' });
              return;
            }
            if (data.status === 'needs_oauth') {
              localStorage.setItem('currentAppEnvironmentIdForOauth', selectedEnvironment?.id);
              const url = data.data.auth_url; // Backend generates and return sthe auth url
              fetchOAuthToken(url, dataQuery['data_source_id'] || dataQuery['dataSourceId']);
            }

            // Asynchronous query execution
            // Currently async query resolution is applicable only to workflows
            // Change this conditional to async query type check for other
            // async queries in the future
            if (query.kind === 'workflows' && data?.data?.type !== TJ_QUERY_ERROR_TYPE.UNAUTHORIZED) {
              if (data.status === 'failed') {
                const errorData = handleFailure({ status: 'failed', message: data.message });
                resolve(errorData);
                return;
              }

              // Handle sync execution response — no SSE needed
              if (data?.data?.syncExecution) {
                const executionStatus = data.data.executionStatus;
                const outcome = syncWorkflowOutcome(data.data);
                if (outcome.ok) {
                  const result = await processQueryResults(outcome.result);
                  resolve(result);
                } else {
                  const result = handleFailure({
                    status: executionStatus,
                    message: `Workflow execution ${executionStatus}`,
                    data: data.data,
                  });
                  resolve({ status: 'failed', data: result });
                }
                return;
              }

              // Async execution — use SSE handler
              const { error, completionPromise } = get().queryPanel.setupAsyncWorkflowHandler({
                data,
                queryId,
                processQueryResults,
                handleFailure,
                shouldSetPreviewData,
                setPreviewData,
                setResolvedQuery,
              });

              if (error) {
                const errorData = handleFailure({ status: 'failed', message: error });
                resolve(errorData);
                return;
              }

              if (!error && completionPromise) {
                // This early resolution pattern is temporary - once the UI fully supports
                // tracking individual async queries through their lifecycle, we can refactor
                // this to rely on the completion promise concurrently
                const result = await completionPromise;
                resolve(result);
              }
              return;
            }

            // Handle synchronous queries (original code)

            let queryStatusCode = data?.status ?? null;
            const promiseStatus = query.kind === 'runpy' ? (data?.data?.status ?? 'ok') : data.status;
            // Note: Need to move away from statusText -> statusCode
            if (
              promiseStatus === 'failed' ||
              promiseStatus === 'Bad Request' ||
              promiseStatus === 'Not Found' ||
              promiseStatus === 'Unprocessable Entity' ||
              queryStatusCode === 400 ||
              queryStatusCode === 404 ||
              queryStatusCode === 422
            ) {
              let errorData = {};
              switch (query.kind) {
                case 'runpy':
                  errorData = data.data;
                  break;
                case 'tooljetdb':
                  if (data?.error) {
                    errorData = {
                      message: data?.error?.message || 'Something went wrong',
                      description: data?.error?.message || 'Something went wrong',
                      status: data?.statusText || 'Failed',
                      data: data?.error || {},
                    };
                  } else {
                    errorData = data;
                    errorData.description = data.errorMessage || 'Something went wrong';
                  }
                  break;
                default:
                  errorData = data;
                  break;
              }

              const isClientJs =
                query.kind === 'runpy' ||
                query.kind === 'runjs' ||
                (query.kind === LIBRARY_KIND && query.options?.libraryKind === 'runjs');
              errorData = isClientJs && data?.data?.type !== TJ_QUERY_ERROR_TYPE.UNAUTHORIZED ? data?.data : data;
              const result = handleFailure(errorData);
              resolve(result);
              return;
            } else {
              const rawData = data.data;
              const result = await processQueryResults(data, rawData);
              resolve(result);
            }
          })
          .catch((e) => {
            if (obsolete()) {
              resolve({ status: 'aborted' });
              return;
            }
            // User-initiated abort — clear loading silently, log to debugger, do not fire failure events
            if (isAbortError(e)) {
              setResolvedQuery(queryId, { isLoading: false, ...clearedQueryResult() }, moduleId);
              get().debugger.log({
                logLevel: 'warning',
                type: 'query',
                kind: query.kind,
                key: query.name,
                message: 'Query aborted by user',
                isQuerySuccessLog: false,
                errorTarget: 'Queries',
              });
              resolve({ status: 'aborted' });
              return;
            }
            const { error } = e;
            const errorMessage = typeof error === 'string' ? error : error?.message || 'Unknown error';
            if (mode !== 'view') toast.error(errorMessage);
            const result = handleFailure({
              status: 'failed',
              message: errorMessage,
              data: e?.data || {},
              description: errorMessage,
            });
            resolve({ status: 'failed', message: errorMessage });
          })
          .finally(() => {
            if (abortController && queryAbortControllers.get(queryId) === abortController) {
              queryAbortControllers.delete(queryId);
            }
          });
      });
    },

    /**
     * Aborts an in-flight query (run or preview) on the client.
     * Cancels the pending fetch via AbortController. The server keeps processing —
     * this only stops the client from waiting for the response.
     */
    abortQuery: (queryId, moduleId = 'canvas') => {
      // A live query stops streaming but keeps its buffer and offsets, so a later run resumes where it stopped.
      const closedStream = closeQueryStream(moduleId, queryId);
      const controller = queryAbortControllers.get(queryId);
      if (controller) {
        controller.abort();
        queryAbortControllers.delete(queryId);
      }
      // Always clear loading states — covers both the run path and the preview path,
      // and recovers any stuck state even if the controller was already cleaned up.
      const setResolvedQuery = get().setResolvedQuery;
      if (queryId && setResolvedQuery) setResolvedQuery(queryId, { isLoading: false }, moduleId);
      get().queryPanel.setIsPreviewQueryLoading(false);
      get().queryPanel.setPreviewLoading(false);
      return !!controller || closedStream;
    },

    /**
     * Live (streaming) query: opens the stream, keeps a rolling buffer in queries.<name>.data, fires
     * onDataQuerySuccess when the stream first opens, onMessage per batch and onDataQueryFailure on a terminal
     * error. The buffer and offsets live in the stream registry so a page switch can close the stream and a
     * later run resumes where it stopped.
     */
    startQueryStream: ({
      query,
      queryId,
      options,
      mode,
      moduleId = 'canvas',
      shouldSetPreviewData = false,
      preview = false,
      resumed = false, // reopened after a page switch: the app's load events don't fire again
      callbackFns,
      parameters,
    }) => {
      const state = get();
      const { setResolvedQuery } = state;
      const { setPreviewLoading, setPreviewData, runTransformation } = state.queryPanel;
      const { onEvent } = state.eventsSlice;
      // Read when each event fires, so event edits reach an open stream without a re-run.
      const queryEvents = () =>
        (get().eventsSlice.module?.[moduleId]?.events || []).filter(
          (event) => event.target === 'data_query' && event.sourceId === queryId
        );

      // A restart (run-query on an open stream) closes the old one first, so its onClosed runs before we
      // mark the new one as connecting.
      closeQueryStream(moduleId, queryId);

      if (isRenderingHistorySnapshot()) {
        const error = { status: 'failed', message: SNAPSHOT_STREAM_MESSAGE };
        setResolvedQuery(queryId, { isLoading: false, isStreaming: false, streamStatus: 'closed', error }, moduleId);
        if (shouldSetPreviewData) {
          setPreviewLoading(false);
          setPreviewData(error);
        }
        state.debugger.log({
          logLevel: 'error',
          type: 'query',
          kind: query.kind,
          key: query.name,
          message: SNAPSHOT_STREAM_MESSAGE,
          errorTarget: 'Queries',
          error,
          isQuerySuccessLog: false,
        });
        callbackFns?.onFailure?.(error);
        return Promise.resolve(error);
      }

      const { versionId, environmentId } = resolveRunTarget(state, moduleId);
      const saved = getStreamState(moduleId, queryId);
      let maxBufferSize = saved.buffer.length || 1;
      let opened = false;
      // False once this stream is closed or replaced: late callbacks (a batch still in its transformation) must
      // not write over the state of the stream that replaced it.
      let active = true;
      let chain = Promise.resolve();

      const publish = (extra = {}) =>
        setResolvedQuery(queryId, { data: [...saved.buffer], droppedCount: saved.dropped, ...extra }, moduleId);

      const transform = async (batch) => {
        if (!query.options?.enableTransformation) return batch;
        const language = query.options.transformationLanguage;
        const out = await runTransformation(
          batch,
          query.options.transformations?.[language] ?? query.options.transformation,
          language,
          query,
          mode,
          moduleId,
          parameters
        );
        return out?.status === 'failed' ? null : out;
      };

      setResolvedQuery(
        queryId,
        { isLoading: true, isStreaming: true, streamStatus: 'connecting', error: undefined },
        moduleId
      );
      if (shouldSetPreviewData) setPreviewLoading(true);

      // The editor route saves the authored options it receives. They go with the first connect only: a reconnect
      // re-sending them would overwrite edits the builder made while the stream was open.
      const reconnectBody = { resolvedOptions: options, ...(preview ? { preview: true } : {}) };
      const handle = openQueryStream({
        // The route's mode follows the editor/viewer mode, as a run's does (dataqueryService.run).
        url: dataqueryService.streamUrl(
          queryId,
          versionId,
          environmentId,
          state.modeStore?.modules?.canvas?.currentMode ?? mode
        ),
        body: {
          ...reconnectBody,
          // Same rule as a run: code-built apps only send options from a query-panel run.
          options:
            shouldSetPreviewData || state.appStore.modules[moduleId]?.app?.buildMode !== 'code'
              ? query.options
              : undefined,
        },
        reconnectBody,
        // A preview stops at the server's preview duration instead of reconnecting for ever.
        stopOnMaxDuration: preview,
        offsets: saved.offsets,
        onStatus: (streamStatus) => {
          if (!active) return;
          // 'ended': a preview reached its maximum duration. Terminal like 'closed', and not an error.
          const finished = streamStatus === 'closed' || streamStatus === 'ended';
          if (finished || streamStatus === 'error') {
            active = false;
            unregisterQueryStream(moduleId, queryId);
          }
          if (streamStatus === 'error') return; // onError writes the full failure state
          setResolvedQuery(
            queryId,
            {
              streamStatus,
              isStreaming: !finished,
              ...(finished ? { isLoading: false } : {}),
            },
            moduleId
          );
          if (finished && shouldSetPreviewData) setPreviewLoading(false);
        },
        onOpen: ({ maxBufferSize: max }) => {
          if (!active) return;
          maxBufferSize = max;
          saved.buffer = lastItems(saved.buffer, max);
          publish({ isLoading: false, isStreaming: true, streamStatus: 'open' });
          if (shouldSetPreviewData) {
            setPreviewLoading(false);
            setPreviewData([...saved.buffer]);
          }
          if (!opened) {
            opened = true;
            if (!resumed) onEvent('onDataQuerySuccess', queryEvents(), {}, mode, moduleId);
            callbackFns?.onSuccess?.({ status: 'ok', data: [...saved.buffer] });
          }
        },
        // Batches are applied in order even though a transformation is async.
        onMessages: (messages, dropped) =>
          (chain = chain.then(async () => {
            if (!active) return;
            saved.dropped += dropped;
            const batch = await transform(messages);
            if (batch === null || !active) return;
            saved.buffer = lastItems([...saved.buffer, ...(Array.isArray(batch) ? batch : [batch])], maxBufferSize);
            publish({ rawData: messages });
            if (shouldSetPreviewData) setPreviewData([...saved.buffer]);
            onEvent('onMessage', queryEvents(), {}, mode, moduleId);
          })),
        onError: (error) => {
          // onStatus('error') runs first and already marked this stream inactive and unregistered it.
          setResolvedQuery(queryId, { isLoading: false, isStreaming: false, streamStatus: 'error', error }, moduleId);
          if (shouldSetPreviewData) {
            setPreviewLoading(false);
            setPreviewData(error);
          }
          get().debugger.log({
            logLevel: 'error',
            type: 'query',
            kind: query.kind,
            key: query.name,
            message: error?.message || 'Live query failed',
            errorTarget: 'Queries',
            error,
            isQuerySuccessLog: false,
          });
          // A refusal (403) toasts in every mode, as toastIfQueryRunRestricted does for a run.
          if (error?.status === 403) toast.error(error.message);
          if (!resumed) onEvent('onDataQueryFailure', queryEvents());
          callbackFns?.onFailure?.(error);
        },
      });

      registerQueryStream(moduleId, queryId, {
        close: () => {
          active = false;
          handle.close();
        },
        // Writes status only: with forgetState the saved buffer is already gone when this runs.
        onClosed: () => {
          setResolvedQuery(queryId, { isLoading: false, isStreaming: false, streamStatus: 'closed' }, moduleId);
          if (shouldSetPreviewData) get().queryPanel.setPreviewLoading(false);
        },
      });
      return Promise.resolve({ status: 'ok', data: [...saved.buffer] });
    },

    previewQuery: (
      query,
      calledFromQuery = false,
      userSuppliedParameters = {},
      moduleId = 'canvas',
      callbackFns = undefined
    ) => {
      const { eventsSlice, queryPanel, appStore, currentVersionId } = get();
      const librarySession = get().queryLibrary.sessionId;
      const libraryQueryId = query?.id;
      const librarySelection = viewedLibraryVersionId(get(), libraryQueryId);
      const obsolete = () =>
        librarySession !== get().queryLibrary.sessionId ||
        (isQueryLibraryMode(get()) &&
          (librarySelection !== viewedLibraryVersionId(get(), libraryQueryId) ||
            libraryQueryId !== get().queryPanel.selectedQuery?.id));
      const selectedEnvironment = runEnvironment(get(), moduleId, query?.id);
      query = withViewedLibraryVersion(get(), query);
      const {
        queryPreviewData,
        setPreviewLoading,
        setPreviewData,
        setPreviewPanelExpanded,
        executeRunPycode,
        runTransformation,
        triggerWorkflow,
        executeMultilineJS,
        setIsPreviewQueryLoading,
      } = queryPanel;
      const queryUpdatePromise = get().dataQuery.queryUpdates[query?.id];
      if (queryUpdatePromise) {
        setPreviewLoading(true);
        setIsPreviewQueryLoading(true);
        return queryUpdatePromise.then(() =>
          get().queryPanel.previewQuery(query, calledFromQuery, userSuppliedParameters, moduleId, callbackFns)
        );
      }
      // Live queries preview by streaming into the preview panel (capped by the server's preview duration). The
      // editor's unsaved options were flushed by the wait above, so runQuery reads the current query from the store.
      if (isStreamingQuery(query)) {
        // The pending-save wait above set the header's running state; a stream settles through the preview panel's
        // loading instead (startQueryStream), so nothing else would clear this one.
        setIsPreviewQueryLoading(false);
        return get().queryPanel.runQuery(
          query.id,
          query.name,
          true,
          'edit',
          userSuppliedParameters,
          undefined,
          undefined,
          true,
          false,
          moduleId,
          callbackFns,
          { streamPreview: true }
        );
      }
      const { onEvent } = eventsSlice;

      let parameters = userSuppliedParameters;

      const app = appStore.modules[moduleId]?.app ?? {};

      // passing current env through props only for querymanager
      const { environmentId } = app;
      const currentAppEnvironmentId = selectedEnvironment?.id || '';

      // const queryPanelState = useQueryPanelStore.getState();
      // const { queryPreviewData } = queryPanelState;

      // const queryEvents = useAppDataStore
      //   .getState()
      //   .events.filter((event) => event.target === 'data_query' && event.sourceId === query.id);
      const queryEvents = [];
      setPreviewLoading(true);
      setIsPreviewQueryLoading(true);
      setPreviewPanelExpanded(true);
      if (queryPreviewData) {
        setPreviewData('');
      }

      if (_.isEmpty(parameters)) {
        parameters = query.options?.parameters?.reduce(
          (parameters, parameter) => ({
            ...parameters,
            [parameter.name]: resolveReferences(parameter.defaultValue, undefined),
          }),
          {}
        );
      }

      if (!calledFromQuery) {
        const emptyParameters = emptyPreviewParameters(query.options?.parameters, parameters);
        set((state) => {
          state.queryPanel.previewEmptyParameters = emptyParameters;
        });
      }

      const exposedValues = get().getAllExposedValues(moduleId);
      const queryState = isQueryLibraryMode(get())
        ? libraryTemplateState(exposedValues, libraryEditorInput(query, parameters))
        : { ...exposedValues, parameters };
      const options = getQueryVariables(query.options, queryState, {
        components: get().getComponentNameIdMapping(),
        queries: get().getQueryNameIdMapping(),
      });

      return new Promise(function (resolve, reject) {
        // Create AbortController only for fetch-based preview kinds. See runQuery for rationale.
        const isAbortable = !ABORT_UNSUPPORTED_KINDS.has(query.kind);
        const abortController = isAbortable ? new AbortController() : null;
        if (abortController) {
          queryAbortControllers.set(query?.id, abortController);
        }

        let queryExecutionPromise = null;
        const libraryBlocker = libraryRunBlocker(get(), query);
        if (libraryBlocker) {
          queryExecutionPromise = Promise.resolve(libraryFailure({ message: libraryBlocker }));
        } else if (query.kind === 'runjs' && isQueryLibraryMode(get())) {
          queryExecutionPromise = get().queryPanel.runLibraryEditorJS(query, parameters, moduleId);
        } else if (query.kind === 'runjs') {
          queryExecutionPromise = executeMultilineJS(query.options.code, query?.id, true, '', parameters);
        } else if (query.kind === 'runpy') {
          queryExecutionPromise = executeRunPycode(query.options.code, query, true, 'edit', queryState);
        } else if (query.kind === 'workflows') {
          queryExecutionPromise = triggerWorkflow(
            moduleId,
            query,
            query.options.workflowId,
            query.options.syncExecution,
            query.options?.params,
            // currentAppEnvironmentId here is already selectedEnvironment?.id (see above) — kept for
            // consistency with the runQuery precedence.
            selectedEnvironment?.id || (currentAppEnvironmentId ?? environmentId),
            query.options?.workflowVersionId
          );
        } else if (query.kind === LIBRARY_KIND) {
          queryExecutionPromise = get().queryPanel.runLibraryQuery(query, moduleId, {
            runInputs: parameters,
            isPreview: true,
            signal: abortController?.signal,
          });
        } else {
          const libraryVersionId = viewedSavedLibraryVersion(get(), query.id)?.id;
          queryExecutionPromise = isQueryLibraryMode(get())
            ? get().queryPanel.runStandaloneLibraryQuery(
                query.id,
                selectedEnvironment?.id,
                libraryVersionId
                  ? { libraryVersionId }
                  : {
                      draftId: viewedLibraryDraft(get(), query.id)?.id,
                      options: query.options,
                      inputs: parameters,
                    },
                abortController?.signal,
                { workspaceId: get().queryLibrary.workspaceId }
              )
            : dataqueryService.preview(
                query,
                options,
                currentVersionId,
                currentAppEnvironmentId,
                abortController?.signal
              );
        }

        queryExecutionPromise
          .then(async (data) => {
            if (obsolete()) {
              resolve({ status: 'aborted' });
              return;
            }
            // Asynchronous query execution
            // Currently async query resolution is applicable only to workflows
            // Change this conditional to async query type check for other
            // async queries in the future
            if (query.kind === 'workflows') {
              if (data.status === 'failed') {
                setPreviewLoading(false);
                setIsPreviewQueryLoading(false);
                if (!calledFromQuery) setPreviewData(data);
                resolve({ status: 'failed', data });
                return;
              }

              // Handle sync execution response — no SSE needed
              if (data?.data?.syncExecution) {
                const executionStatus = data.data.executionStatus;
                if (executionStatus === 'completed') {
                  // Extract actual workflow result from the sync response envelope
                  let finalData = data.data.data;
                  if (query.options.enableTransformation) {
                    finalData = await runTransformation(
                      finalData,
                      query.options.transformation,
                      query.options.transformationLanguage,
                      query,
                      'edit',
                      moduleId
                    );
                    if (finalData.status === 'failed') {
                      setPreviewLoading(false);
                      setIsPreviewQueryLoading(false);
                      if (!calledFromQuery) setPreviewData(finalData);
                      resolve({ status: 'failed', data: finalData });
                      return;
                    }
                  }
                  setPreviewLoading(false);
                  setIsPreviewQueryLoading(false);
                  if (!calledFromQuery) setPreviewData(finalData, data?.data?.metadata?.cache);
                  resolve({ status: 'ok', data: finalData });
                } else if (executionStatus === 'waiting') {
                  const waitingData = syncWorkflowOutcome(data.data).result.data;
                  setPreviewLoading(false);
                  setIsPreviewQueryLoading(false);
                  if (!calledFromQuery) setPreviewData(waitingData);
                  resolve({ status: 'ok', data: waitingData });
                } else {
                  const errorData = {
                    status: executionStatus,
                    message: `Workflow execution ${executionStatus}`,
                    data: data.data,
                  };
                  setPreviewLoading(false);
                  setIsPreviewQueryLoading(false);
                  if (!calledFromQuery) setPreviewData(errorData);
                  resolve({ status: 'failed', data: errorData });
                }
                return;
              }

              const processQueryResultsPreview = async (result) => {
                let finalData = result?.data;
                if (query.options.enableTransformation) {
                  finalData = await runTransformation(
                    finalData,
                    query.options.transformation,
                    query.options.transformationLanguage,
                    query,
                    'edit',
                    moduleId
                  );
                  if (finalData.status === 'failed') {
                    setPreviewLoading(false);
                    setIsPreviewQueryLoading(false);
                    if (!calledFromQuery) setPreviewData(finalData);
                    return { status: 'failed', data: finalData };
                  }
                }
                setPreviewLoading(false);
                setIsPreviewQueryLoading(false);
                if (!calledFromQuery) setPreviewData(finalData);
                return { status: 'ok', data: finalData };
              };
              const handleFailurePreview = (errorData) => {
                setPreviewLoading(false);
                setIsPreviewQueryLoading(false);
                if (!calledFromQuery) setPreviewData(errorData);
                return { status: 'failed', data: errorData };
              };

              const { error, completionPromise } = get().queryPanel.setupAsyncWorkflowHandler({
                data,
                queryId: query.id,
                processQueryResults: processQueryResultsPreview,
                handleFailure: handleFailurePreview,
                shouldSetPreviewData: true,
                setPreviewData,
                setResolvedQuery: () => {}, // No resolvedQuery for preview
                resolve,
              });

              if (!error && completionPromise) {
                try {
                  // This early resolution pattern is temporary - once the UI fully supports
                  // tracking individual async queries through their lifecycle, we can refactor
                  // this to rely on the completion promise concurrently
                  const result = await completionPromise;
                  resolve(result);
                } catch (error) {
                  toast.error('Async operation failed:', error);
                  setPreviewLoading(false);
                  setIsPreviewQueryLoading(false);
                  resolve({ status: 'failed', message: error?.message || 'Unknown error' });
                }
              }
              return;
            }

            let finalData = data.data;
            let queryStatusCode = data?.status ?? null;
            const queryStatus = query.kind === 'runpy' ? (data?.data?.status ?? 'ok') : data.status;
            switch (true) {
              case queryStatus === 'Bad Request' ||
                queryStatus === 'Not Found' ||
                queryStatus === 'Unprocessable Entity' ||
                queryStatus === 'failed' ||
                queryStatusCode === 400 ||
                queryStatusCode === 404 ||
                queryStatusCode === 422: {
                let errorData = {};
                switch (query.kind) {
                  case 'runpy':
                    errorData = data.data;
                    break;
                  case 'tooljetdb':
                    if (data?.error) {
                      errorData = {
                        message: data?.error?.message || 'Something went wrong',
                        description: data?.error?.message || 'Something went wrong',
                        status: data?.statusText || 'Failed',
                        data: data?.error || {},
                      };
                    } else {
                      errorData = data;
                      errorData.description = data.errorMessage || 'Something went wrong';
                    }
                    break;
                  default:
                    errorData = data;
                    break;
                }

                toastIfQueryRunRestricted(errorData);
                onEvent('onDataQueryFailure', queryEvents);
                if (callbackFns?.onFailure) {
                  const failureData = { status: data.status, data: finalData };
                  callbackFns.onFailure(failureData);
                }
                if (!calledFromQuery) setPreviewData(errorData);
                break;
              }
              case queryStatus === 'needs_oauth': {
                const url = data.data.auth_url; // Backend generates and return sthe auth url
                const kind = data.data?.kind;
                localStorage.setItem('currentAppEnvironmentIdForOauth', currentAppEnvironmentId);
                if (['slack', 'googlesheets', 'zendesk'].includes(kind)) {
                  fetchOauthTokenForSlackAndGSheet(query.data_source_id || query.dataSourceId, data.data);
                  break;
                }
                fetchOAuthToken(url, query.data_source_id || query.dataSourceId);
                break;
              }
              case queryStatus === 'ok' ||
                queryStatus === 'OK' ||
                queryStatus === 'Created' ||
                queryStatus === 'Accepted' ||
                queryStatus === 'No Content': {
                toast(`Query ${'(' + query.name + ') ' || ''}completed.`, {
                  icon: '🚀',
                });
                if (query.options.enableTransformation) {
                  const language = query.options.transformationLanguage;
                  finalData = await runTransformation(
                    finalData,
                    query.options.transformations?.[language] ?? query.options.transformation,
                    query.options.transformationLanguage,
                    query,
                    'edit',
                    moduleId,
                    parameters
                  );
                  if (obsolete()) {
                    resolve({ status: 'aborted' });
                    return;
                  }
                  if (finalData?.status === 'failed') {
                    onEvent('onDataQueryFailure', queryEvents);
                    setPreviewLoading(false);
                    setIsPreviewQueryLoading(false);
                    const failureData = { status: data.status, data: finalData };
                    if (callbackFns?.onFailure) callbackFns.onFailure(failureData);
                    resolve(failureData);
                    if (!calledFromQuery) setPreviewData(finalData);
                    return;
                  }
                }

                if (!calledFromQuery) setPreviewData(finalData, data?.metadata?.cache);
                onEvent('onDataQuerySuccess', queryEvents, 'edit');

                if (callbackFns?.onSuccess) {
                  const successData = { status: data.status, data: finalData };
                  callbackFns.onSuccess(successData);
                }
                break;
              }
            }
            setPreviewLoading(false);
            setIsPreviewQueryLoading(false);
            resolve({ status: data.status, data: finalData });
          })
          .catch((err) => {
            if (obsolete()) {
              resolve({ status: 'aborted' });
              return;
            }
            // User-initiated abort — silent unwind, log to debugger, do not toast
            if (isAbortError(err)) {
              setPreviewLoading(false);
              setIsPreviewQueryLoading(false);
              get().debugger.log({
                logLevel: 'warning',
                type: 'query',
                kind: query.kind,
                key: query.name,
                message: 'Query aborted by user',
                isQuerySuccessLog: false,
                errorTarget: 'Queries',
              });
              resolve({ status: 'aborted' });
              return;
            }
            const { error, data } = err;
            console.log(err, error, data);
            setPreviewLoading(false);
            setIsPreviewQueryLoading(false);
            setPreviewData(data);
            toast.error(error);
            reject({ error, data });
          })
          .finally(() => {
            if (abortController && queryAbortControllers.get(query?.id) === abortController) {
              queryAbortControllers.delete(query?.id);
            }
          });
      });
    },

    executeRunPycode: async (code, query, isPreview, mode, currentState, _moduleId = 'canvas') => {
      const {
        queryPanel: { evaluatePythonCode },
      } = get();

      if (query.restricted) {
        return {
          status: 'failed',
          message: 'Query could not be completed',
          description: 'Response code 401 (Unauthorized)',
          data: {
            type: TJ_QUERY_ERROR_TYPE.UNAUTHORIZED,
            responseObject: {
              statusCode: 401,
              responseBody: 'Unauthorized Access',
            },
          },
          metadata: {
            response: {
              statusCode: 401,
              responseBody: 'Unauthorized Access',
            },
          },
        };
      }

      return { data: await evaluatePythonCode({ code, query, isPreview, mode, currentState }) };
    },

    evaluatePythonCode: async (options, moduleId = 'canvas') => {
      const { eventsSlice, dataQuery } = get();
      const { generateAppActions } = eventsSlice;
      const { query, mode, isPreview, code, currentState, queryResult } = options;
      const appType = get().getAppType(moduleId);
      let pyodide;
      try {
        pyodide = await loadPyodide();
      } catch (errorMessage) {
        // Same shape as a Python error below. Nesting it under `data` made RunPy queries and Python
        // transformations treat a Pyodide load failure as a successful run.
        return {
          status: 'failed',
          message: errorMessage,
          description: errorMessage,
        };
      }
      const log = (line) => console.log({ line });
      let result = {};

      try {
        const resolvedState = get().getResolvedState(moduleId);
        const queriesInCurentState = deepClone(resolvedState.queries);
        const appStateVars = deepClone(resolvedState.variables) ?? {};
        if (!isEmpty(query)) {
          const actions = generateAppActions(query.id, mode, isPreview, moduleId);

          for (const key of Object.keys(queriesInCurentState)) {
            queriesInCurentState[key] = {
              ...queriesInCurentState[key],
              run: () => {
                const query = dataQuery.queries.modules?.[moduleId].find((q) => q.name === key);
                return actions.runQuery(query.name, undefined, moduleId);
              },
              reset: () => {
                const query = dataQuery.queries.modules?.[moduleId].find((q) => q.name === key);
                return actions.resetQuery(query.name);
              },
              abort: () => {
                const query = dataQuery.queries.modules?.[moduleId].find((q) => q.name === key);
                return actions.abortQuery(query.name, moduleId);
              },
              getData: () => {
                const resolvedState = get().getResolvedState(moduleId);
                return resolvedState.queries[key].data;
              },

              getRawData: () => {
                const resolvedState = get().getResolvedState(moduleId);
                return resolvedState.queries[key].rawData;
              },

              getloadingState: () => {
                const resolvedState = get().getResolvedState(moduleId);
                return resolvedState.queries[key].isLoading;
              },
            };
            const cachedQuery = dataQuery.queries.modules?.[moduleId].find((q) => q.name === key);
            if (canRefreshQueryCache(get(), cachedQuery)) {
              queriesInCurentState[key].refresh = () =>
                actions.runQuery(key, undefined, moduleId, undefined, { refreshCache: true });
            }
          }

          await pyodide.globals.set('actions', actions);
        }
        await pyodide.globals.set('components', resolvedState['components']);
        await pyodide.globals.set('queries', queriesInCurentState);
        await pyodide.globals.set('tj_globals', resolvedState['globals']);
        await pyodide.globals.set('constants', resolvedState['constants']);
        await pyodide.globals.set('page', deepClone(resolvedState['page']));
        await pyodide.globals.set('parameters', currentState['parameters']);
        await pyodide.globals.set('variables', appStateVars);
        if (appType === 'module') await pyodide.globals.set('input', resolvedState['input']);
        if (queryResult) await pyodide.globals.set('data', queryResult);

        await pyodide.loadPackagesFromImports(code);
        await pyodide.loadPackage('micropip', log);

        let pyresult = await pyodide.runPythonAsync(code);
        result = await pyresult;
      } catch (err) {
        console.error(err);

        const errorType = err.message.includes('SyntaxError') ? 'SyntaxError' : 'NameError';
        const error = err.message.split(errorType + ': ')[1];
        const errorMessage = `${errorType} : ${error}`;

        result = {
          status: 'failed',
          message: errorMessage,
          description: {
            code: query?.options?.code,
            error: JSON.parse(JSON.stringify(err, Object.getOwnPropertyNames(err))),
          },
        };
      }

      return pyodide.isPyProxy(result) ? convertMapSet(result.toJs()) : result;
    },

    runTransformation: async (
      rawData,
      transformation,
      transformationLanguage = 'javascript',
      query,
      mode = 'edit',
      moduleId = 'canvas',
      parameters = {}
    ) => {
      const data = rawData;
      const {
        queryPanel: { runPythonTransformation },
        getResolvedState,
        getAppType,
      } = get();
      if (strictMode.isStrict?.()) return { status: 'failed', message: strictMode.STRICT_REFUSAL };
      let result = {};
      const currentState = getResolvedState(moduleId);
      const appType = getAppType(moduleId);

      if (isQueryLibraryMode(get()))
        return get().queryPanel.runLibraryEditorTransformation({
          transformation,
          transformationLanguage,
          data,
          query,
          moduleId,
          parameters,
        });

      if (transformationLanguage === 'python') {
        result = await runPythonTransformation(currentState, data, transformation, query, mode);
      } else if (transformationLanguage === 'javascript') {
        try {
          const { eventsSlice } = get();
          const { generateAppActions } = eventsSlice;
          const queriesInResolvedState = deepClone(currentState.queries);
          const actions = generateAppActions(query?.id, mode);

          const proxiedComponents = currentState?.components;
          const proxiedGlobals = currentState?.globals;
          const proxiedConstants = currentState?.constants;
          const proxiedVariables = currentState?.variables;
          const proxiedInput = currentState?.input;
          const proxiedPage = deepClone(currentState?.page);
          const proxiedQueriesInResolvedState = queriesInResolvedState;

          const libraryRegistry = get().jsLibraryRegistry || {};

          const evalFunction = Function(
            [
              'data',
              'moment',
              '_',
              'components',
              'queries',
              'globals',
              'variables',
              'page',
              'constants',
              ...(appType === 'module' ? ['input'] : []),
              'actions',
              ...Object.keys(libraryRegistry),
            ],
            transformation
          );

          result = evalFunction(
            data,
            moment,
            _,
            proxiedComponents,
            proxiedQueriesInResolvedState,
            proxiedGlobals,
            proxiedVariables,
            proxiedPage,
            proxiedConstants,
            ...(appType === 'module' ? [proxiedInput] : []),
            {
              logError: function (log) {
                return actions.logError.call(actions, log, true);
              },
              logInfo: function (log) {
                return actions.logInfo.call(actions, log, true);
              },
              log: function (log) {
                return actions.log.call(actions, log, true);
              },
            },
            ...Object.values(libraryRegistry)
          );
        } catch (err) {
          const stackLines = err.stack.split('\n');
          const errorLocation =
            stackLines[2]?.match(/<anonymous>:(\d+):(\d+)/) ?? stackLines[1]?.match(/<anonymous>:(\d+):(\d+)/);

          let lineNumber = null;

          if (errorLocation) {
            lineNumber = errorLocation[1] - 2;
          }

          console.log('JS execution failed: ', err);
          let error = err.message || err.stack.split('\n')[0] || 'JS execution failed';
          result = { status: 'failed', data: { message: error, description: error, lineNumber } };
          get().debugger.log({
            logLevel: result?.status === 'failed' ? 'error' : 'success',
            type: 'transformation',
            kind: query.kind,
            key: `${query.name}, transformation, line ${result?.data?.lineNumber}`,
            message: result?.message,
            error: result?.data,
            isTransformation: true,
            isQuerySuccessLog: result?.status === 'failed' ? false : true,
            errorTarget: 'Queries',
          });
        }
      }
      return result;
    },

    runPythonTransformation: async (currentState, rawData, transformation, query, mode) => {
      const {
        queryPanel: { executePycode },
      } = get();
      const data = rawData;
      try {
        return await executePycode(data, transformation, currentState, query, mode);
      } catch (error) {
        console.log(error);
      }
    },

    executePycode: async (queryResult, code, currentState, query, mode) => {
      const {
        queryPanel: { evaluatePythonCode },
      } = get();
      return await evaluatePythonCode({
        queryResult,
        code,
        query,
        mode,
        currentState,
      });
    },

    updateQuerySuggestions: (oldName, newName) => {
      const { dataQuery } = get();
      const queries = dataQuery.queries.modules.canvas;

      if (!queries[oldName]) {
        return;
      }

      const updatedQueries = {
        ...queries,
        [newName]: {
          ...queries[oldName],
          name: newName,
        },
      };

      delete updatedQueries[oldName];

      const _oldSuggestions = Object.keys(queries[oldName]).map((key) => `queries.${oldName}.${key}`);
      // useResolveStore.getState().actions.removeAppSuggestions(oldSuggestions);

      // useCurrentStateStore.getState().actions.setCurrentState({
      //   ...currentState,
      //   queries: updatedQueries,
      // });
    },
    executeWorkflow: async (moduleId = 'canvas', workflowId, _blocking = false, params = {}, appEnvId) => {
      const { getAppId, getAllExposedValues } = get();
      const appId = getAppId('canvas');
      const currentState = getAllExposedValues(moduleId);
      const resolvedParams = get().resolveReferences(moduleId, params, currentState, {}, {});

      try {
        const response = await workflowExecutionsService.execute(workflowId, resolvedParams, appId, appEnvId);
        return { data: response.result, status: 'ok' };
      } catch (e) {
        return { data: undefined, status: 'failed' };
      }
    },
    // Runs a `library` query: SQL/REST kinds on the server, RunJS in the browser (also the fallback when the
    // server answers LIBRARY_QUERY_IS_CLIENT_SIDE). Inputs are resolved here, against the consumer app's state;
    // `runInputs` (from the consumer's `queries.x.run({ ... })`) override them for this run. The library's own transformation
    // (restricted scope) runs here too, so callers get the data the app's own pipeline should see.
    runLibraryQuery: async () => ({
      status: 'failed',
      message: 'Query Library is unavailable',
      data: { message: 'Query Library is unavailable', description: 'Query Library is unavailable' },
    }),
    // RunJS inside a query library app: the same restricted scope consumers get (no components/variables/page/actions),
    // so authors see exactly what consumers will.
    runLibraryEditorJS: async () => ({
      status: 'failed',
      message: 'Query Library is unavailable',
      data: { message: 'Query Library is unavailable', description: 'Query Library is unavailable' },
    }),
    triggerWorkflow: async (
      moduleId,
      query,
      workflowAppId,
      syncExecution = true,
      params = {},
      appEnvId,
      workflowVersionId = null,
      refreshCache = false
    ) => {
      const { getAllExposedValues } = get();
      const currentState = getAllExposedValues();
      const resolvedParams = get().resolveReferences(moduleId, params, currentState, {}, {});

      if (query.restricted) {
        return {
          status: 'failed',
          message: 'Query could not be completed',
          description: 'Response code 401 (Unauthorized)',
          data: {
            type: TJ_QUERY_ERROR_TYPE.UNAUTHORIZED,
            responseObject: {
              statusCode: 401,
              responseBody: 'Unauthorized Access',
            },
          },
          metadata: {
            response: {
              statusCode: 401,
              responseBody: 'Unauthorized Access',
            },
          },
        };
      }

      try {
        const executionResponse = await workflowExecutionsService.trigger(
          workflowAppId,
          resolvedParams,
          appEnvId,
          query.id,
          syncExecution,
          workflowVersionId,
          refreshCache
        );
        return { data: executionResponse.result, status: 'ok' };
      } catch (e) {
        return {
          data: undefined,
          status: 'failed',
          message: e?.error || e?.data?.message || e?.message || 'Workflow execution failed',
        };
      }
    },

    // Helper function to convert proxy objects to plain JavaScript objects
    deproxyObject: (obj) => {
      if (obj === null || typeof obj !== 'object') {
        return obj;
      }

      // Handle arrays
      if (Array.isArray(obj)) {
        return obj.map((item) => get().queryPanel.deproxyObject(item));
      }

      // Handle Date objects
      if (obj instanceof Date) {
        return obj;
      }

      // Handle plain objects and proxy objects
      const result = {};
      for (const key in obj) {
        if (obj.hasOwnProperty(key) || key in obj) {
          try {
            result[key] = get().queryPanel.deproxyObject(obj[key]);
          } catch (error) {
            // If accessing a property throws an error (like with proxies), skip it
            continue;
          }
        }
      }
      return result;
    },

    executeMultilineJS: async (code, queryId, isPreview, mode = '', parameters = {}, moduleId = 'canvas') => {
      if (strictMode.isStrict?.()) return { status: 'failed', message: strictMode.STRICT_REFUSAL };
      const { queryPanel, dataQuery, getAllExposedValues, eventsSlice } = get();
      const { runQuery } = queryPanel;
      const { generateAppActions } = eventsSlice;
      const isValidCode = validateMultilineCode(code, true);
      const appType = get().getAppType(moduleId);

      if (isValidCode.status === 'failed') {
        return isValidCode;
      }

      // const currentState = getAllExposedValues();

      let result = {},
        error = null;

      //if user passes anything other than object, params are reset to empty
      if (typeof parameters !== 'object' || parameters === null) {
        parameters = {};
      }

      const actions = generateAppActions(queryId, mode, isPreview, moduleId);

      const queryDetails = dataQuery.queries.modules?.[moduleId].find((q) => q.id === queryId);

      if (queryDetails.restricted) {
        return {
          status: 'failed',
          message: 'Query could not be completed',
          description: 'Response code 401 (Unauthorized)',
          data: {
            type: TJ_QUERY_ERROR_TYPE.UNAUTHORIZED,
            responseObject: {
              statusCode: 401,
              responseBody: 'Unauthorized Access',
            },
          },
          metadata: {
            response: {
              statusCode: 401,
              responseBody: 'Unauthorized Access',
            },
          },
        };
      }

      const defaultParams =
        queryDetails?.options?.parameters?.reduce(
          (paramObj, param) => ({
            ...paramObj,
            [param.name]: resolveReferences(param.defaultValue, undefined), //default values will not be resolved with currentState
          }),
          {}
        ) || {};

      let formattedParams = {};
      if (queryDetails) {
        Object.keys(defaultParams).map((key) => {
          /** The value of param is replaced with defaultValue if its passed undefined */
          formattedParams[key] = parameters[key] === undefined ? defaultParams[key] : parameters[key];
        });
      } else {
        //this will handle the preview case where you cannot find the queryDetails in state.
        formattedParams = { ...parameters };
      }
      const resolvedState = get().getResolvedState(moduleId);
      const queriesInResolvedState = {};
      for (const key of Object.keys(resolvedState.queries)) {
        // Pre-resolve the query ID once so each getter does a cheap O(1) store
        // read instead of calling getResolvedState (which iterates all queries
        // and components on every access).
        const queryId = get().modules[moduleId]?.queryNameIdMapping?.[key];
        const getLiveQueryState = () =>
          queryId
            ? get().resolvedStore.modules[moduleId]?.exposedValues?.queries?.[queryId]
            : get().getResolvedState(moduleId).queries[key];

        const runWithParams = (params, callbackFns, runOptions) => {
          if (typeof params !== 'object' || params === null) {
            params = {};
          }
          const processedParams = {};
          const query = dataQuery.queries.modules?.[moduleId].find((q) => q.name === key);
          // A library consumer takes its inputs; any other query its parameters.
          runArgNames(query).forEach((name) => (processedParams[name] = params[name]));
          return actions.runQuery(query.name, processedParams, moduleId, callbackFns, runOptions);
        };
        const queryEntry = {
          run: (params, callbackFns) => runWithParams(params, callbackFns),
          reset: () => {
            const query = dataQuery.queries.modules?.[moduleId].find((q) => q.name === key);
            return actions.resetQuery(query.name);
          },
          getData: () => getLiveQueryState()?.data,
          getRawData: () => getLiveQueryState()?.rawData,
          getloadingState: () => getLiveQueryState()?.isLoading,
          abort: () => {
            const query = dataQuery.queries.modules?.[moduleId].find((q) => q.name === key);
            return actions.abortQuery(query.name, moduleId);
          },
        };
        // Live getters for all state properties so that after
        // `await queries.x.run()` any field (data, error, request, response,
        // metadata, responseHeaders, …) reflects the completed run.
        // Same as run(), but first drops every cached response of the query, then caches this run's result.
        if (
          canRefreshQueryCache(
            get(),
            dataQuery.queries.modules?.[moduleId]?.find((q) => q.name === key)
          )
        ) {
          queryEntry.refresh = (params, callbackFns) => runWithParams(params, callbackFns, { refreshCache: true });
        }
        const reservedMethods = new Set(['run', 'refresh', 'reset', 'getData', 'getRawData', 'getloadingState']);
        const liveDescriptors = {};
        for (const prop of Object.keys(resolvedState.queries[key])) {
          if (reservedMethods.has(prop)) continue;
          liveDescriptors[prop] = {
            get: () => getLiveQueryState()?.[prop],
            enumerable: true,
          };
        }
        Object.defineProperties(queryEntry, liveDescriptors);
        queriesInResolvedState[key] = queryEntry;
      }

      // Live getters so that after an `await` (e.g. `await components.modal1.open()`)
      // each component reflects the current store, including actions of children mounted meanwhile.
      // Falls back to the start-of-run value if the component is no longer in the store.
      // Keys are only the components that had a value at the start of the run, so loops over
      // `components` don't hit undefined entries (e.g. children of a collapsed Table row).
      const componentNameIdMapping = get().modules[moduleId]?.componentNameIdMapping ?? {};
      const componentsInResolvedState = {};
      for (const name of Object.keys(resolvedState.components)) {
        const componentId = componentNameIdMapping[name];
        Object.defineProperty(componentsInResolvedState, name, {
          get: () =>
            get().resolvedStore.modules[moduleId]?.exposedValues?.components?.[componentId] ??
            resolvedState.components[name],
          enumerable: true,
        });
      }

      try {
        const AsyncFunction = new Function(`return Object.getPrototypeOf(async function(){}).constructor`)();
        const libraryRegistry = get().jsLibraryRegistry || {};
        const fnParams = [
          'moment',
          '_',
          'components',
          'queries',
          'globals',
          'page',
          'axios',
          'variables',
          'actions',
          'constants',
          'setTimeout',
          'setInterval',
          'clearTimeout',
          'clearInterval',
          'requestAnimationFrame',
          'cancelAnimationFrame',
          ...(!_.isEmpty(formattedParams) ? ['parameters'] : []), // Parameters are supported if builder has added atleast one parameter to the query
          ...(appType === 'module' ? ['input'] : []), // Include 'input' only for module,
          ...Object.keys(libraryRegistry),
          code,
        ];
        var evalFn = new AsyncFunction(...fnParams);

        const fnArgs = [
          moment,
          _,
          componentsInResolvedState,
          queriesInResolvedState,
          resolvedState.globals,
          deepClone(resolvedState.page),
          axios,
          deepClone(resolvedState.variables),
          actions,
          resolvedState?.constants,
          timerRegistry.trackedSetTimeout.bind(timerRegistry),
          timerRegistry.trackedSetInterval.bind(timerRegistry),
          timerRegistry.trackedClearTimeout.bind(timerRegistry),
          timerRegistry.trackedClearInterval.bind(timerRegistry),
          timerRegistry.trackedRequestAnimationFrame.bind(timerRegistry),
          timerRegistry.trackedCancelAnimationFrame.bind(timerRegistry),
          ...(!_.isEmpty(formattedParams) ? [formattedParams] : []), // Parameters are supported if builder has added atleast one parameter to the query
          ...(appType === 'module' ? [resolvedState.input] : []), // Include 'input' only for module
          ...Object.values(libraryRegistry),
        ];
        result = {
          status: 'ok',
          data: await evalFn(...fnArgs),
        };
      } catch (err) {
        const stackLines = err.stack.split('\n');
        const errorLocation =
          stackLines[2]?.match(/<anonymous>:(\d+):(\d+)/) ?? stackLines[1]?.match(/<anonymous>:(\d+):(\d+)/);

        let lineNumber = null;

        if (errorLocation) {
          lineNumber = errorLocation[1] - 2;
        }

        console.log('JS execution failed: ', err);
        error = err.message || err.stack.split('\n')[0] || 'JS execution failed';
        result = { status: 'failed', data: { message: error, description: error, lineNumber } };
      }

      if (hasCircularDependency(result)) {
        return {
          status: 'failed',
          data: {
            message: 'Circular dependency detected',
            description: 'Cannot resolve circular dependency',
          },
        };
      }

      return result;
    },
    isQuerySelected: (queryId) => {
      return get().queryPanel.selectedQuery?.id === queryId;
    },

    setupAsyncWorkflowHandler: ({
      data,
      queryId,
      processQueryResults,
      handleFailure,
      shouldSetPreviewData,
      setPreviewData,
      setResolvedQuery,
    }) => {
      try {
        const asyncHandler = get().queryPanel.createWorkflowAsyncHandler({
          executionId: data.data.executionId,
          queryId,
          processQueryResults,
          handleFailure,
          shouldSetPreviewData,
          setPreviewData,
          setResolvedQuery,
        });

        // Process initial response and start SSE monitoring
        const { __asyncCompletionPromise } = asyncHandler.processInitialResponse(data.data);

        // Add the AsyncQueryHandler instance to asyncQueryRuns
        get().queryPanel.setAsyncQueryRuns((currentRuns) => [...currentRuns, asyncHandler]);

        if (setResolvedQuery) {
          setResolvedQuery(queryId, {
            isLoading: true,
            jobId: asyncHandler.jobId,
          });
        }

        return {
          handler: asyncHandler,
          completionPromise: __asyncCompletionPromise,
        };
      } catch (error) {
        return { error };
      }
    },
    runQueryOnShortcut: () => {
      const { queryPanel } = get();
      const { runQuery, selectedQuery } = queryPanel;
      runQuery(selectedQuery?.id, selectedQuery?.name, undefined, 'edit', {}, true, undefined, true);
    },
    previewQueryOnShortcut: (moduleId = 'canvas') => {
      const { queryPanel } = get();
      const { previewQuery, selectedQuery, selectedDataSource } = queryPanel;
      const query = {
        data_source_id: selectedDataSource.id === 'null' ? null : selectedDataSource.id,
        pluginId: selectedDataSource.pluginId,
        options: { ...selectedQuery?.options },
        kind: selectedDataSource.kind,
        name: selectedQuery?.name ?? '',
        id: selectedQuery?.id,
      };
      previewQuery(query, false, undefined, moduleId);
    },
    abortQueryOnShortcut: (moduleId = 'canvas') => {
      const { queryPanel } = get();
      const { abortQuery, selectedQuery } = queryPanel;
      abortQuery(selectedQuery?.id, moduleId);
    },
    toggleQueryPermissionModal: (show) => {
      set((state) => {
        state.queryPanel.showQueryPermissionModal = show;
      });
    },
    // queryId: the row whose ⋮ opened the menu. The menu acts on it without selecting it, so a closed
    // query editor stays closed (QM-62).
    toggleQueryHandlerMenu: (show, id, queryId) => {
      set((state) => {
        if (show) {
          state.queryPanel.targetBtnForMenu = id;
          state.queryPanel.menuQueryId = queryId ?? null;
        }
        state.queryPanel.showQueryHandlerMenu = show;
      });
    },
    setRenamingQuery: (queryId) =>
      set((state) => {
        state.queryPanel.renamingQueryId = queryId;
      }),
    deleteDataQuery: (queryId) =>
      set((state) => {
        state.queryPanel.deletingQueryId = queryId;
      }),
    // Shows the selected query's editor in the right panel, even when that query was already selected
    // (setSelectedQuery only opens the panel for a new selection). The bottom drawer holds the
    // Inspector and Debugger, so it is left as the user had it.
    revealQueryEditor: () =>
      set((state) => {
        state.activeRightSideBarTab = RIGHT_SIDE_BAR_TAB.QUERY;
        state.isRightSidebarOpen = true;
      }),
    expandQueryPaneIfNeeded: () => {
      const queryManagerPreferences = JSON.parse(localStorage.getItem('queryManagerPreferences')) ?? {
        isExpanded: true,
        queryPanelHeight: 100,
      };

      // If query pane is not expanded, expand it. The store can be folded while the remembered preference is open
      // (a blank app folds an empty panel for one visit), so either being closed means it needs expanding.
      if (!queryManagerPreferences.isExpanded || !get().queryPanel.isQueryPaneExpanded) {
        // Only a remembered-closed panel takes the default height; a remembered-open one keeps its own.
        if (!queryManagerPreferences.isExpanded) {
          const newPreferences = {
            ...queryManagerPreferences,
            isExpanded: true,
            queryPanelHeight: 70, // Default expanded height
          };
          localStorage.setItem('queryManagerPreferences', JSON.stringify(newPreferences));
        }

        // Update the store state
        set((state) => {
          state.queryPanel.isQueryPaneExpanded = true;
        });

        return true; // Indicates that expansion was needed and performed
      }

      return false; // Indicates that expansion was not needed
    },
    runStandaloneLibraryQuery: async () => ({
      status: 'failed',
      message: 'Query Library is unavailable',
      data: { message: 'Query Library is unavailable', description: 'Query Library is unavailable' },
    }),
    runLibraryEditorTransformation: async () => ({
      status: 'failed',
      message: 'Query Library is unavailable',
      data: { message: 'Query Library is unavailable', description: 'Query Library is unavailable' },
    }),
    ...getEditionSpecificSlice('createQueryLibraryQueryPanelSlice')(set, get).queryPanel,
  },
});
