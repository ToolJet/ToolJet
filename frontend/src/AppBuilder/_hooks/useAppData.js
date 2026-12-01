import { useCallback, useEffect, useRef, useState } from 'react';
import {
  setCurrentAppName,
  setCurrentAppMeta,
  markAppLoadStart,
  markAppLoaded,
} from '@/_services/frontend-metrics.service';
import {
  appService,
  appsService,
  appVersionService,
  dataqueryService,
  dataQueryFolderService,
  orgEnvironmentConstantService,
  authenticationService,
  customStylesService,
} from '@/_services';
import useStore from '@/AppBuilder/_stores/store';
import { camelCase, isEmpty, mapKeys, noop } from 'lodash';
import { usePrevious } from '@dnd-kit/utilities';
import { deepCamelCase } from '@/_helpers/appUtils';
import { useEventActions } from '../_stores/slices/eventsSlice';
import { setSuppressQueryRerun } from '@/AppBuilder/_stores/slices/componentsSlice';
import useRouter from '@/_hooks/use-router';
import { canEditModule } from '@/modules/Modules/helpers/modulePermissions';
import { extractEnvironmentConstantsFromConstantsList } from '../_utils/misc';
import { shallow } from 'zustand/shallow';
import { fetchAndSetWindowTitle, pageTitles, retrieveWhiteLabelText } from '@white-label/whiteLabelling';
import { useAppDataStore } from '@/_stores/appDataStore';
import { useAppVersionStore } from '@/_stores/appVersionStore';
import queryString from 'query-string';
import { distinctUntilChanged } from 'rxjs';
import { baseTheme } from '../_stores/utils';
import { convertAllKeysToSnakeCase, normalizeQueryTransformationOptions } from '../_stores/utils/appDataCaseConversion';
import { getPreviewQueryParams, redirectToErrorPage, getSubpath, replaceEditorURL } from '@/_helpers/routes';
import { ERROR_TYPES } from '@/_helpers/constants';
import { useLocation, useParams } from 'react-router-dom';
import { whenBranchResolved } from '@/_helpers/active-branch';
import { useMounted } from '@/_hooks/use-mount';
import useThemeAccess from './useThemeAccess';
import { appliedThemeDefinition } from '../_utils/themeAccess';
import { waitForCompareTurn } from '../_utils/compareFrame';
import { createViewerReads } from './viewerReads';
import toast from 'react-hot-toast';
import { initializeLibraries, executePreloadedJS } from '@/AppBuilder/_helpers/libraryLoader';
import * as strictMode from '@ee/modules/CodeMode/AppBuilder/Widgets/LibraryComponent/isolation/strictMode';
import * as isolationConfig from '@ee/modules/CodeMode/AppBuilder/Widgets/LibraryComponent/isolation/isolationConfig';
import { getCachedAppDefinition, setCachedAppDefinition } from '@/AppBuilder/_helpers/appDefinitionCache';
import { prefetchPacksForPages } from '@/_stores/builtinPacksStore';
import { setOnBrandColors } from '@/AppBuilder/_helpers/onBrandText';
import { clearViewAs, readViewAs, simulatedCurrentUser, takeViewAsNotice } from '@/AppBuilder/_helpers/viewAs';
import { queryAbortControllers } from '@/AppBuilder/_utils/queryAbort';

// After View as moves the preview off a page the new identity can't open, point the address bar
// and history entry at the page shown, so a refresh or back press stays on it.
const movePreviewToPage = (pages, page) => {
  const segments = window.location.pathname.split('/');
  if (pages.some((candidate) => candidate.handle === segments[segments.length - 1])) {
    segments[segments.length - 1] = page.handle;
  }
  const url = `${segments.join('/')}${window.location.search}${window.location.hash}`;
  window.history.replaceState({ ...(window.history.state || {}), id: page.id, handle: page.handle }, '', url);
};

const useAppData = (
  appId,
  moduleId,
  darkMode,
  mode = 'edit',
  {
    environmentId,
    environmentName,
    versionId,
    componentName,
    currentVersionId: releasedVersionIdPointer,
    appDataRevision,
  } = {},
  moduleMode = false,
  isModuleEditor = false,
  appSlug
) => {
  const mounted = useMounted();
  const initModules = useStore((state) => state.initModules);
  moduleMode && !mounted && initModules(moduleId);
  // Reset per-module slices on in-session pin change — stale graph references old-version IDs.
  const lastModuleVersionRef = useRef(versionId);
  const { state } = useLocation();
  const [currentSession, setCurrentSession] = useState();

  const setEditorLoading = useStore((state) => state.setEditorLoading);
  const setApp = useStore((state) => state.setApp);
  const setViewAs = useStore((state) => state.setViewAs);
  const user = useStore((state) => state.user);
  // The top-level app containing this module instance — used to let the backend verify this
  // module read is happening in the context of an app the user can edit, even when they have
  // no standalone module permission. Forwarded to appVersion.service.js getAll/getModuleVersionData.
  const parentAppId = useStore((state) => state.appStore?.modules?.['canvas']?.app?.appId);
  // Slug of the top-level host app for an embedded module. Constants are org-scoped, so an
  // anonymous public viewer (no JWT) fetches the module's constants through the parent's
  // public slug — the same anonymous-safe /public/:slug path the host app itself uses.
  const parentAppSlug = useStore((state) => state.appStore?.modules?.['canvas']?.app?.slug);
  const setCurrentVersionId = useStore((state) => state.setCurrentVersionId);
  const currentVersionId = useStore((state) => state.currentVersionId);
  const setPages = useStore((state) => state.setPages);
  const setLinkedApps = useStore((state) => state.setLinkedApps);
  const setPageSettings = useStore((state) => state.setPageSettings);
  const setQueries = useStore((state) => state.dataQuery.setQueries);
  const setFolders = useStore((state) => state.queryFolders?.setFolders);
  const setFolderMappings = useStore((state) => state.queryFolders?.setFolderMappings);
  const setSelectedQuery = useStore((state) => state.queryPanel.setSelectedQuery);
  const setComponentNameIdMapping = useStore((state) => state.setComponentNameIdMapping);
  const initDependencyGraph = useStore((state) => state.initDependencyGraph);
  const setCurrentPageId = useStore((state) => state.setCurrentPageId);
  const updateEventsField = useEventActions().updateEventsField;
  const setCurrentMode = useStore((state) => state.setCurrentMode);
  const setIsEditorReadOnly = useStore((state) => state.setIsEditorReadOnly);
  const setAppHomePageId = useStore((state) => state.setAppHomePageId);
  const setPreviewData = useStore((state) => state.queryPanel.setPreviewData);
  const setIsQueryPaneExpanded = useStore((state) => state.queryPanel.setIsQueryPaneExpanded);
  // const fetchDataSources = useStore((state) => state.fetchDataSources);
  const fetchGlobalDataSources = useStore((state) => state.fetchGlobalDataSources);
  const getAllGlobalDataSourceList = useStore((state) => state.getAllGlobalDataSourceList);
  const setResolvedConstants = useStore((state) => state.setResolvedConstants);
  const setSecrets = useStore((state) => state.setSecrets);
  const setQueryMapping = useStore((state) => state.setQueryMapping);
  const setResolvedGlobals = useStore((state) => state.setResolvedGlobals);
  const setResolvedPageConstants = useStore((state) => state.setResolvedPageConstants);
  const updateFeatureAccess = useStore((state) => state.updateFeatureAccess);
  const computePageSettings = useStore((state) => state.computePageSettings);
  const setGlobalSettings = useStore((state) => state.setGlobalSettings);
  const runOnLoadQueries = useStore((state) => state.dataQuery.runOnLoadQueries);
  const handleEvent = useStore((state) => state.eventsSlice.handleEvent);
  const clearSelectedComponents = useStore((state) => state.clearSelectedComponents);
  const setCurrentPageHandle = useStore((state) => state.setCurrentPageHandle);
  const initialiseResolvedQuery = useStore((state) => state.initialiseResolvedQuery);
  const resetExposedValues = useStore((state) => state.resetExposedValues);
  const setEnvironmentLoadingState = useStore((state) => state.setEnvironmentLoadingState);
  const updateReleasedVersionId = useStore((state) => state.updateReleasedVersionId);
  const resetUndoRedoStack = useStore((state) => state.resetUndoRedoStack);
  const initSuggestions = useStore((state) => state.initSuggestions);
  const cleanUpStore = useStore((state) => state.cleanUpStore);
  const selectedEnvironment = useStore((state) => state.selectedEnvironment);
  const setIsEditorFreezed = useStore((state) => state.setIsEditorFreezed);
  const selectedVersion = useStore((state) => state.selectedVersion);
  const setIsPublicAccess = useStore((state) => state.setIsPublicAccess);
  const setJsLibraryRegistry = useStore((state) => state.setJsLibraryRegistry);
  const setJsLibraryLoading = useStore((state) => state.setJsLibraryLoading);
  const isLicenseFetched = useStore((state) => state.isLicenseFetched);
  const startExposedValueBatch = useStore((state) => state.startExposedValueBatch);
  const flushExposedValueBatch = useStore((state) => state.flushExposedValueBatch);

  const setModulesIsLoading = useStore((state) => state?.setModulesIsLoading ?? noop);
  const setModulesList = useStore((state) => state?.setModulesList ?? noop);
  const setModuleDefinition = useStore((state) => state?.setModuleDefinition ?? noop);
  const getModuleDefinition = useStore((state) => state?.getModuleDefinition ?? noop);
  const deleteModuleDefinition = useStore((state) => state?.deleteModuleDefinition ?? noop);
  // Subscribe to THIS module's cached definition so the child useAppData effect
  // re-fires when the parent's pull/version-switch refreshes the cache. Without
  // this, the effect's deps don't change on pull (versionId stays '' for unpinned)
  // and the ModuleViewer keeps showing pre-pull content.
  const cachedModuleDefinitionForApp = useStore((state) =>
    moduleMode ? state?.modulesStore?.moduleDefinition?.[appId] : null
  );

  const fetchAllModules = useCallback(async () => {
    const allModules = [];
    let currentPage = 1;
    let totalPages = 1;

    while (currentPage <= totalPages) {
      const data = await appsService.getAll(currentPage, '', '', 'module', 'picker');
      const pageModules = data?.apps || [];

      allModules.push(...pageModules);

      const pageCount = Number(data?.meta?.total_pages);
      totalPages = Number.isFinite(pageCount) && pageCount > 0 ? pageCount : currentPage;
      currentPage += 1;
    }

    return allModules;
  }, []);

  const themeAccess = useThemeAccess();
  const detectThemeChange = useStore((state) => state.detectThemeChange);
  const setConversation = useStore((state) => state.ai?.setConversation);
  const setDocsConversation = useStore((state) => state.ai?.setDocsConversation);
  const sendMessage = useStore((state) => state.ai?.sendMessage);
  const getCreditBalance = useStore((state) => state.ai?.getCreditBalance);
  const setSelectedSidebarItem = useStore((state) => state.setSelectedSidebarItem);
  const toggleLeftSidebar = useStore((state) => state.toggleLeftSidebar);
  const pathParams = useParams();
  // A module instance has its own app slug, distinct from the parent app's route slug.
  let slug = appSlug ?? pathParams?.slug;

  const previousVersion = usePrevious(currentVersionId);
  const events = useStore((state) => state.eventsSlice.module[moduleId]?.events || []);
  const currentPageId = useStore((state) => state.modules[moduleId].currentPageId);
  const appMode = useStore((state) => state.globalSettings.appMode);
  const selectedTheme = useStore((state) => state.globalSettings.theme);
  const previousEnvironmentId = usePrevious(selectedEnvironment?.id);
  const isComponentLayoutReady = useStore((state) => state.appStore.modules[moduleId].isComponentLayoutReady);
  const pageSwitchInProgress = useStore((state) => state.pageSwitchInProgress);
  const licenseStatus = useStore((state) => state.isLicenseValid());
  const organizationId = useStore((state) => state.appStore.modules[moduleId].app.organizationId);
  const appName = useStore((state) => state.appStore.modules[moduleId].app.appName);
  const moduleAppNameFromList = useStore((state) => {
    if (!moduleMode) return null;
    const list = state.modulesStore?.modulesList ?? [];
    return list.find((m) => (m.co_relation_id ?? m.id) === appId)?.name ?? null;
  });

  // Strict mode belongs to the app on screen; pages outside an app evaluate bindings as they always did.
  useEffect(
    () => () => {
      if (!moduleMode) strictMode.setStrictForApp?.(false);
    },
    // eslint-disable-next-line react-hooks/exhaustive-deps
    []
  );

  useEffect(() => {
    setCurrentAppName(appName || '');
    return () => setCurrentAppName('');
  }, [appName]);

  useEffect(() => {
    setCurrentAppMeta({
      environment: selectedEnvironment?.name,
      version: selectedVersion?.display_name || selectedVersion?.displayName || selectedVersion?.name,
    });
    return () => setCurrentAppMeta({});
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [selectedEnvironment?.name, selectedVersion?.display_name, selectedVersion?.displayName, selectedVersion?.name]);

  useEffect(() => {
    markAppLoadStart();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(() => {
    if (isComponentLayoutReady) markAppLoaded();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [isComponentLayoutReady]);

  // Used to trigger app refresh flow after restoring app history
  const restoreTimestamp = useStore((state) => state.restoreTimestamp);
  const previousRestoreTimestamp = usePrevious(restoreTimestamp);
  // Used to trigger the same refresh in place, without unmounting the editor chrome
  const hotReloadTimestamp = useStore((state) => state.hotReloadTimestamp);
  const previousHotReloadTimestamp = usePrevious(hotReloadTimestamp);
  // Bumped when "View as" is applied or exited in preview: the same in-place refresh, for the new identity
  const viewAsReloadTimestamp = useStore((state) => state.viewAsReloadTimestamp);
  const previousViewAsReloadTimestamp = usePrevious(viewAsReloadTimestamp);
  const setCanvasReloading = useStore((state) => state.setCanvasReloading);
  const setIsComponentLayoutReady = useStore((state) => state.setIsComponentLayoutReady);

  const location = useRouter().location;

  const initialLoadRef = useRef(true);
  const promptSentRef = useRef(false);
  const isPageSwitchRef = useRef(false);

  const appTypeRef = useRef(null);
  const { isReleasedVersionId } = useStore(
    (state) => ({
      isReleasedVersionId: state?.releasedVersionId == state.currentVersionId || state.isVersionReleased,
    }),
    shallow
  );

  const fetchAndInjectCustomStyles = async (isPublicAccess = false) => {
    try {
      const head = document.head || document.getElementsByTagName('head')[0];
      let styleTag = document.getElementById('workspace-custom-css');
      if (!styleTag) {
        // If it doesn't exist, create a new style tag and append it to the head
        styleTag = document.createElement('style');
        styleTag.type = 'text/css';
        styleTag.id = 'workspace-custom-css';
        head.appendChild(styleTag);
      }
      let data;
      if (!isPublicAccess) {
        data = await customStylesService.getForAppViewerEditor(false);
      } else {
        data = await customStylesService.getForPublicApp(slug);
      }
      styleTag.innerHTML = data?.css || null;
    } catch (error) {
      // Silently handle error - custom styles are optional
    }
  };

  // Only observes pageSwitchInProgress — must not reset it. Ownership of that flag's
  // lifecycle belongs solely to appSlice.js's switchPage/doSwitch.
  useEffect(() => {
    if (pageSwitchInProgress && !moduleMode) {
      isPageSwitchRef.current = true;
    }
  }, [pageSwitchInProgress, moduleMode]);

  // Sync editor freeze state from global store to app builder store (for cross-bundle triggers like auto-sync)
  useEffect(() => {
    const unsubscribe = useAppVersionStore.subscribe((state) => {
      if (state.isEditorFreezed) {
        setIsEditorFreezed(true);
      }
    });
    return unsubscribe;
  }, [setIsEditorFreezed]);

  useEffect(() => {
    const subscription = authenticationService.currentSession
      .pipe(
        distinctUntilChanged((prev, curr) => {
          // Instance id is updated after page load, this custom comparison avoids instance_id in the comparison and prevent loadApplication from being called multiple times
          const clonedPrevState = { ...prev };
          const clonedCurrState = { ...curr };
          delete clonedPrevState.instance_id;
          delete clonedCurrState.instance_id;
          return JSON.stringify(clonedCurrState) === JSON.stringify(clonedPrevState);
        })
      )
      .subscribe(async (currentSession) => {
        setCurrentSession({
          authentication_failed: currentSession.authentication_failed,
          load_app: currentSession.load_app,
          currentUser: currentSession.current_user,
          role: currentSession.role,
          ssoUserInfo: currentSession?.current_user?.sso_user_info,
          groups: currentSession?.group_permissions
            ? ['all_users', ...currentSession.group_permissions.map((group) => group.name), currentSession?.role?.name]
            : ['all_users', currentSession?.role?.name],
        });
      });

    return () => {
      subscription && subscription.unsubscribe();
    };
  }, [moduleMode]);

  useEffect(() => {
    const exposedTheme =
      appMode && appMode !== 'auto' ? appMode : localStorage.getItem('darkMode') === 'true' ? 'dark' : 'light';
    setResolvedGlobals('theme', { name: exposedTheme }, moduleId);
  }, [appMode, darkMode, moduleId]);

  useEffect(() => {
    if (!currentSession) {
      return;
    }
    // Guards against a Module unmounted mid-load by rapid page switching: its stale promise
    // would otherwise still call startExposedValueBatch() below, opening a batch nothing
    // will ever flush (its own layout-ready cycle belongs to a fresh mount that already
    // ran its own load-and-flush) — an orphaned +1 that leaves the shared batch stuck open.
    let cancelled = false;
    if (moduleMode && mounted && lastModuleVersionRef.current !== versionId) {
      initModules(moduleId);
    }
    lastModuleVersionRef.current = versionId;
    let appDataPromise;
    let appDefinitionCacheHit = false;
    const queryParams = moduleMode ? {} : getPreviewQueryParams();
    const hasPreviewParams = !!(queryParams.version || queryParams.env);

    // Unauthenticated users must not access preview URLs even when the app is public.
    // load_app=true + authentication_failed=true is the session signal for "public app, no valid JWT".
    // Without this guard, isPublicAccess below evaluates to true (via the load_app && auth_failed branch)
    // and fetchAppBySlug is called, serving the released version to unauthenticated preview viewers.
    if (!moduleMode && hasPreviewParams && currentSession?.load_app && currentSession?.authentication_failed) {
      const subpath = getSubpath() ?? '';
      const redirectTo = encodeURIComponent(window.location.pathname + window.location.search);
      window.location.href = `${subpath}/applications/${slug}/login?redirectTo=${redirectTo}`;
      return;
    }

    const isPublicAccess =
      (currentSession?.load_app && currentSession?.authentication_failed) || (!queryParams.version && mode !== 'edit');
    const isPreviewForVersion = (mode !== 'edit' && queryParams.version) || isPublicAccess;
    // "View as" applies to a logged-in Builder previewing a version of the canvas app, and to the modules embedded in
    // it, which take the choice the canvas app's own load has already confirmed with the server. (A module never sees
    // the version in the URL, so isPublicAccess can't tell a preview from a released app there; the canvas app only
    // stores a choice in preview.)
    // A history snapshot (compare view) is loaded from its own endpoint, which never simulates anyone.
    const isSignedIn = !(currentSession?.load_app && currentSession?.authentication_failed);
    const viewAsTarget = moduleMode
      ? !isModuleEditor && mode === 'view' && isSignedIn
        ? (useStore.getState().viewAs?.target ?? null)
        : null
      : mode === 'view' && queryParams.version && !queryParams.snapshot && !isPublicAccess
        ? readViewAs(appId)
        : null;
    // Set by the catch below just before it reloads, so the reason survives the reload.
    const viewAsNotice = !moduleMode ? takeViewAsNotice(appId) : null;
    if (viewAsNotice) toast.error(viewAsNotice);

    if (moduleMode && isModuleEditor) {
      // Editing the module itself directly — appId is the module's real DB id (from the
      // route), not its co_relation_id, so this must use the same id-based fetch as a
      // regular app rather than the by-correlation endpoint (which expects co_relation_id).
      appDataPromise = isPreviewForVersion
        ? appVersionService.getAppVersionData(appId, versionId, mode)
        : appService.fetchApp(appId);
    } else if (moduleMode) {
      // The moduleDefinition cached by the parent app reflects the module from the parent's current
      // branch — not the specific version pinned on this ModuleViewer. Authenticated viewers call the
      // version API directly to get the correct pinned version. Public (unauthenticated) viewers
      // can't call that auth-gated API, so they fall back to the cached definition.
      const isUnauthenticated = currentSession?.load_app && currentSession?.authentication_failed;
      if (isUnauthenticated) {
        const moduleDefinition = getModuleDefinition(appId);
        if (moduleDefinition) {
          // Deep-clone: Zustand/Immer returns frozen objects — clone so downstream normalisation
          // can never write into the cached module definition.
          appDataPromise = Promise.resolve(JSON.parse(JSON.stringify(moduleDefinition)));
        } else {
          // versionId is a versionName string (cross-workspace stable, git-tag-backed) when the
          // bridge field is populated, a UUID module_reference_id for legacy same-workspace-only
          // pins, or '' when unpinned. The server resolver handles all three cases.
          appDataPromise = appVersionService.getModuleVersionData(appId, versionId, mode, parentAppId);
        }
      } else if (versionId) {
        // Pinned: call the by-correlation endpoint with the module_reference_id ref.
        // If the pin is stale/orphaned — the server 404s "Module version not found" because the
        // pinned version isn't on this branch (e.g. an imported pin, or a version that was
        // deleted/renamed) — fall back to the UNPINNED resolution (the module's current-branch
        // draft) instead of blanking the embed. This auto-does what the "re-select the version"
        // hint used to require by hand, and matches the inspector, which already folds a stale
        // pin to "Current branch". Only a 404 falls back; other errors still surface.
        appDataPromise = appVersionService
          .getModuleVersionData(appId, versionId, mode, parentAppId, viewAsTarget)
          .catch((err) => {
            const is404 = err?.data?.statusCode === 404 || err?.statusCode === 404;
            if (!is404) throw err;
            return appVersionService.getModuleVersionData(appId, '', mode, parentAppId, viewAsTarget);
          });
      } else {
        // Unpinned: always hit the backend — cached definition may be from the default branch,
        // not the consumer's feature branch. Server resolver correctly returns the current
        // branch's draft (or 404 if nothing is available there).
        appDataPromise = appVersionService.getModuleVersionData(appId, versionId, mode, parentAppId, viewAsTarget);
      }
    } else {
      if (isPublicAccess) {
        // releasedVersionIdPointer is only ever populated for the plain released-app viewer link
        // (validateReleasedApp) — absent for preview/edit, so this never engages there.
        appDataPromise = releasedVersionIdPointer
          ? getCachedAppDefinition(releasedVersionIdPointer, appDataRevision).then((cached) => {
              if (cached) {
                appDefinitionCacheHit = true;
                return cached;
              }
              return appService.fetchAppBySlug(slug);
            })
          : appService.fetchAppBySlug(slug);
      } else {
        // Gate on branch resolution so the app-load (and its hydration) carries the right
        // branch_id. The branch is resolved async (URL name -> id) by AppsRoute; without this
        // gate the load can race ahead with no branch_id and hydrate on the default branch.
        appDataPromise = whenBranchResolved().then(() =>
          isPreviewForVersion && queryParams.snapshot && mode !== 'edit'
            ? appVersionService.getSnapshotDefinition(appId, versionId, queryParams.snapshot)
            : isPreviewForVersion
              ? appVersionService.getAppVersionData(appId, versionId, mode, viewAsTarget)
              : appService.fetchApp(appId)
        );
      }
    }

    // A signed-in viewer of a version knows its environment and version already, so their reads start with the app
    // definition instead of one after another after it (viewerReads).
    const reads = createViewerReads({
      early:
        !moduleMode &&
        mode !== 'edit' &&
        !isPublicAccess &&
        !!queryParams.version &&
        !queryParams.snapshot &&
        !!environmentId &&
        !!versionId,
      environmentId,
      versionId,
      slug,
      mode,
      viewAsTarget,
    });

    // const appDataPromise = appService.fetchApp(appId);
    appDataPromise
      .then(async (result) => {
        if (cancelled) return;
        // Start the pack list (and the used packs' manifests) now, not when the first pack widget renders.
        prefetchPacksForPages(result?.pages);
        // Reset the AppBuilder store before populating the new app. The dependency graph and
        // resolvedStore are module-level singletons that are NOT reset between apps; on clone -> open
        // the graph still holds the previous app's edges, so setResolvedGlobals below fires a
        // dependency cascade over them before initDependencyGraph rebuilds — dereferencing resolved
        // entries that don't exist in the new app and throwing (caught + swallowed -> blank editor).
        // cleanUpStore installs a fresh graph + clears resolved values so the cascade starts clean.
        // Canvas-only (mirrors the version-change effect's own cleanUpStore); embedded modules manage
        // their own. Standalone module editor (moduleId === 'canvas') is its own canvas mount too.
        const isFreshCanvasMount = !moduleMode || moduleId === 'canvas';
        if (isFreshCanvasMount) cleanUpStore();
        // The server confirms a simulation by describing who it simulated. No description means it
        // didn't apply (e.g. CE), so drop the stale choice rather than claim it's on.
        const viewAsIdentity = viewAsTarget ? (result.view_as ?? null) : null;
        if (!moduleMode) {
          if (viewAsTarget && !viewAsIdentity) clearViewAs(appId);
          setViewAs(viewAsIdentity ? viewAsTarget : null, viewAsIdentity);
        }
        let appData = { ...result };
        // The module-by-name endpoint returns the module alone, without `editorEnvironment`
        // (that field is only populated by the parent app's fetchApp response). Fall back to
        // the environmentId prop so downstream `.id` access doesn't throw and surface a
        // misleading "Error fetching module data" toast.
        let editorEnvironment = result.editorEnvironment ?? (moduleMode ? { id: environmentId } : undefined);
        let editingVersion = result.editing_version;
        if (isPreviewForVersion) {
          // `convertAllKeysToSnakeCase` normalises the metadata envelope.
          appData = convertAllKeysToSnakeCase(appData);

          editorEnvironment = {
            id: environmentId,
            name: queryParams.env,
          };
        }
        if (isFreshCanvasMount) {
          const codeApp = (appData.build_mode ?? appData.buildMode) === 'code';
          strictMode.setStrictForApp?.(codeApp && !!isolationConfig.strictInMode?.(mode));
        }

        let constantsResp;
        if (mode !== 'edit') {
          if (moduleMode) {
            // A module's own is_public is always false, so PublicAppEnvironmentGuard 401s
            // on the module's slug. ModuleViewer already resolved the parent's environment
            // id/name — reuse them instead of re-resolving.
            editorEnvironment = { id: environmentId, name: environmentName };
            // An anonymous viewer of a public host app has no JWT, so the auth-gated
            // /environment/:id endpoint 401s and the module's constants come back empty.
            // Constants are org-scoped and the module shares the host's org, so fetch them
            // through the host's public slug instead. Authenticated viewers keep the JWT
            // path — the public slug would 403 for a private host app.
            const isUnauthenticated = currentSession?.load_app && currentSession?.authentication_failed;
            try {
              constantsResp =
                isUnauthenticated && parentAppSlug
                  ? await orgEnvironmentConstantService.getConstantsFromPublicApp(parentAppSlug, environmentId)
                  : await orgEnvironmentConstantService.getConstantsFromEnvironment(environmentId);
            } catch (error) {
              console.error('Error fetching module constants:', error);
            }
          } else {
            try {
              const queryParams = { slug: slug };

              const viewerEnvironment = await reads.environment(environmentId, queryParams);

              editorEnvironment = {
                id: viewerEnvironment?.environment?.id,
                name: viewerEnvironment?.environment?.name,
              };
              constantsResp =
                isPublicAccess && appData.is_public
                  ? await orgEnvironmentConstantService.getConstantsFromPublicApp(
                      slug,
                      viewerEnvironment?.environment?.id
                    )
                  : await reads.constants(viewerEnvironment?.environment?.id);
            } catch (error) {
              console.error('Error fetching viewer environment:', error);
            }
          }
        }

        if (mode === 'edit' && editorEnvironment?.id) {
          constantsResp = await orgEnvironmentConstantService.getConstantsFromEnvironment(editorEnvironment?.id);
        }
        // get the constants for specific environment
        if (!constantsResp) {
          constantsResp = { constants: [] };
        }
        constantsResp.constants = extractEnvironmentConstantsFromConstantsList(
          constantsResp?.constants,
          editorEnvironment?.name
        );

        !moduleMode && setIsPublicAccess(isPublicAccess && mode !== 'edit' && appData.is_public);

        fetchAndInjectCustomStyles(isPublicAccess && mode !== 'edit' && appData.is_public);

        // In the compare view, the other version may be building its app: wait for this frame's turn.
        await waitForCompareTurn({ embedded: moduleMode });
        if (cancelled) return;

        const pages = appData.pages.map((page) => {
          return page;
        });
        const conversation = appData.ai_conversation;
        const docsConversation = appData.ai_conversation_learn;
        // Modules go through the same AI init as apps: the server always returns an ai_conversation
        // for every app/module (see server ee apps service), and getCreditBalance() sets
        // aiFeaturesEnabled which gates the AI sidebar trigger. Gating this behind !moduleMode left
        // modules without a conversation (crash on open) and without the credit fetch (trigger hidden
        // unless the singleton store happened to be primed by the create-with-prompt flow).
        if (setConversation && setDocsConversation) {
          setConversation(conversation);
          setDocsConversation(docsConversation);
          // important to control ai inputs — only the editor's AI builder panel reads credit balance
          mode === 'edit' && getCreditBalance();
        }

        // if app was created from propmt, and no earlier messages are present in the conversation, send the prompt message

        // handles the getappdataby slug api call. Gets the homePageId from the appData.
        const homePageId =
          appData.editing_version?.homePageId ||
          appData.editing_version?.home_page_id ||
          appData.home_page_id ||
          appData.homePageId;

        appTypeRef.current = appData.type;

        // appId prop is undefined for public app viewers (AppsRoute skips onValidSession → extraProps never set).
        // Fall back to appData response so isReleasedApp evaluates correctly and the title omits "Preview -".
        const effectiveAppId = appId || appData?.id || appData?.appId || appData?.app_id;
        const isReleasedApp = effectiveAppId && appSlug && !environmentId && !versionId ? true : false; //Condition based on response from validate-private-app-access and validate-released-app-access apis

        setApp(
          {
            appName: appData.branch_app_name || appData.name,
            appId: appId || appData?.appId || appData?.app_id,
            slug: appData.slug,
            currentAppEnvironmentId: editorEnvironment?.id,
            isMaintenanceOn:
              'is_maintenance_on' in result
                ? result.is_maintenance_on
                : 'isMaintenanceOn' in result
                  ? result.isMaintenanceOn
                  : false,
            organizationId: appData.organizationId || appData.organization_id,
            homePageId: homePageId,
            isPublic: appData.is_public,
            creationMode: appData.creation_mode,
            appGeneratedFromPrompt: appData.app_generated_from_prompt,
            aiGenerationMetadata: appData.ai_generation_metadata || {},
            appBuilderMode: appData.app_builder_mode || 'visual',
            buildMode: appData.build_mode ?? appData.buildMode ?? 'visual',
            isReleasedApp: isReleasedApp,
            appType: appData.type,
            currentVersionId: appData.editing_version?.id || appData.current_version_id,
            co_relation_id: appData.co_relation_id,
          },
          moduleId
        );

        // Also populate the global app data store so route-level hooks can access co_relation_id
        useAppDataStore.getState().actions.updateState({ coRelationId: appData.co_relation_id });

        const liveMessages = useStore.getState().ai?.conversation?.aiConversationMessages;
        if (
          state?.prompt &&
          !promptSentRef.current &&
          (conversation?.aiConversationMessages || []).length === 0 &&
          (liveMessages || []).length === 0
        ) {
          promptSentRef.current = true;
          setSelectedSidebarItem('tooljetai');
          toggleLeftSidebar(true);
          // Structured datasources/tables the user tagged via "@mentions" in the create prompt. Sent
          // alongside the kickoff message so the backend can auto-complete the data-clarification /
          // datasource-selection / table-mapping steps for what was already referenced.
          const taggedResources = state?.taggedResources;
          const hasTaggedResources =
            taggedResources && (taggedResources.datasources?.length ?? 0) + (taggedResources.tables?.length ?? 0) > 0;
          const clearKickoffDraft = () => {
            const {
              prompt: _prompt,
              taggedResources: _taggedResources,
              attachments: _attachments,
              kickoffAttempted: _kickoffAttempted,
              ...restUsrState
            } = window.history.state?.usr || {};
            window.history.replaceState({ ...window.history.state, usr: restUsrState }, '', window.location.href);
          };
          if (state.kickoffAttempted) {
            // A reload restores an unaccepted draft for explicit retry, never silently resubmits it.
            useStore.setState((draft) => {
              draft.ai.failedSubmission = {
                conversationId: conversation.id,
                content: state.prompt,
                attachments: state.attachments || [],
              };
            });
          } else {
            window.history.replaceState(
              { ...window.history.state, usr: { ...window.history.state?.usr, kickoffAttempted: true } },
              '',
              window.location.href
            );
            sendMessage(
              state.prompt,
              {},
              {
                ...(hasTaggedResources ? { taggedResources } : {}),
                // The version store still holds the previously opened app's version at this point.
                ...(appData.editing_version?.id ? { versionId: appData.editing_version.id } : {}),
                attachments: state.attachments,
                restoreDraftOnFailure: true,
                onAccepted: clearKickoffDraft,
              },
              moduleId
            );
          }
          setIsQueryPaneExpanded(false);
        }

        if (initialLoadRef.current && !isPublicAccess && mode === 'edit') {
          // Feeds only the editor AI panel (globalDataSourceList) — no viewer consumer.
          getAllGlobalDataSourceList(appData.organizationId || appData.organization_id);
        }

        if (appData.app_builder_mode === 'ai' || (appData.build_mode ?? appData.buildMode) === 'code') {
          setSelectedSidebarItem('tooljetai');
          toggleLeftSidebar(true);
          setIsQueryPaneExpanded(false);
        }

        if (!moduleMode) {
          setIsEditorFreezed(appData.should_freeze_editor);
        }
        // Skip overriding global settings so an embedded module's own settings never overwrite the app's.
        if (!isEmbeddedModuleInstance(mode, moduleMode)) {
          const global_settings = mapKeys(
            appData.editing_version?.global_settings || appData.global_settings,
            (value, key) => camelCase(key)
          );
          if (!global_settings?.theme) {
            global_settings.theme = baseTheme;
          }
          setGlobalSettings(global_settings);
        }

        setPages(pages, moduleId);
        if (!moduleMode || moduleId === 'canvas') {
          setPageSettings(
            computePageSettings(deepCamelCase(appData?.editing_version?.page_settings ?? appData?.page_settings))
          );
        }

        // set starting page as homepage initially
        let startingPage = appData.pages.find((page) => page.id === homePageId);

        //no access to homepage, set to the next available page
        if (startingPage?.restricted && mode === 'view') {
          startingPage = appData.pages.find((page) => !page?.restricted && !page?.isPageGroup && !page?.disabled);
        }

        if (initialLoadRef.current && !moduleMode) {
          // if initial load, check if the path has a page handle and set that as the starting page
          const initialLoadPath = location.pathname.split('/').pop();

          const page = appData.pages.find((page) => page.handle === initialLoadPath && !page.isPageGroup);
          if (page) {
            // if page is disabled, and not editing redirect to home page
            const shouldRedirect = mode !== 'edit' && (page?.restricted || page?.disabled);

            if (shouldRedirect) {
              const newUrl = window.location.href.replace(initialLoadPath, startingPage.handle);
              window.history.replaceState(null, null, newUrl);

              if (page?.restricted) {
                toast.error('Access to this page is restricted. Contact admin to know more.', {
                  className: 'text-nowrap w-auto mw-100',
                });
              }
            } else {
              startingPage = page;
            }
          }

          // navigate(`/${getWorkspaceId()}/apps/${slug ?? appId}/${startingPage.handle}`);
        }

        // Add page id and handle to the state on initial load.
        // Only the main app may write the browser history entry — an embedded module instance
        // runs this same hook and would otherwise overwrite history.state.id with the module's
        // page id, which the canvas page lookup can't resolve (blanks the page on back/forward).
        if (!moduleMode) {
          const currentState = window.history.state || {};
          const pageInfo = {
            id: startingPage.id,
            handle: startingPage.handle,
          };
          const newState = { ...currentState, ...pageInfo };
          window.history.replaceState(newState, '', window.location.href);
        }

        // Sync the browser URL if it was opened with the app UUID but the app has a proper slug
        if (appData.slug && mode === 'edit' && !moduleMode) {
          const currentUrlSlug = window.location.pathname.split('/apps/')[1]?.split('/')[0];
          if (currentUrlSlug && currentUrlSlug !== appData.slug) {
            replaceEditorURL(appData.slug, startingPage.handle);
          }
        }

        setCurrentPageHandle(startingPage.handle, moduleId);
        setCurrentPageId(startingPage.id, moduleId);
        setResolvedPageConstants(
          {
            id: startingPage?.id,
            handle: startingPage?.handle,
            name: startingPage?.name,
          },
          moduleId
        );
        setComponentNameIdMapping(moduleId);
        updateEventsField('events', appData.events, moduleId);
        setLinkedApps(appData.linkedApps ?? {}, moduleId);
        if (!moduleMode) {
          updateFeatureAccess();
          setCurrentVersionId(appData.editing_version?.id || appData.current_version_id);
          setIsEditorReadOnly(false); // non-module editors are never gated by module read-only
        } else if (moduleId === 'canvas') {
          // Module opened as the main editor (not a nested module): AppLoader resets all
          // stores on mount, so feature access must be reloaded here too — otherwise
          // modulesEnabled stays false and the ModuleContainer renders with the `disabled`
          // class (opacity + pointer-events:none), breaking drops/move inside the module.
          updateFeatureAccess();
          // Needs its own currentVersionId so saveComponentChanges can reach the correct version endpoint.
          setCurrentVersionId(appData.editing_version?.id || appData.current_version_id);
          // Build-with (view-only) access → read-only editor. Security is enforced server-side;
          // this only switches the editor UI into read-only (see getShouldFreeze).
          const moduleOwnerId = appData?.user_id ?? appData?.editing_version?.app?.user_id ?? appData?.app?.user_id;
          const canEdit = canEditModule(authenticationService.currentSessionValue, appId, moduleOwnerId);
          setIsEditorReadOnly(!canEdit);
          // Backend git/branch-based freeze (e.g. first draft locked on main) was only ever
          // applied to non-module editors above — modules opened as their own editor need it too.
          setIsEditorFreezed(appData.should_freeze_editor);
        }
        setAppHomePageId(homePageId, moduleId);
        if (!moduleMode && appData.modules) {
          setModuleDefinition(appData.modules);
        }

        // A stored snapshot's queries come with its definition; the version's own may differ.
        const queryData =
          isPublicAccess || (mode !== 'edit' && appData.is_public) || (mode !== 'edit' && queryParams.snapshot)
            ? appData
            : await reads.queries(appData.editing_version?.id || appData.current_version_id, mode);

        const dataQueries = (queryData.data_queries || []).map((query) => normalizeQueryTransformationOptions(query));
        setQueries(dataQueries, moduleId);

        if (dataQueries?.length > 0) {
          !moduleMode && setSelectedQuery(dataQueries[0]?.id);
          initialiseResolvedQuery(
            dataQueries.map((query) => query.id),
            moduleId
          );
        }

        const ownsEditableCanvas = !moduleMode || moduleId === 'canvas';

        if (mode === 'edit' && ownsEditableCanvas && setFolders) {
          const versionId = appData.editing_version?.id || appData.current_version_id;
          dataQueryFolderService
            .getAll(versionId)
            .then((folderData) => {
              setFolders(folderData.folders ?? []);
              setFolderMappings(folderData.folderMappings ?? []);
            })
            .catch(() => {});
        } else if (moduleMode && moduleId === 'canvas' && setFolders) {
          // View/preview mode inside the module editor: no folder tree needed, just signal
          // foldersReady so the EE QueryFolderTree renders the flat query list instead of
          // returning null while it waits.
          setFolders([]);
          setFolderMappings([]);
        }

        const constants = constantsResp?.constants;

        if (constants) {
          const orgConstants = {};
          const orgSecrets = {};
          constants.map((constant) => {
            if (constant.type !== 'Secret') {
              orgConstants[constant.name] = constant.value;
            } else {
              orgSecrets[constant.name] = constant.value;
            }
          });
          setResolvedConstants(orgConstants, moduleId);
          setSecrets(orgSecrets, moduleId);
        }
        setQueryMapping(moduleId);

        // On a fresh canvas mount, ignore the `selectedEnvironment` closure above — it's whatever
        // app/module was open earlier in the same SPA session, not this one (it gets reassigned
        // once init() resolves further down, but setResolvedGlobals below runs before that).
        const currentSelectedEnvironment = isFreshCanvasMount ? null : selectedEnvironment;
        setResolvedGlobals(
          'environment',
          currentSelectedEnvironment
            ? {
                id: currentSelectedEnvironment.id,
                name: currentSelectedEnvironment.name,
              }
            : editorEnvironment,
          moduleId
        );
        setResolvedGlobals(
          'appVersion',
          {
            name: editingVersion?.display_name || editingVersion?.displayName || editingVersion?.name,
          },
          moduleId
        );
        setResolvedGlobals('mode', { value: mode }, moduleId);
        setResolvedGlobals(
          'currentUser',
          simulatedCurrentUser(
            {
              ...user,
              groups: currentSession?.groups,
              role: currentSession?.role?.name,
              ssoUserInfo: currentSession?.ssoUserInfo,
              ...(currentSession?.currentUser?.metadata && !isEmpty(currentSession?.currentUser?.metadata)
                ? { metadata: currentSession?.currentUser?.metadata }
                : {}),
            },
            viewAsIdentity
          ),
          moduleId
        );
        setResolvedGlobals('urlparams', JSON.parse(JSON.stringify(queryString.parse(location?.search))), moduleId);

        // Use versionId from URL if available (preview mode), otherwise use editing version
        const versionIdToInit = versionId || appData.editing_version?.id || appData.current_version_id;
        // Released-app link only: preview/edit loads have no appDataRevision, so they never cache.
        const isCacheableView =
          mode !== 'edit' && appData.editing_version?.status === 'PUBLISHED' && !!versionIdToInit && !!appDataRevision;
        if (isCacheableView && !appDefinitionCacheHit) {
          // Fire-and-forget — persisting the raw response must not delay render. Cached under the
          // authoritative post-fetch versionId, not the pre-fetch currentVersionId prop (same value
          // for this flow, but this is the one actually confirmed PUBLISHED).
          setCachedAppDefinition(appId, versionIdToInit, appDataRevision, result);
        }
        // Never cache the resolved graph: {{}} values depend on the current visitor, URL and time.
        initDependencyGraph(moduleId);
        setCurrentMode(mode, moduleId); // TODO: set mode based on the slug/appDef

        // fetchDataSources(appData.editing_version.id, editorEnvironment.id);
        if (!isPublicAccess && !moduleMode) {
          const envFromQueryParams = mode === 'view' && new URLSearchParams(location?.search)?.get('env');
          useStore.getState().init(versionIdToInit, envFromQueryParams);
          // Only the editor Query Manager/DataSourcePicker consume globalDataSources — no viewer path reads it.
          mode === 'edit' && fetchGlobalDataSources(appData.organization_id, versionIdToInit, editorEnvironment.id);
        } else if (!isPublicAccess && moduleMode && moduleId === 'canvas') {
          // Standalone module editor: load static data sources (RunJS, RestAPI, RunPy) the same
          // way a regular app editor does. Embedded modules skip this — they inherit the parent's.
          const versionIdToInit = appData.editing_version?.id || appData.current_version_id;
          // init() populates selectedVersion and selectedEnvironment, which useAppPreviewLink
          // needs to build the preview URL with correct ?version=...&env=... params.
          useStore.getState().init(versionIdToInit);
          mode === 'edit' && fetchGlobalDataSources(appData.organization_id, versionIdToInit, editorEnvironment.id);
        }
        if (!moduleMode || moduleId === 'canvas') {
          useStore.getState().updateEditingVersion(appData.editing_version?.id || appData.current_version_id); //check if this is needed
          // On workspace feature branches, set releasedVersionId to null so that
          // selectedVersionId === releasedVersionId doesn't falsely trigger freeze
          updateReleasedVersionId(appData.current_version_id);
        }

        // This instance was torn down (e.g. its Module got unmounted by a rapid page
        // switch) before its own load finished — skip opening a batch nobody will flush.
        if (cancelled) return;

        startExposedValueBatch();
        setEditorLoading(false, moduleId);
        initialLoadRef.current = false;
      })
      .catch((_error) => {
        if (cancelled) return;
        // A stale "View as" choice (the user left the workspace, lost access, or the licence
        // changed) makes the server reject the preview. Turn it off and load as yourself. The choice
        // belongs to the canvas app, so an embedded module's failure is reported like any other.
        if (viewAsTarget && !moduleMode) {
          clearViewAs(
            appId,
            `View as was turned off: ${_error?.error || _error?.message || 'it is no longer available'}`
          );
          window.location.reload();
          return;
        }
        // Surface load failures — this catch otherwise swallows the error and silently blanks the
        // editor, which makes load-path regressions (e.g. a throw during dependency resolution)
        // invisible in the console.
        // eslint-disable-next-line no-console
        console.error('Error loading app data', _error);
        setEditorLoading(false, moduleId);
        if (moduleMode) {
          const versionLabel = versionId || 'unpinned';
          const widgetName = componentName ?? moduleId;
          useStore.getState().debugger.log({
            logLevel: 'error',
            type: 'module',
            kind: 'module',
            key: widgetName,
            message: 'Module version not found, re-select the version to load it',
            errorTarget: 'Modules',
            error: {
              description: _error?.data?.message || 'Module version not found',
              module: appName || moduleAppNameFromList || widgetName,
              version: versionLabel,
            },
            timestamp: new Date().toISOString(),
          });
          toast.error('Error fetching module data');
          return;
        }
        if (isPublicAccess && _error?.data?.statusCode === 501) {
          redirectToErrorPage(ERROR_TYPES.URL_UNAVAILABLE, {});
        }
      });

    return () => {
      cancelled = true;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [setApp, setEditorLoading, currentSession, mode, versionId, cachedModuleDefinitionForApp]);

  useEffect(() => {
    if (isComponentLayoutReady && isLicenseFetched) {
      setSuppressQueryRerun(moduleId, true);

      // The flush runs the initial-settle dependency cascade synchronously.
      // Suppress dependency-triggered query re-runs for THIS module during that window,
      // so queries don't run on load when components publish their initial exposed values.
      // Only Genuine post-load changes cascade outside this window and rerun as expected.
      try {
        flushExposedValueBatch();
      } finally {
        setSuppressQueryRerun(moduleId, false);
      }

      mode === 'edit' && initSuggestions(moduleId);

      const loadLibrariesAndRun = async () => {
        // Load JS libraries and preloaded JS from globalSettings before running queries.
        // The BE strips libraries from globalSettings when the org is not licensed, so
        // no feature-access check is needed here.
        const globalSettings = useStore.getState().globalSettings;
        const jsLibraries = globalSettings?.libraries?.javascript || [];
        const preloadedJS = globalSettings?.preloadedScript?.javascript || '';

        if ((jsLibraries.length > 0 || preloadedJS) && !strictMode.isStrict?.()) {
          setJsLibraryLoading(true);
          try {
            const registry = jsLibraries.length > 0 ? await initializeLibraries(jsLibraries) : {};

            // Execute preloaded JS — its returned exports merge into the registry
            const preloadedExports = await executePreloadedJS(preloadedJS, registry);
            const fullRegistry = { ...registry, ...preloadedExports };

            setJsLibraryRegistry(fullRegistry);
          } catch (error) {
            toast.error(`Failed to load JS libraries: ${error?.message ?? String(error)}`);
          } finally {
            setJsLibraryLoading(false);
          }
        }

        const currentPageEvents = events.filter((event) => event.target === 'page' && event.sourceId === currentPageId);
        if (isPageSwitchRef.current) {
          // Page switch: skip runOnLoadQueries and only fire onPageLoad.
          // Running runOnLoadQueries here would create an infinite loop if any
          // runOnPageLoad query has a success/failure event that navigates to another
          // page — each navigation would re-trigger queries which re-trigger navigation.
          // Apps that need data refresh on navigation should trigger queries from the
          // onPageLoad event instead of relying on runOnPageLoad.
          isPageSwitchRef.current = false;
          handleEvent('onPageLoad', currentPageEvents, {}, moduleId);
        } else {
          runOnLoadQueries(moduleId).then(() => {
            handleEvent('onPageLoad', currentPageEvents, {}, moduleId);
          });
        }
      };

      loadLibrariesAndRun();
    }
  }, [isComponentLayoutReady, isLicenseFetched, moduleId, mode]);

  useEffect(() => {
    if (moduleId !== 'canvas') return;
    fetchAndSetWindowTitle({
      page: mode === 'edit' ? pageTitles.EDITOR : pageTitles.VIEWER,
      appName: appName,
      mode: mode,
      isReleased: isReleasedVersionId,
      licenseStatus: licenseStatus,
    });
  }, [appName, isReleasedVersionId, licenseStatus, mode, moduleId]);

  useEffect(() => {
    const root = document.documentElement;
    const mode = appMode && appMode !== 'auto' ? appMode : darkMode ? 'dark' : 'light';
    const themeObj = appliedThemeDefinition(selectedTheme, themeAccess);
    Object.keys(themeObj).forEach((category) => {
      const categoryObj = themeObj[category];
      Object.keys(categoryObj).forEach((property) => {
        const propertyObj = categoryObj[property];
        Object.keys(propertyObj).forEach((type) => {
          const color = propertyObj[type][mode];
          root.style.setProperty(`--cc-${camelCase(type)}-${camelCase(category)}`, `${color}`);
          if (type === 'placeholder' && category === 'text') {
            root.style.setProperty(`--cc-default-icon`, `${color}`);
          }
          if (category === 'text' && type === 'placeholder') {
            root.style.setProperty(`--cc-default-icon-light`, `${propertyObj[type]['light']}`);
            root.style.setProperty(`--cc-default-icon-dark`, `${propertyObj[type]['dark']}`);
            root.style.setProperty(`--cc-placeholder-text-light`, `${propertyObj[type]['light']}`);
            root.style.setProperty(`--cc-placeholder-text-dark`, `${propertyObj[type]['dark']}`);
          }
        });
      });
    });
    // Values the loop above does not set as variables: the radius scale (numbers, not light/dark pairs), a text colour
    // readable on the brand colour and the brand fill that colour reads on at 4.5:1 (component packs draw primary
    // buttons and chips with them).
    const radius = themeObj?.border?.radius;
    ['default', 'small', 'large'].forEach((size) => {
      const value = Number(radius?.[size]);
      if (Number.isFinite(value)) root.style.setProperty(`--cc-radius-${size}`, `${value}px`);
      else root.style.removeProperty(`--cc-radius-${size}`);
    });
    setOnBrandColors(root, themeObj?.brand?.colors?.primary?.[mode]);
    // The theme's font, for component packs (their shadow roots read --cc-font-family, else the page font).
    const font = typeof themeObj?.text?.font === 'string' ? themeObj.text.font.trim() : '';
    if (font)
      root.style.setProperty('--cc-font-family', `'${font.replace(/'/g, '')}', ui-sans-serif, system-ui, sans-serif`);
    else root.style.removeProperty('--cc-font-family');
    detectThemeChange();
  }, [darkMode, appMode, selectedTheme, !!themeAccess]);

  useEffect(() => {
    // A hot reload runs this same pipeline but swaps only the canvas, so the editor chrome
    // (and the AI chat mid-conversation) stays mounted and we stay on the current page.
    const isHotReload = hotReloadTimestamp != previousHotReloadTimestamp;
    // View as is only offered for the canvas app, so the moduleMode return below never skips it.
    const isViewAsChange = viewAsReloadTimestamp != previousViewAsReloadTimestamp;
    // Both swap only the canvas: the header and preview bar stay up, so nothing blinks.
    const isCanvasOnlyReload = isHotReload || isViewAsChange;
    // The standalone module editor ('canvas') hot-reloads too; embedded module instances never do.
    if (moduleMode && !(isHotReload && moduleId === 'canvas')) return;
    const exposedTheme =
      appMode && appMode !== 'auto' ? appMode : localStorage.getItem('darkMode') === 'true' ? 'dark' : 'light';
    const isEnvChanged =
      selectedEnvironment?.id && previousEnvironmentId && previousEnvironmentId != selectedEnvironment?.id;
    const isVersionChanged = currentVersionId && previousVersion && currentVersionId != previousVersion;
    const isForceRefreshTriggered = restoreTimestamp != previousRestoreTimestamp;

    // currentVersionId (set by fetchApp -> setApp) and selectedVersion (set by the
    // env-dropdown init) are written by two independent async flows. On clone -> editor
    // open, currentVersionId flips to the new app's version before selectedVersion does,
    // so firing here would call getAppVersionData(newAppId, previousAppVersionId) -> 404.
    // Genuine version switches always move both together, so requiring agreement skips
    // only the stale cross-app window.
    const isVersionConsistent = selectedVersion?.id && selectedVersion.id === currentVersionId;

    if (isEnvChanged || (isVersionChanged && isVersionConsistent) || isForceRefreshTriggered || isCanvasOnlyReload) {
      if (isCanvasOnlyReload) {
        setCanvasReloading(true, moduleId);
        // The canvas subtree unmounts while reloading (AppCanvas), but AppCanvas itself stays
        // mounted, so its unmount cleanup won't clear this. Clear it here so it can flip back to
        // true once the rebuilt canvas settles — that transition is what re-runs the on-load
        // queries, onPageLoad events and JS libraries.
        setIsComponentLayoutReady(false, moduleId);
      } else {
        setEditorLoading(true, moduleId);
      }
      clearSelectedComponents();
      if (isEnvChanged) {
        setEnvironmentLoadingState('loading');
      }
      // The picker saves a new View as choice to sessionStorage before asking for this reload. Any
      // other refresh keeps the active one across version and environment switches in preview.
      const viewAsTarget = isViewAsChange
        ? mode === 'view' && !moduleMode
          ? readViewAs(appId)
          : null
        : useStore.getState().viewAs.target;
      if (isViewAsChange) {
        // A query still running for the previous identity must not land its result in the new one.
        queryAbortControllers.forEach((controller) => controller.abort());
        queryAbortControllers.clear();
      }
      // Only a rejected load is caught here: an error while applying the response stays loud.
      const appDataRequest = appVersionService
        .getAppVersionData(appId, selectedVersion?.id, mode, viewAsTarget)
        .catch((error) => {
          if (!viewAsTarget) throw error;
          // A stale "View as" choice (the user left the workspace, lost access, or the licence
          // changed) makes the server reject the load. Turn it off and load again as yourself.
          clearViewAs(appId);
          toast.error(`View as was turned off: ${error?.error || error?.message || 'it is no longer available'}`);
          useStore.getState().reloadViewAs();
          return null;
        });
      appDataRequest.then(async (appData) => {
        if (!appData) return;
        cleanUpStore();
        // The server confirms a simulation by describing who it simulated; without that it didn't apply.
        const viewAsIdentity = viewAsTarget ? (appData.view_as ?? null) : null;
        if (viewAsTarget && !viewAsIdentity) clearViewAs(appId);
        if (!moduleMode) setViewAs(viewAsIdentity ? viewAsTarget : null, viewAsIdentity);
        const { should_freeze_editor } = appData;
        setIsEditorFreezed(should_freeze_editor);

        resetExposedValues(moduleId, { resetConstants: isEnvChanged });
        resetUndoRedoStack();
        const pages = appData.pages.map((page) => page);
        setSelectedQuery(null);
        setPreviewData(null);
        // See comment at first effectiveAppId usage above
        const effectiveAppId = appId || appData?.id || appData?.appId || appData?.app_id;
        const isReleasedApp = effectiveAppId && appSlug && !environmentId && !versionId ? true : false; //Condition based on response from validate-private-app-access and validate-released-app-access apis
        setApp({
          appName: appData.branch_app_name || appData.name,
          appId: appData.id,
          slug: appData.slug,
          creationMode: appData.creationMode,
          isMaintenanceOn:
            'is_maintenance_on' in appData
              ? appData.is_maintenance_on
              : 'isMaintenanceOn' in appData
                ? appData.isMaintenanceOn
                : false,
          organizationId: appData.organizationId || appData.organization_id,
          homePageId: appData.editing_version.homePageId,
          isPublic: appData.isPublic,
          isReleasedApp: isReleasedApp,
          appType: appData.type,
          appGeneratedFromPrompt: appData.appGeneratedFromPrompt,
          aiGenerationMetadata: appData.ai_generation_metadata || {},
          appBuilderMode: appData.appBuilderMode || 'visual',
          buildMode: appData.build_mode ?? appData.buildMode ?? 'visual',
          co_relation_id: appData.co_relation_id,
        });

        setGlobalSettings(
          mapKeys(appData.editing_version?.globalSettings || appData.globalSettings, (value, key) => camelCase(key))
        );

        setPages(pages, moduleId);
        setPageSettings(
          computePageSettings(deepCamelCase(appData?.editing_version?.pageSettings ?? appData?.pageSettings))
        );
        const homePageId = appData.editing_version.homePageId || appData.editing_version.home_page_id;
        // In view mode a page the viewer can't open is skipped, the same as on first load.
        const canOpen = (page) =>
          !!page && !page.isPageGroup && !(mode === 'view' && (page.restricted || page.disabled));
        let startingPage = appData.pages.find((page) => page.id === homePageId) || appData.pages[0];
        if (mode === 'view' && startingPage?.restricted) {
          startingPage = appData.pages.find(canOpen) || startingPage;
        }
        // A hot reload keeps the user where they are; so does View as, while the new identity can
        // open that page. Everything else lands on the home page.
        const currentPage = isCanvasOnlyReload && appData.pages.find((page) => page.id === currentPageId);
        const pageToLoad = (isHotReload ? currentPage : canOpen(currentPage) && currentPage) || startingPage;
        setCurrentPageId(pageToLoad.id, moduleId);
        if (isViewAsChange && pageToLoad.id !== currentPageId) {
          movePreviewToPage(appData.pages, pageToLoad);
          if (currentPage)
            toast.error(
              `${viewAsTarget?.label ?? 'They'} can't open this page, so the preview moved to ${pageToLoad.name}.`
            );
        }
        if (isCanvasOnlyReload) {
          // We're staying on the same page, and the refresh may have renamed it — so refresh the
          // handle and the {{page.*}} constants, which this effect otherwise never sets. Scoped to
          // hot reload to leave the version/env/history flows behaving exactly as before.
          setCurrentPageHandle(pageToLoad?.handle, moduleId);
          setResolvedPageConstants(
            {
              id: pageToLoad?.id,
              handle: pageToLoad?.handle,
              name: pageToLoad?.name,
            },
            moduleId
          );
        }
        setComponentNameIdMapping(moduleId);
        updateEventsField('events', appData.events, moduleId);
        setLinkedApps(appData.linkedApps ?? {}, moduleId);

        // Refresh the module-definition cache so unpinned ModuleViewers pick up
        // post-pull / post-version-switch content without a full page refresh.
        // Mirrors the initial-load population at the !moduleMode branch above.
        if (!moduleMode && appData.modules) {
          setModuleDefinition(appData.modules);
        }
        // const queryData = await dataqueryService.getAll(currentVersionId);

        if (isEnvChanged) {
          setEnvironmentLoadingState('completed');

          const envConstResp = await orgEnvironmentConstantService.getConstantsFromEnvironment(selectedEnvironment.id);
          const { constants } = envConstResp;
          const orgConstants = {};
          const orgSecrets = {};
          constants.map((constant) => {
            if (constant.type !== 'Secret') {
              orgConstants[constant.name] = constant.value;
            } else {
              orgSecrets[constant.name] = constant.value;
            }
          });
          // fetchDataSources(currentVersionId, selectedEnvironment.id);
          fetchGlobalDataSources(organizationId, currentVersionId, selectedEnvironment.id);
          setResolvedConstants(orgConstants);
          setSecrets(orgSecrets);
        } else if (isVersionChanged) {
          // Re-fetch datasources on version/branch switch (branch may have different active datasources)
          fetchGlobalDataSources(organizationId, currentVersionId, selectedEnvironment.id);
        } else if (isForceRefreshTriggered) {
          // Re-fetch datasources after app-editor git pull (dummy → real DS swap, or freshly
          // pulled DSes). Without this, queries point to new DS ids but the cached dataSources
          // slice still has stale rows, so the query setup panel shows an empty Source.
          fetchGlobalDataSources(organizationId, currentVersionId, selectedEnvironment.id);
        }

        const queryData = await dataqueryService.getAll(currentVersionId, mode, viewAsTarget);
        const dataQueries = (queryData.data_queries || []).map((query) => normalizeQueryTransformationOptions(query));
        setQueries(dataQueries, moduleId);

        if (dataQueries?.length > 0) {
          setSelectedQuery(dataQueries[0]?.id);
          initialiseResolvedQuery(dataQueries.map((query) => query.id));
        }

        if (setFolders) {
          setFolders([]);
          setFolderMappings([]);
          if (mode === 'edit') {
            dataQueryFolderService
              .getAll(currentVersionId)
              .then((folderData) => {
                setFolders(folderData.folders ?? []);
                setFolderMappings(folderData.folderMappings ?? []);
              })
              .catch(() => {});
          }
        }

        try {
          const exposedTheme =
            appMode && appMode !== 'auto' ? appMode : localStorage.getItem('darkMode') === 'true' ? 'dark' : 'light';
          setResolvedGlobals('theme', { name: exposedTheme });
        } catch (error) {
          console.log('error', error);
        }

        setResolvedGlobals('urlparams', JSON.parse(JSON.stringify(queryString.parse(location?.search))));

        setResolvedGlobals('environment', {
          id: selectedEnvironment?.id,
          name: selectedEnvironment?.name,
        });
        setResolvedGlobals(
          'appVersion',
          {
            name: selectedVersion?.display_name || selectedVersion?.displayName || selectedVersion?.name,
          },
          moduleId
        );
        setResolvedGlobals('mode', { value: mode });
        setResolvedGlobals(
          'currentUser',
          simulatedCurrentUser(
            {
              ...user,
              groups: currentSession?.groups,
              role: currentSession?.role?.name,
              ssoUserInfo: currentSession?.ssoUserInfo,
              ...(currentSession?.currentUser?.metadata && !isEmpty(currentSession?.currentUser?.metadata)
                ? { metadata: currentSession?.currentUser?.metadata }
                : {}),
            },
            viewAsIdentity
          )
        );

        setQueryMapping(moduleId);
        initDependencyGraph(moduleId);
        if (isCanvasOnlyReload) {
          // The canvas stayed mounted, so pair the batch the same way initial load does: open it
          // before the rebuilt canvas settles and let the layout-ready effect flush it.
          startExposedValueBatch();
        }
        if (isHotReload) {
          // Datasources/modules may be new in this definition (the env branch above only covers
          // datasources, and only when the environment changed).
          getAllGlobalDataSourceList(appData.organizationId || appData.organization_id);
          if (appData.modules) setModuleDefinition(appData.modules);
        }
        setCanvasReloading(false, moduleId);
        setEditorLoading(false, moduleId);
      });
    }
  }, [
    selectedEnvironment?.id,
    currentVersionId,
    moduleMode,
    moduleId,
    restoreTimestamp,
    hotReloadTimestamp,
    viewAsReloadTimestamp,
  ]);

  useEffect(() => {
    if (moduleMode) return;
    if (mode === 'edit') {
      requestIdleCallback(
        () => {
          fetchAllModules()
            .then((modules) => {
              setModulesList(modules);
            })
            .catch((error) => {
              console.error('Failed to preload modules', error);
            })
            .finally(() => {
              setModulesIsLoading(false);
            });
        },
        { timeout: 2000 }
      ); // Adding a timeout of 2 seconds as fallback
    }
  }, [fetchAllModules, setModulesIsLoading, setModulesList, mode, moduleMode, restoreTimestamp]);

  return appTypeRef.current;
};

export default useAppData;

export function isEmbeddedModuleInstance(mode, moduleMode) {
  // As of now this would be True only when Viewer is mounted by ModuleViewer for an embedded module (module
  // preview uses the same Viewer path but with moduleMode false, so it's unaffected).
  return mode === 'view' && moduleMode;
}
