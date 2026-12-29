# ToolJet Frontend — Agent Context

React + Webpack. Edition composition (webpack aliases, registries, `fetchEdition()`) is covered in the root `AGENTS.md` — this file covers conventions and App Builder architecture.

## Testing

> Tests are written first. A spec that still passes against broken production code certifies nothing.

**Full reference: `src/test/README.md`** (all frontend code). Review rules: `.github/instructions/frontend-tests.instructions.md`.

- **Stack:** Jest + Testing Library + MSW.
- **Layout:**
  - specs are `*.spec.*` in a colocated `__tests__/`; `*.test.*` files never run;
  - specs that import the real store go in `__tests__/integration/`;
  - `npm run test:layout` enforces this.
- **Workflow:**
  - **Red first.** A bug fix starts with a failing reproduction, using `test.failing` until the fix lands.
  - **Break to prove.** Break the code once to confirm each test fails.
- **Jest vs Cypress:** full route flows belong in Cypress (`cypress-tests/`), not Jest.
- **Run** (from `frontend/`):
  - `npx jest <path>`, or `npm test` for the full suite;
  - `npx jest --changedSince=origin/<base>` to run what a branch touched. `test:unit:changed` (`--onlyChanged`) only sees uncommitted files.
- **CI** runs `test:layout`, then the full `test:ci`, on any frontend change. There is no frontend coverage gate.

### App Builder (`src/AppBuilder/**`)

- Dependencies root lists show entities with relationships; an explicit entity selection must retain its detail even without relationships, with an empty state and a return-to-all action. Resolve isolated selections from the full entity data, not the filtered root lists. Declared-variable expressions contribute Uses and reverse Read by relationships; keep app/page scope and module identity when resolving and navigating those variables.

On top of the above:
- Read `src/test/app-builder/README.md` for the test seams and the no-mock rule.
- Run `npm run test:app-builder`, plus `:contracts` and `:parity -- --edition ce|ee` when a widget changes.
- **Registered widgets** are listed in `widget-testing-manifest.json` with their status and contract path. Each has an EE `TESTING.md` contract that goes through `ee/.agents/skills/app-builder-widget-tdd/SKILL.md` (research, human approvals, execution).
  - A widget whose contract isn't `approved` needs a human before its tests can change.
  - Widget-specific facts stay in that widget's contract. Transfer sibling findings only when the public behavior, runtime, or infrastructure applies.
- **Browser-level widget scenarios** are QA-owned Cypress specs (`cypress-tests/cypress/support/componentAutomation/README.md`).

## Component patterns

- Check `frontend/src/_ui/` (55+ components) before creating a new UI component
- Functional components with hooks only — no class components
- File structure: `ComponentName/index.js` + optional `ComponentName.jsx` + `style.scss`
- Compose with Radix UI primitives for accessible interactive elements
- New widgets MUST be lazy-loaded
- `useBatchedUpdateEffectArray` for batched state updates
- Widget components must be registered in `AppBuilder/WidgetManager/componentTypes.js`
- Editor panel chrome (left panel, right panel) comes from `AppBuilder/Shared/Panel`: `PanelHeader` (48px pinned title row), `PanelIconButton` (a tooltipped icon-only button: its required `label` is both the `aria-label` and the `ToolTip`), `PanelCloseButton` (the named X, one line over it), `PanelEmptyState` / `NoMatchesEmptyState`, `PanelSectionHeader` (collapsible section: 12/500 title, muted count, trailing caret). Do not hand-roll a panel header, close button, section header or no-match state. Every icon-only button needs an `aria-label` (`panelSourceAudit` `[UB-04]`) — the numbers live in `Shared/Panel/panel.scss`
  - Panel names come from one registry in `AppBuilder/panelLayout.js`: `SIDEBAR_ITEMS` (rail item, panel title, close label), `RIGHT_PANEL_ITEMS` (right panel close labels), `RUNTIME_PANEL_ITEMS` (drawer tabs). Use `getPanelCloseLabel` / `getRuntimeToggleLabel`, never a literal
  - Shared control specs are SCSS mixins in `Shared/Panel/_mixins.scss` (`focus-ring`, `panel-search-input`, `panel-control`, `panel-row`, `panel-switch`, `panel-overlay-surface`); they emit nothing until an editor selector includes them. Bootstrap controls are sized under the `.tj-panel` class on the three panel roots (left panel, right panel, bottom drawer); editor overlays take the surface under `body.app-builder-chrome`
  - Page row menus keep their action targets separate from the page being edited. `pageMenuSlice` owns the dialog targets. `AppBuilder` hosts the page delete and permission dialogs and the query delete and permission dialogs, so the right panel's header menus work with the Pages or Queries panel closed. Never mount these dialogs inside a panel. The Runtime Drawer uses the measured Code panel edge when Code is docked, including any space already reserved for the right sidebar.
  - Guards: `src/AppBuilder/__tests__/panelSourceAudit.spec.js` (source rules) and the panels Cypress harness (`cypress-tests/cypress/e2e/happyPath/appbuilder/panels/*`, run with `cypress-panels.config.js`), which measures every panel in both themes at 1440x960 and 683x600

## Conventions

### Styling

- Tailwind classes MUST carry the `tw-` prefix (`tw-flex`, `tw-text-default`). Unprefixed Tailwind is a bug
- Never hardcode hex/rgb colors — use CSS variable tokens via Tailwind (`tw-text-default`, `tw-bg-page-default`) or `var(--text-default)`. This includes default values
- Prefer Tailwind over Bootstrap for new code; do not extend legacy `react-bootstrap` usage
- Use typography utilities (`tw-font-title-default`, `tw-font-body-default`) instead of ad-hoc font-size/weight
- Design tokens: `frontend/src/_styles/designtheme.scss` + `frontend/tailwind.config.js`
- **Editor chrome never styles a customer's app.** The canvas (and the overlays and modals its widgets open) must render exactly as in the Viewer.
  - Chrome type and colour variables (`--app-builder-*`, `--editor-text-*`) live on `<body>` only while editing, via `useAppBuilderChrome`. Writing to `<body>` is the exception to "no direct DOM manipulation", because chrome portals render there.
  - Chrome text that needs AA on dark panels reads `var(--editor-text-accent|danger|success, <shared token>)` or `tw-text-editor-text-danger|success`, never the shared token alone.
  - Widgets reset those variables (`theme.scss`). An overlay a widget renders (react-bootstrap `Tooltip`/`Popover`, `react-tooltip`) must carry `tj-widget-overlay`.
  - The guard is `cypress/e2e/happyPath/appbuilder/panels/canvasParity.cy.js` (editor vs Viewer).

### Imports

- Use the `@/` alias (maps to `frontend/src/`): `import Button from '@/_ui/Button'`
- Deep relative paths (`../../..`) are a smell

### State management

- Zustand with Immer middleware only. No Redux/MobX/Recoil
- Use `shallow` comparison in `useStore` when selecting objects or arrays

### Icons and assets

- Tabler Icons (`@tabler/icons-react`) or Lucide React (`lucide-react`) only — do not add new icon packages
- Static assets live in `frontend/assets/images/`

## App Builder architecture

### Backward compatibility (CRITICAL)

No change may break existing saved applications. Always ask: would an app saved before this PR still load and behave correctly after it?

- All Apps navigation excludes the current app by ID and canonical slug. Anonymous public viewers may have a slug without an app ID; keep self-exclusion working for that payload shape.

### Resolution system (`{{}}`)

- Flow: unresolved value → `extractAndReplaceReferencesFromString` → `resolveDynamicValues` → `resolveCode` (via `new Function()`) → resolved value stored in `resolvedSlice`
- `{{...}}` references MUST be registered in the dependency graph via `addToDependencyGraph`. Missing this causes stale renders
- After `setExposedValue`, call `updateDependencyValues` to propagate changes
- Inside ListView/Kanban, `customResolvables` provide row-scoped context (`listItem` / `cardData`)

### Rendering pipeline

`AppCanvas → Container → WidgetWrapper → RenderWidget → Widget`

- Widgets receive resolved props from `RenderWidget`; they must NOT read store state directly
- `setExposedVariable` and `fireEvent` are passed as callbacks — widgets use these to communicate outward

### Subcontainers

- `SubcontainerContext` carries a `contextPath` array: `[{ containerId, index }, ...]`
- Row-scoped resolution uses prototype overlay (`prepareRowScope` / `updateRowScope`)
- Child-to-parent: `setExposedValuesPerRow` → `_deriveListviewChain`, not callback chains
- ListView nesting is limited to **2 levels**. Only row 0 is editable; the rest are read-only mirrors
- `findNearestSubcontainerAncestor` is load-bearing for dependency resolution — verify it is used when walking the component tree
- `listItem` is ListView, `cardData` is Kanban. Don't mix them up

### Events and queries

- Events: `fireEvent → handleEvent → executeActionsForEventId → executeAction`. Events support `runOnlyIf` and `debounce`
- Queries: `runQuery` → resolve options → API call → update `exposedValues.queries[name]` → trigger dependency updates
- Query run start (`queries.<name>`, every query kind, editor and viewer) only sets `isLoading: true`. It doesn't clear `data`, `rawData`, `request`, `response`, `responseHeaders`, `metadata` or `error` first, so bound components keep the previous result until the run settles. `isLoading` is the loading signal; an empty `data` is never one. Once settled, the query holds exactly what it did when the start blanked it: success replaces every result field, failure and abort first write the blank result (`clearedQueryResult`, so the previous `data` doesn't survive a failed run), and reset (`resetQuery`) clears it. Specs: `_stores/__tests__/integration/queryRunPreservesResult.spec.js`
- "Run this query periodically" timers live outside the store (`componentsSlice.js`, keyed per module instance and query). A change of environment, version, or restored history stops all of them (`useStopPeriodicRunsOnContextChange`), in the app editor and in the standalone module editor alike, so no tick runs against the new context unasked; only a fresh run (Run, an event, or a run-on-page-load query) starts polling again. A hot reload keeps polling. A placed module instance doesn't act on these changes itself: the app holding it stops every timer, its own included, and it clears only its own timers on unmount. Specs: `_hooks/__tests__/integration/useStopPeriodicRunsOnContextChange.spec.js`, `_stores/__tests__/integration/queryPeriodicRun.spec.js`
- Event definitions live in `eventsSlice`, not in component definitions
- **Refresh Query Cache** in the event action list is an editor alias for `run-query` with `refreshCache: true`. Preserve this saved contract so parameters, references, and existing events use the normal Run Query path. Selecting another action removes the refresh flag. `executeAction` maps the alias id back through `normalizeEventAction`, because events built outside the Event Manager (Table button labels) can carry `refresh-query-cache` itself.
- Refresh exists only where it can work: `canRefreshQueryCache` (`_utils/queryResponseCache.js`) needs the
  `queryResponseCache` license and the query's `responseCache.enabled`. Otherwise `queries.<name>.refresh()` and its hint
  are absent, the Event Manager hides Refresh Query Cache and shows saved refresh events as Run query, and `runQuery`
  sends no `cacheControl`, so the query behaves exactly as without the response cache. The refresh() hint follows
  changes in the same session: `updateDataQuery` and `updateFeatureAccess` run a full `rebuildQueryHints` (no
  `queryId`, since the result-shape shortcut can't see eligibility) when eligibility flips. Spec:
  `_stores/__tests__/queryCacheRefreshHints.spec.js`
- A query with request confirmation keeps its run options in the `queryConfirmationList` entry, and Yes
  (`onQueryConfirmOrCancel`) resumes `runQuery` with them, so a refresh stays a refresh. A run queued without options
  resumes as an ordinary run (the trailing callback and run-options arguments are `undefined`); Cancel sends no query
  request. Specs: `_stores/__tests__/queryConfirmationRefresh.spec.js`,
  `Popups/__tests__/integration/QueryConfirmPopup.compare.spec.jsx`

- Query result Preview displays `metadata.cache` from the corresponding completed run only when the selected query
  explicitly enables response caching. Disabling caching hides prior feedback immediately. Every new preview result clears
  the previous cache status unless its own metadata is supplied; loading hides the old status. Status reports saved/not
  saved without inferring a refusal reason. Synchronous workflow previews use the workflow result metadata.

### Debugger log sources

- A Debugger log names where it came from in `log.source` (`_stores/utils/logSource.ts`): a component and its field (`['properties', 'text']`), a query with an optional field and 1-based line (`code`, `transformation`), or an event handler and its owner. Sources hold ids, never names, so a rename doesn't break the link. A new `debugger.log` call that has a place should pass one.
- The Debugger's link opens that place through `navigateToLog`, which builds the same match Code Search opens (`navigateToResult`): page switch, modal/tab reveal, Inspector or query tab, then the field's editor selects the field or line. The link is hidden once its target is deleted. Logs without a source fall back to their `componentId` or query name. Specs: `QueryPanel/RuntimeDebugger/__tests__/integration/logSource.spec.js`, `navigateToLog.spec.ts`
- A Code mode app's errors name a place in its files: `{ kind: 'code', path, line, column }` (`codeSource`). CE can't open the Code panel, so Code mode registers an opener with `registerCodeOpener` while its editor is open; with none registered the link is hidden. The place comes from the bundle's source map (EE `CodePanel/build/bundleMaps.ts`): the map of a build the page made, the map a browser build uploaded beside it on the preview track (`index.js.map`, fetched by the editor only, never frozen into a saved version), else the map a CLI dev build carries at its end. The frame rewrites import specifiers before running a bundle, so it reports positions back in the bundle as built (`importEdits`), which matters on a minified one-line bundle.
- What app code writes with `console` (log, info, debug, warn, error) is a Debugger entry in the editor only, labelled "Console log", at the call's place; the browser console still prints every call. RunJS and JavaScript transformations get their own `console` (`consoleFor` in `queryPanelSlice`, `_stores/utils/queryConsole.ts`; at most `MAX_CONSOLE_LOGS` entries per run). A Code mode frame wraps its window's console (EE `frameRuntime/consoleReport.ts`), sends only calls with the app's bundle on the stack, at most `MAX_LOGS_PER_SECOND`, and the page reads them as untrusted (`logFrameConsole`). A frame's errors and crashes are Debugger entries in the editor only, too; a released app keeps none. Values are cut to plain data by `_stores/utils/consoleValues.ts`, which has no imports because the frame runtime bundles it on its own. Specs: `_stores/__tests__/integration/runJsConsole.spec.js`, EE `frameRuntime/__tests__/consoleReport.spec.js`, `isolation/__tests__/frameErrorLog.spec.js`
- The bottom-panel Debugger (`QueryPanel/RuntimeDebugger`) shows repeats of the same entry as one row with a count (`groupLogs`): same level, kind, title, message, source and page, at the place of the latest. The store keeps the newest `MAX_LOGS` (500) entries and drops older ones; grouping is only in the view, and the level counts still count entries. A trace is never grouped: its row is keyed by its `traceId` (`groupKeyOf`), so it keeps its place while its summary changes. Rows show the clock time in the browser's timezone (`formatLogTime`); the details give the full date, time and timezone (`formatLogDateTime`). Specs: `RuntimeDebugger/__tests__/runtimeDebuggerUtils.spec.js`, `integration/runtimeDebugger.spec.jsx`
- A trace is one Debugger entry (`type: 'trace'`, info level, its own "Traces" filter) for what one trigger did, in the editor only: an event that has handlers (a click, a value change, a query's On success/On failure), a page load, a query run or previewed from the query panel, or an interaction in a Code mode app. It lists steps with a status and reason (ran, skipped by "Run only if" or a turned-off action, failed, waiting for confirmation, delayed by debounce, cancelled) and, on a step that ran, the "Run only if" that let it (`condition`), nested under their parent step, and the values that changed while it ran ("Values changed while it ran": components, variables, page variables, and the states of the queries it ran; a diff of `exposedValues` by reference, so a component or variable that something else changed meanwhile is listed too). The store actions live on `debugger` (`_stores/utils/traceActions.ts`); what can't live in the store (open-step count, the snapshot it is compared with) is in a capped map in `_stores/utils/trace.ts`. The snapshot is held only while the trace runs: at its end the changes are worked out and the snapshot is let go, so a finished trace keeps no old query results in memory. A trace that runs again (a confirmed query, a late call) takes a new snapshot, and its changes are merged with the earlier ones (`mergeTraceChanges`).
  - The trace travels as plain data, never through the store: `onEvent(…, { trace })` → `executeActionsForEventId` → `executeAction` (a `TraceStepContext`) → `runQuery(…, runOptions.trace)` → the query's event handlers with `{ trace: { traceId, parentStepId, via } }`, and RunJS `actions.*` and `console` through `executeMultilineJS`'s `trace`. A synchronous call with no trace parameter (`logError`, a component event fired by an action) finds its step through `withActiveStep`/`currentActiveStep`. Every trace call no-ops without a trace or without `debugger` in the store, so untraced paths and partial test stores behave as before. Outside the editor (`debugger.tracesOn`) an event makes no trace and names none. Clearing the Debugger forgets traces still running (`resetTraceRuntimes`).
  - Run and Preview on the query panel (and their shortcuts) start their own trace, "<query> · Run" / "· Preview" (`beginQueryPanelStep` in `queryPanelSlice`), so a RunJS query's nested runs show under it. `runQuery` knows Run by `shouldSetPreviewData` and keeps the step in its run options; `previewQuery` takes the parent's trace as its last argument and must settle its step on every way out. The library editor has no Debugger, so it makes none. A step still running, and the trace, show how long they have run (`Elapsed` in `TraceDetail`). The trace's row names what is running ("running getStock"; `runningNow` in `trace.ts`), leaving out a RunJS query that only waits for a query under it.
  - What is still to run is listed as "not started" from the saved handlers (`_stores/utils/tracePlan.ts`): the rest of a handler list, the page's on-load queries, and each query's On success chain (a chain that comes back to a query stops there; at most `MAX_PLANNED_STEPS`). `debugger.planTraceSteps` keeps it as `planned` on the trace or on the step it comes under. Planned steps aren't steps: they don't count, don't hold the trace open and don't write its entry. `traceRows` lists those no step has begun for, and works out "not started" or "didn't run" from the step above and whether the trace still runs. On failure actions, and what a RunJS query's code runs, are listed only once they begin.
  - A trace is logged at its first step (one with no steps leaves no entry, unless `showEmpty`), and it ends when no step is running or delayed; a step waiting for confirmation doesn't keep it open. Debounced actions trace through `debounce`'s `onDelay`/`onDrop`/`around` hooks (`_stores/utils.js`).
  - A Debugger entry a step made (a query's result or error, `console` output, an action's error, a Code mode frame's console call or error) names it as `log.traceStep` (`stepRef`). The trace shows its steps as a timeline, each step with a "Log" button for that entry beside buttons for its places (action, query, file:line), and the entry's details link back as "Trace: <title> · step N" (`findStepLog`, `findTraceLog`); opening either clears a level filter, search or page scope that hides it. Tag at the place that logs, never by matching text or time afterwards.
  - Code mode can only see what the app asked ToolJet to do. The frame tags each call with the latest interaction when it comes within `WINDOW_MS` of it, its previous call or a query result (EE `frameRuntime/traceReport.ts`), with the bundle frames that made it; the page reads tags as untrusted and starts at most `MAX_TRACES_PER_SECOND` traces (EE `isolation/frameTrace.ts`). A query step names its query, so the query's new result counts as the interaction's; a value the app sets is applied while its trace is held (`tracer.hold`), so a trace that had ended still sees the change. A same-origin (non-isolated) frame isn't traced. Specs: `_stores/__tests__/integration/eventTrace.spec.js`, `RuntimeDebugger/__tests__/integration/traceDetail.spec.jsx`, EE `frameRuntime/__tests__/traceReport.spec.js`, `isolation/__tests__/frameTrace.spec.js`

### Performance recordings

- Both surfaces use `PerformanceResults`. Keep the metrics above the Timeline and Suggestions tabs. Each recording opens on Timeline at the first activity. Inspect and linked metrics reveal the matching Timeline selection. Switching tabs preserves expanded rows and the pane split.
- Performance is the third tab in the editor’s bottom drawer, after Inspector and Debugger. The editor keeps its size in memory separately from the saved Debugger and Inspector size. Capture the pointer on the resize handle so a drag can end over the Preview iframe. Keep the iframe and drawer edges together during the drag and commit the canvas reserve only on release or cancellation.
- In `PerformanceResults`, the Timeline divider changes the width of Activity details. Start from the visible split because a narrow panel can cap the saved width. Update the grid while dragging and save the width to session storage when the drag ends.
- Keep capture in the Preview document (`AppBuilder/QueryPanel/Performance/recorder.js`). Hooks on shared runtime paths must stay inert outside an active recording. Never put query inputs, responses, typed text or event payloads in the recording.
- `QueryPanel` and standalone `Viewer/PreviewProfiler` each hold their latest result in memory. The editor clears it on app, version, environment or page changes. Standalone Preview clears it on app, version, environment or branch changes, and keeps it across page switches because an interaction can include Switch page. Keep the recorder independent of React state to avoid triggering renders during capture.
- Keep profiler instrumentation out of `RenderWidget`. Page load settles after first display, with no pending activity and 1.2 seconds of quiet. Component renders alone do not extend this window.
- Keep tracing and profiling independent. The editor opens a separate Preview iframe for a recording. Link to the current query or event definition using `navigateToLog` and stable IDs. A Preview run has no matching editor trace.
- One execution of `executeActionsForEventId` is a dispatch. Carry its recording metadata via internal arguments and `runOptions.profile`, alongside `runOptions.trace`. Keep expression variables and network parameters free of both. Query callbacks and RunJS propagate recording-scoped parent references. Drop links from earlier recordings while preserving the trigger label after confirmation.
- Record one row per executed query, including refresh aliases. Start after the disabled and confirmation checks. The query completion path owns the outcome, including failures that resolve. Order Timeline by start time and then capture ID. Show each query, RunJS invocation and browser task separately. Group only consecutive actions from one dispatch in Timeline, keep whole dispatches for findings, and detect setters by action ID in `analysis.js`. Keep thresholds and recording-based findings there.
- Suggestions cover repeated and long-running queries, failed and pending queries, and sequential variable setters. Show the longest freeze in the summary and individual browser tasks in Timeline. Only after a Visual Builder recording, use the Dependencies selectors in `usageFindings.js` to suggest potentially unused definitions. Keep this page-scoped and never treat an unobserved invocation as proof of non-use.
- Query timing keeps numbers only: client elapsed, measured request, `metadata.queryRunTimeMs` (server connector run, nested in the request) and transformation. Never store the metadata object, and never derive network or database time by subtraction.
- Both entry points warn before startup actions run again. In the editor, the empty Performance panel shows the warning beside its one-click Record page load button. The title bar still asks for confirmation for both recording modes. `PerformancePanel` and `PerformanceResults` load lazily.
- In standalone Preview, offer Profiler only to authenticated editors of that app on a versioned preview. Keep it mounted through loading and device switches, outside the settings popover. Mark its controls with `data-preview-control` so clicks and key presses in the profiler never start an interaction. Only the short-lived page-load request crosses a reload.
- Page-load timestamps remain relative to navigation. Only count freezes from tasks that start at or after the Preview recorder connects, excluding the task that mounted it.
- First display estimates a paint opportunity after root canvas layout. Data may still be loading. Overlapping browser long tasks alone cannot identify the cause of a delay.

### Grouped error notifications

- App editor and ViewerApp (private, public, published and embedded) enable grouping in
  `_ui/Toast`. Text errors use a fixed-width collapsed card whose height fits the current message with a persistent Latest error title. Multiple visible errors at the same position show the latest message and count; replacement arrivals replay the entry animation only when another notification was above the error.
- Editor and viewer groups use View all: a scrollable list inside the latest toast.
  Older messages are absorbed into it; expansion alone retains the original expiry deadline.
  New errors at the same position appear first without remounting or replaying entry animation.
  The expiry is the later of the current deadline and the incoming error deadline, preserving hover pauses. Other notification types never extend the error toast.
  Outside the panel, each toast keeps its original lifetime and close action.
- A single text error hides the count and View all but retains the title and content-sized height.
  Interactive/custom-component/function-rendered messages and other toast types retain the original renderer. No extra debugger logs are created. Dashboard notifications
  do not enable grouping.

### Bundles and performance

- Viewer (`/applications/*`) and editor are separate lazy bundles via `RootRouter.jsx`. Never import editor-only code into viewer paths
- Avoid `JSON.parse(JSON.stringify(...))` and `_.cloneDeep` in render or hot paths — use Immer
- Watch for O(N) loops inside already-O(N) resolution paths (eager resolution for ListView children)
- Inline pack components mount only after code and CSS are ready. Keep mount-batching effects aligned with both signals so delayed or failed stylesheets do not leave initial SDK writes unbatched.

### Dependency patches

`moment` is pinned to an exact version and patched to keep its 2.30.1 results, because user apps call it from `{{ }}` and RunJS. The bundler and Jest configs apply `frontend/patches/` through `scripts/apply-patches.js`. Read `frontend/patches/README.md` before you bump `moment`; a bump without it fails the build.

### Git Sync default branch restrictions

In a branching-enabled Git Sync workspace, the configured default branch disables App Builder AI chat and Code mode editing tools. Reuse `useIsAiBlockedOnDefaultBranch` (and its callback getter) so custom default branch names and workspace branch changes follow the same policy. The AI sidebar icon is disabled and an open chat closes; Show code, inspector selection, and their keyboard shortcuts are unavailable. Clear open code/inspector state when entering the default branch. Feature branches and workspaces without this restriction retain their existing behavior.

### App Builder store

- Embedded module instances retain their own global settings under `appStore.modules[moduleId].globalSettings`; use `getGlobalSettings(moduleId)` / `setGlobalSettings(settings, moduleId)` for declared app variables. The canvas keeps its existing root settings and owns the parent's theme. Module loads must capture their declarations without falling back to the parent's names; resolved values and dependency graphs remain instance-scoped.

- Modules support declared app variables only. Hide the entire Scope field in module variable create/details forms, always create them in app scope, and reject page-scoped declaration saves in the store.

- Declared variables are identified by scope + name within their module (and page, for page variables): saved maps are `{ [name]: { value, fxActive } }` with no definition id, and a declaration is just an initial value for the same runtime variable `setVariable` writes. Read and write maps only through `_utils/variableDefinitions.js` (`readVariableDefinitionMap`, `definitionsOf`, `variableKey`) and the `variablesSlice` actions; all of create, edit, rename, delete, undo and redo go through `applyVariableDefinitionChange` with an explicit `{ versionId, moduleId, scope, pageId }` context; a change, late save or undo step for a version that is no longer open is refused, never applied to the open one. Saves for one context go one at a time and send the map as it is when the request goes out, so an older map never lands after a newer one. A save belongs to the version open when it was queued; if another version is open by the time it would be sent, it is dropped with an error, never sent to that version. A failed save returns the names it touched to the map the server last accepted, and only while it is still unsaved (no later successful save carried it), still in the store (no newer edit, rename, delete or same-name variable replaced it), and, for a rename, while the old name is still free; this bookkeeping is transient, never saved. Development maps saved under ids are read by name; duplicate names are logged to the Debugger, not dropped silently.

- Variables mutations use the canonical `getShouldFreeze()` lock in both controls and store actions. App and page persistence must return a failure result when HTTP saving fails: do not show success, navigate to a created/renamed variable, or record an undo command for a rejected save. Restore the previous local definition without overwriting a newer edit. Keep the shared `savePageChanges` swallowing contract separate from Variables persistence.

- The Variables panel's basic CodeHinter uses `onInputChange` to keep the initial-value draft current for previews, fx toggles and saving. The basic editor's `onChange` runs on blur; do not save the same variable through both callbacks, which duplicates saves and undo entries. Blank initial input deliberately means an empty string; preserve explicit `0`, `false`, `null` and expressions through the variable-definition parser.

- AppBuilder store: `AppBuilder/_stores/store.js` (30+ slices), all namespaced by `moduleId` (default `'canvas'`)
- Global stores (`appDataStore`, `currentStateStore`, `dataQueriesStore`, `resolverStore`) should not be used from AppBuilder code unless truly unavoidable — prefer the AppBuilder store

### Released-app cache

- The released-app link reuses the app definition saved in IndexedDB (`_helpers/appDefinitionCache.ts`) while its key matches the `appDataRevision` the server returns. The browser never judges freshness itself; what refreshes it is server-side (the Released-app viewer cache section of `server/src/modules/apps/AGENTS.md`). Logout wipes it via `clearAllViewerCaches()`.

## Widget config

### Single source of truth

Widget configs live in the shared `packages/widget-definitions` package (`src/widgets/`), imported as `@tooljet/widget-definitions` by both the frontend (`AppBuilder/WidgetManager/configs/widgetConfig.js`) and the server (`server/src/modules/apps/services/widget-config/index.js`). Edit a config once there; there is no second copy to keep in sync.

### Key changes require migrations

Moving, renaming, or removing a config key (e.g. moving `loadingState` from `styles` to `properties`) breaks existing apps, and the previous release must keep rendering them after an upgrade. In one PR: every reader switches to the new place, the move goes in `MOVED_COMPONENT_KEYS` (`packages/widget-definitions`, so the App Builder drops the old place on load and a missed reader fails at once), a data migration in `server/migrations/data/` copies the key and keeps both places in sync, a cleanup migration in `server/migrations/cleanup/` removes the old key one upgrade later, and the import path converts old exports. Recipe and templates: `server/docs/APP_DEFINITION_MIGRATIONS.md`.

## Glossary

### Universal props (`universalProps`)

Schema fields merged into **every** widget by `combineProperties()` (both defined in `packages/widget-definitions/src/utils.js`; applied in `AppBuilder/WidgetManager/componentTypes.js` and the server's `widget-config/index.js`). Revamped components (`NEW_REVAMPED_COMPONENTS`) get `universalProps`; the rest get `legacyUniversalProps`. Sub-buckets: `general` (properties — e.g. `tooltip`), `generalStyles` (styles — e.g. `boxShadow`). Adding a field here applies it to all widgets at once, with no per-widget edits.

### CSS class (widget-level)

A user-authored className (or space-separated classNames) applied to a single widget instance's root DOM node, so custom CSS at workspace or app level can target it. Distinct from **Custom CSS** — the CSS *text* itself, which exists at app/workspace scope via `customStylesService` → the `workspace-custom-css` `<style>` tag.

## Security

- No API keys or secrets in client-side code
- `resolveCode` uses `new Function()` — be careful with what reaches evaluated expressions

## Module context files

Feature-specific invariants live in the closest `AGENTS.md`; read it before editing that subtree. Enterprise modules may carry their guide inside the `frontend/ee` submodule.

- Data sources page, per-Environment configuration form, and Environment switching: `src/modules/dataSources/AGENTS.md`
- Workflow dashboard, editor, stores, schedules, webhooks, inputs, approvals, and executions: `ee/modules/Workflows/AGENTS.md`
- Workflow graph and node authoring: `ee/modules/Workflows/pages/WorkflowEditorPage/components/FlowBuilder/AGENTS.md`

Update the closest guide in the same PR when a feature gains a new invariant, compatibility rule, state owner, or cross-layer coupling.

## Review gotchas

- Hardcoded colors (hex/rgb/hsl in JSX or SCSS)
- Missing `tw-` prefix on Tailwind classes
- New `react-bootstrap` imports
- Class components
- `console.log` or debug leftovers
- Unused imports
- Missing `key` props in `.map()`
- Text inputs whose `value` can be `undefined` (use `?? ''`): React then stops controlling the input and keeps the old text
- Missing `shallow` in `useStore` selectors
- Direct DOM manipulation (canvas drop calculations and `useAppBuilderChrome`'s `<body>` scope excepted)
- A widget overlay (tooltip, popover) without `tj-widget-overlay`, or chrome reading `--text-accent/-danger/-success` without the `--editor-text-*` wrapper

## Decisions log

Widget-level CSS class (shipped 2026-06):

- Added **globally** via `universalProps`, not per-widget
- Lives in the **Styles** tab under an **Advanced** accordion, not Properties
- Applied to the inner `canvas-component _tooljet-{name}` node in `RenderWidget.jsx`, not the outer `WidgetWrapper` — avoids fighting the layout engine
- Field type `code` (supports `{{}}` bindings); single space-separated string, multiple classes allowed
- CSS authoring reuses existing app/workspace custom CSS (`customStylesService`); this feature ships only the class hook
- Applies in both editor canvas and viewer/public app
- Added to `universalProps.styles` (not `generalStyles`) in **both** `componentTypes.js` and `server/.../widget-config/index.js`. No DB migration — `lodash.merge` injects the default at load
  - Why `styles`: `generalStyles` ignores the `accordian` key and only renders for non-revamped widgets. `styles` rides `RenderStyleOptions`, which groups by `accordian`, so `accordian: 'Advanced'` yields an Advanced accordion on all revamped widgets with no registration
- Schema key `cssClass`, label "CSS class", accordion "Advanced" (pinned last). Sanitize = trim + collapse whitespace, no blocklist
- Legacy non-revamped widgets (~24, mostly deprecated V1 duplicates) render the field as a top-level control rather than grouped — accepted, no wiring on the sunsetting path
- v1 is static + `{{}}`-bound class only; imperative runtime control (CSA `setCustomClass`) deferred to v2
- Gated behind the `customStyling` license flag (same flag as app/workspace Custom CSS, which it depends on), read via `useStore((s) => s.license.featureAccess?.customStyling)`. Two gates: the Inspector hides the control, and `RenderWidget.jsx` skips appending the class. **The saved value is never erased** — re-enabling the license restores the classes, no migration or cleanup

## Shared version lifecycle

Modules is the lifecycle reference. `Header/VersionManager/VersionLifecycleContext` supplies normalized `DRAFT`/`PUBLISHED` rows, selected version/environment, Released pointer, capabilities, notices and async actions. `useAppVersionLifecycle` preserves app/module permissions and Git behavior; `QueryLibrary/useLibraryVersionLifecycle` adapts workspace query APIs and disables Git. Adapters do not render dialogs or invent app identities.

Query Library uses the same version picker and Save/Create draft/Edit details/Promote/Release/dependency dialogs as Modules. Multiple named drafts are independent and editable only in Development. Saving freezes content and metadata while preserving the draft UUID; saved metadata is never editable. Names use the existing shared form validation (required, at most 25 characters), descriptions at most 500 characters. Explicit IDs determine draft/saved status; labels never do. Dismissing the dependency warning preserves the current selection.

Browser verification: `cypress-tests/cypress/e2e/happyPath/platform/eeTestcases/queryLibrary/versionLifecycle.cy.js`; shared renderer regressions: `VersionManager/__tests__/integration/lifecycleParity.spec.jsx` and `moduleLifecycle.spec.jsx`. Consumer credentials/authorization remain unchanged; Query Library has no Git integration.

Until library queries sync through git, `QueryLibrary/LibraryGitSyncWarning` warns in workspaces with GitSync on: above the Query Library page grid (`useWorkspaceBranchesStore.isGitSyncConfigured`, loaded by `Layout`) and in the data source picker once Query library is chosen (the App Builder store's `isGitSyncConfigured`). It blocks nothing. Remove the component and both call sites when library GitSync ships.

Query Library consumer creation keeps query/snapshot selection local in the existing Library editor until Create query sends both UUIDs. Draft autosave overlays cover only unsent, in-flight or failed revisions; successful revisions yield to fresh server data. Session exit clears retry/display state but retains transport tails by workspace/query/draft until settled, so a new session cannot overtake old writes. Creating a draft selects its UUID together with the configured Development environment only while the request still owns selection.

- Library promotion follows the selected saved UUID into its returned environment atomically. Delayed promotion must not steal a different query, session, version or environment selection.
- A consumer (an app query or workflow node of kind `library`) draws the icon of the kind it runs, `options.libraryKind` via `libraryIconSource` (`_utils/libraryQuery.js`), and `QueryLibraryBadge` after its name. The Library mark is only for the Query library source in pickers and filters.

Workflows are Query Library consumers too. The workflow editor's "Add new node" list stages a Query library pick in `FlowBuilder/BlockOptions` (the same Library editor plus Cancel/Create node), and `addNewNode` takes the picked options as `initialOptions`, so the node is created already pinned. The Library editor rendered with `queryName === 'workflowNode'` hides RunJS versions and drafts, and queries with nothing else. On save, a Query Library node's `inputs` are replaced, not deep-merged (`workflowQuerySlice.updateQueryWithAPI`). The node menu's "Add to query library" reuses `AddToLibraryModal` with an `onAdd` prop (no component names to map) and `workflowQuerySlice.addQueryToLibrary`. Query library is left out of the agent tool list, and `canBeAgentTool` refuses a drag onto an agent's tool handle. The node config's Source dropdown shows Query library only on a node that already is one.

## Query Library license and edition composition

Public QueryLibrary entry components are edition-selected facades, and the public state slice keeps an inert shape for ordinary panels. EE supplies editor components, lifecycle adapter, feature state, browser execution and draft transport through existing module/slice registries. Pure input, snapshot-selection and environment helpers remain shared. Cloud selects the EE implementation.

Discovery and local execution require explicit server-computed queryLibraryEnabled === true; absence/loading/failure denies access. Routes register by edition, then the selected page loads the workspace license before any management request. Workspace access loads clear prior flags and ignore late responses from a different workspace/request. Released/public consumers request access for the consumer app workspace. Runtime uses selected nested queryPanel/dataQuery actions, preserving autosave queues, cancellation and session checks. The app builder's `dataQuerySlice` is untouched by the library: in EE, `queryLibraryDataQuerySlice` wraps its actions (wired in `_stores/store.js`) and runs the library versions only in the library editor; everywhere else the app's own actions run.

The Query Library page has no app builder shell, so it mounts the app builder's query surfaces itself: `QueryDataPane surface="left" hideTitle` (no `onClose`, so no close button; no "Queries" title row, so Add sits icon-only in the search row, and `Layout hideHeader` drops the dashboard header: the list column's own `PanelHeader` carries the back arrow and the "Query library" title, level with the editor and Used by headers, so each name appears once; the dashboard's `OrganizationList` workspace switcher sits at the foot of that column and keeps the path, so a switch opens the other workspace's Query library), then `QueryManager surface="right"` inside the `right-sidebar-query-configuration` wrapper (the right-surface styles and the preview's sizing key off that class), then the "Used by" rail. It also calls `useQueryAutosave` and wraps the editor in `QueryKeyHooks`, which the app builder gets from its runtime panel and right sidebar, and hosts its own `QueryDeleteConfirmation` (the app builder hosts that dialog everywhere else); in library mode the dialog's dependents line says the server refuses in-use deletes, because the canvas can't see library consumers. Like the app builder, it calls `useAppBuilderChrome` (while the editor shows) and puts `tj-panel` on its three column roots, so the shared panel control specs and the editor overlay styles apply; leaving the page removes the chrome from `<body>`. Restyle the shared surfaces in `_styles/queryManager.scss`; `query-library.scss` only holds the page grid and the rail.

- Variables use a searchable left resource list (`VariablesPanel`) and an independent contextual right editor (`VariableConfigurationPanel`). Open it through `openVariablePanel`; create/rename completions must use `showSavedVariablePanel` so late responses cannot reopen a closed panel or replace another selection. Close page/create contexts on page changes and all contexts on version/module changes. Keep navigation and copy actions usable when the version is frozen; only mutation controls are locked. React builder (Code mode) apps have no Variables rail item or panel: their state lives in React, not in `{{ }}` bindings or RunJS.

- Dependency-viewer initial-value relationships use `entityUsage/variableDefinitionRefs.ts` and the runtime AST parser with module-local component/query mappings. Include query/component sources in a variable's Uses and the scoped variable in the source's Used by, even before the query runs. Static text without expression braces must not create either link. Share the parsed definitions across section selectors rather than reparsing them per entity.
