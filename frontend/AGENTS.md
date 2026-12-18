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

### Component menus

`Shared/ComponentMenu/ComponentMenu.jsx` is the action body shared by the component configuration ellipsis and editor canvas context menu. Targets capture `{ componentId, moduleId, pageId, versionId }`; validate them at action time with `isComponentMenuTargetValid`. Selection alone must never retarget an open menu. `componentMenuSlice` coordinates the active menu owner, explicit Properties tab requests, and the component permission dialog target. `ComponentPermissionDialog` is mounted once in `AppBuilder`, so closing a menu or the right panel does not unmount the dialog or change its subject.

Open properties opens the right configuration panel on Properties, including when Styles was active for that same component. Open inspector opens runtime state in the bottom drawer. View dependencies uses `setEntityToViewDependencies` and retains empty entity detail. The Inspector ellipsis omits Open properties (`showProperties={false}`) and Rename; the canvas menu retains Open properties. Rename remains available through the Inspector name input. Read-only versions retain these navigation actions; Duplicate, permission changes and Delete remain disabled in the menu when frozen. The menu dispatch wrapper only validates its captured target and closes the menu; action-level editability checks live in `copyComponents`, the permission target/dialog actions, and `deleteComponents` at confirmation. Delete uses explicit component IDs with the existing blocker-aware confirmation; Duplicate passes explicit `componentIds` to `copyComponents` to avoid browser text selection or an unrelated canvas selection, and invokes paste immediately rather than scheduling an action against a later page.

After a successful duplicate (menu or keyboard), `copyPasteWidgetsUtils.pasteComponents` selects all newly copied roots across parents through `setSelectedComponents` (excluding copied descendants, including tab/section descendants), then reveals the first one using `getComponentIdToAutoScroll` and a render-frame scroll. Container descendants are copied but not separately selected. Duplicate captures selection, page and version at dispatch, before keyboard debounce. A queued duplicate is canceled if its page/version changes before execution; a late save cannot replace a selection changed during debounce or saving. A successful save in the original context can still announce success without changing that newer selection. The scheduled scroll must not override a newer selection. The global `findHighestLevelofSelection` helper still owns the existing placement/grouping policy; duplication selection does not change its semantics. Ordinary copy/paste retains its existing behavior. Paste persistence treats the shared save helper's `null` result as failure: keep unsaved local components, but do not broadcast creation, select/reveal duplicates, show clone/paste success, or convert a cut clipboard to copy. Clone success is announced only after a successful save in the original page/version. The shared `saveComponentChanges` failure contract remains unchanged for other consumers.

`useComponentContextMenu` is editor-only. Right-click and Shift+F10 / the context-menu key target the nearest eligible component, select it without opening the right panel, and leave normal text/code editing context menus intact. Preview/Viewer, blank canvas, and non-editable repeated rows retain their existing behavior. `ComponentMenuOverlay` shares one Radix lifecycle and `ComponentMenu` action body. The canvas uses Rocket content; the Inspector uses Radix content with the existing Bootstrap popover shell so Rocket surface and shadow utilities do not override it. Radix owns portal positioning, collision handling and keyboard navigation; the adapter preserves editor theme, focus, scroll/resize dismissal and canvas shortcut isolation. The Inspector entry alone uses `.inspector-component-options` with the historical `.popover` shell, list row density, 170px minimum, slate/base surface tokens and weak icon tone; canvas keeps Rocket styling. Disabled rows dim the whole item including Delete/icons, retain a not-allowed pointer cursor, and reference visible read-only/license explanations; unlicensed permission also carries an upgrade crown. Radix owns initial focus: pointer-open does not force focus onto the first item. Rocket menu items accept an optional decorative `icon` node, supplied by visual builder actions. Outside click, Escape, scrolling, resize, stale context, or another menu owner dismisses it. Escape that dismisses a menu leaves the selection and Properties alone: in a browser the menu unmounts before the keydown bubbles to the canvas hotkeys, so `HotkeyProvider` skips a `defaultPrevented` Escape (Radix prevents it on dismiss) rather than relying on the popover still being in the DOM. jsdom dispatch runs no microtasks between listeners, so Jest can't reproduce the unmount; test it at the hotkey boundary. The Inspector overlay carries a dedicated `data-inspector-popover` selection guard independent of appearance classes. Blank-canvas dismissal waits through mouseup so a held click dismisses the popup without clearing selection or Properties. Opening and closing menus must not add history or execute component events. Keep canvas overlays separate from customer widget styling.

Component targeting is shared through `AppCanvas/componentTargeting.js`: Selecto click selection, Moveable group clicks and context menus resolve the existing `.moveable-box` marker. Keep native-input exclusions and mirrored-row protection in the context-menu adapter; do not change drag/area-selection policy to open a menu. When Moveable's multi-selection area covers a component, context-menu hit testing uses only the first underlying canvas surface from `elementsFromPoint`. It targets the component under the pointer, never bulk actions, and never tunnels through native inputs or mirrored rows. Blank canvas keeps the native menu. No extra context-menu eligibility attribute is needed on WidgetWrapper.

Menu eligibility retains the Inspector's protected module-root restriction through `_helpers/isModuleContainer.js`, shared with the existing module keyboard restrictions. `ModuleContainer` remains selectable but has no component menu, including through the selected-component keyboard fallback. Menu keyboard events stop at the shared menu body while it owns focus, so document-level canvas movement, deletion and Undo/Redo shortcuts resume only after focus leaves the menu.
