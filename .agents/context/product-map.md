# ToolJet public product map

## Scope and evidence

This map describes the product represented by the public ToolJet repository, with emphasis on Community Edition (CE) code under `frontend/src/`, `server/src/`, and `plugins/`. Private edition implementations under the `frontend/ee` and `server/ee` submodules were not inspected. A capability appearing in the public interface does not by itself establish CE availability; edition- or license-dependent behavior is called out explicitly.

Primary evidence: `README.md`, `UBIQUITOUS_LANGUAGE.md`, root and nested `AGENTS.md` files, and the referenced implementation paths.

## Product purpose

ToolJet is a low-code platform for building and deploying internal applications. Builders assemble pages from components, connect them to data sources through queries, add events and actions, and release applications for end users. The repository also provides a built-in database, workspace/user administration, connector plugins, deployment assets, and an automation/workflow framework (`README.md`; `frontend/src/AppBuilder/`; `server/src/modules/app/module.ts::AppModule.register`).

## Users and roles

| User | Product responsibility | Evidence |
|---|---|---|
| Super Admin | Operates an instance and its workspaces and settings. | `UBIQUITOUS_LANGUAGE.md`; `server/src/modules/instance-settings/` |
| Admin | Manages one workspace, its users, settings, and resources. | `UBIQUITOUS_LANGUAGE.md`; `server/src/modules/organizations/`; `server/src/modules/organization-users/` |
| Builder | Creates apps, components, data sources, and queries, subject to permissions. | `UBIQUITOUS_LANGUAGE.md`; `frontend/src/AppBuilder/`; `server/src/modules/group-permissions/` |
| End User | Views and interacts with released apps to which they have access. | `UBIQUITOUS_LANGUAGE.md`; `frontend/src/ViewerApp.jsx::ViewerApp` |
| Application/API client | Opens a public or embedded app, or invokes an authorized outward-facing endpoint. | `server/src/modules/apps/controller.ts::AppsController`; `server/src/modules/external-apis/` |

## Product model

```mermaid
graph TD
  I[Instance] --> W[Workspace]
  W --> U[Users and groups]
  W --> A[Apps]
  W --> DS[Data sources]
  W --> DB[ToolJet Database]
  W --> C[Constants and secrets]
  A --> V[Versions]
  V --> P[Pages]
  P --> CP[Components and layouts]
  V --> Q[Queries]
  CP --> EH[Events and actions]
  Q --> DS
  A --> R[Released app]
```

`Organization` and `organizationId` in code mean Workspace in the product vocabulary (`UBIQUITOUS_LANGUAGE.md`).

## Core capabilities

| Capability | What users can do | Implementation evidence |
|---|---|---|
| Visual app building | Create multi-page apps, arrange components, configure properties/styles, bind dynamic values, and connect events to actions. | `frontend/src/AppBuilder/AppCanvas/`; `frontend/src/AppBuilder/WidgetManager/`; `server/src/modules/apps/services/{page,component,event}.service.ts` |
| Components and runtime state | Use built-in UI components whose values can reference queries, components, globals, variables, constants, and secrets through `{{ }}` expressions. | `frontend/src/AppBuilder/_stores/`; `frontend/AGENTS.md` resolution pipeline; `server/src/modules/apps/services/widget-config/` |
| Data sources and queries | Configure workspace- or app-level connectors, create parameterized queries, preview/run them, and bind results into apps. | `plugins/packages/`; `server/src/modules/data-sources/`; `server/src/modules/data-queries/`; `frontend/src/AppBuilder/QueryManager/` |
| Query libraries | Write a query once (SQL/REST/ToolJet DB/RunJS) with inputs in workspace-owned `library_queries` and `library_query_folders`, without a backing app or app version, in the workspace's Query Library and use it from any app, module or workflow as a Library Query pinned by an explicit UUID to a named draft or immutable saved version (saving preserves that UUID; later independent drafts never change the pin). The app/module Library card collects the query and snapshot selection before Create query persists a consumer; Cancel leaves no query. In a workflow, Query library is a node in "Add new node": pick the query and version, then Create node; its inputs bind to workflow values and it runs on the server, transformation included (workflow sandbox limits). RunJS Library Queries (and RunJS versions) are hidden in workflows and refused if one runs; Library Queries can't be agent tools yet. Each query can have multiple independent named drafts in `library_query_drafts`: edit in Development, Save version (freezes content, name and description; starts in Development), Promote through environments (multi-environment licence), Release (one Released version per query; with the licence only from production). Releasing an app requires every direct pin to be that query's Released version, and promoting an app, module or workflow is blocked until each pinned version has reached the target environment; draft pins block both. Library queries cannot call other library queries. At run time the run's environment credentials are used (the environment selected in the editor for builders, the app's for end users). An app may reference a library query its workspace lacks (imported or pulled from git without it, or deleted): it keeps loading and editing, running that query says to pick one from the library, and release/promote are blocked; "Used by" list (apps, modules and workflows) and in-use deletion guards. Saved metadata is immutable; the sole live snapshot and Released snapshot cannot be deleted. Promoted saved versions stay visible and selectable in every reached environment tab (Production versions appear in all three); drafts remain Development-only, and selecting an earlier tab runs the same UUID with that environment. Query Library uses the same version picker, Save/Create draft/Edit details/Promote/Release and dependency dialogs as Modules through resource adapters; it has no Git integration. **Add to query library** (⋯ menu of an app query or a workflow node; not module queries): moves a working query into the library as `v1` (in Development, not Released) in one step, turning app references (`components`, `queries`, `variables`) into Inputs the app fills with the original expression; the app query becomes a Library Query with the same name and behavior; RunJS that reads app state is blocked. Authenticated workspace members except end users may use the library (browse, create, edit, delete), Add to query library and import library queries; module permissions do not apply (finer permissions are pending a product decision); promote/release need no app lifecycle grants. Pinning a library query in an app (setting or changing the reference) needs permission to use its data source; running a pinned query needs none, like any app query. Editor test runs use workspace APP environment permissions and authorized source usability; draft run overrides only preview, with no save. The dashboard tab and HTTP routes are EE/Cloud only. | `server/src/modules/data-queries/library/` (incl. `add-to-library.util.ts`); `server/src/modules/data-queries/controller.ts`; `server/src/modules/query-library/lifecycle.service.ts`; `server/src/modules/apps/util.service.ts::checkLibraryQueriesReleasedInApp`/`checkLibraryQueriesPromotableToEnvironment`; `frontend/src/AppBuilder/QueryManager/Components/DataSourcePicker.jsx`; `frontend/src/AppBuilder/QueryManager/QueryEditors/Library.jsx`; `frontend/src/AppBuilder/_utils/libraryQuery.js`; `server/ee/workflows/services/workflow-executions.service.ts::executeLibraryQuery`; `frontend/ee/modules/Workflows/pages/WorkflowEditorPage/components/FlowBuilder/BlockOptions/index.jsx` |
| Built-in database | Create and alter tables, manage columns/foreign keys, upload CSV data, query and mutate rows, and join tables. | `server/src/modules/tooljet-db/controller.ts::TooljetDbController`; `frontend/src/TooljetDatabase/` |
| App lifecycle | Create versions, edit in an environment, release a selected version, roll back by releasing an earlier version, and import/export app definitions. | `server/src/modules/versions/`; `server/src/modules/apps/service.ts::release`; `server/src/modules/apps/services/app-import-export.service.ts` |
| Sharing and consumption | Access released apps by slug, make an app public, embed it, or require authenticated app access. | `frontend/src/ViewerApp.jsx`; `server/src/modules/apps/controller.ts::{validateReleasedAppAccess,appFromSlug}` |
| Workspace administration | Authenticate users, switch workspace, manage membership, roles/groups, folders, constants, environments, and settings. | `server/src/modules/auth/`; `server/src/modules/session/`; `server/src/modules/group-permissions/`; `frontend/src/modules/WorkspaceSettings/` |
| Usage analytics (EE/Cloud) | Workspace admins see active users, retention, lifecycle groups and active apps for the workspace, and per released app: active users, trend, retention, reach, last opened and who opened it. | `server/src/modules/app-usage-analytics/` (CE contract, EE in `server/ee/app-usage-analytics/`); `frontend/ee/modules/UsageAnalytics/` |
| Instance upgrades | Operators upgrade with `MIGRATION_MODE=async` so apps keep reading during data migrations; users see a banner and saves get a retry error while writes pause; super admins follow each step on the Migrations page and can set end-user banner text. Rules: `server/docs/MIGRATION_FLOW.md`. | `server/src/modules/app/middlewares/migration-gate.middleware.ts`; `server/src/modules/app/migration-runs/`; `frontend/src/_components/MigrationBanner/`; `frontend/src/MigrationsPage/` |
| Extensibility and deployment | Use built-in connector packages, marketplace plugins, and self-host through Docker, Kubernetes, Helm, or OpenShift assets. | `plugins/package.json`; `marketplace/`; `docker/`; `deploy/` |
| Git Sync editor restrictions | In branching-enabled workspaces, the configured default branch blocks App Builder AI chat and Code mode inspector controls; users switch to a feature branch to use them. | `frontend/src/_hooks/useIsAiBlockedOnDefaultBranch.js`; `frontend/src/AppBuilder/LeftSidebar/LeftSidebar.jsx`; `frontend/src/AppBuilder/RightSideBar/RightSideBar.jsx`; `frontend/src/AppBuilder/RightSideBar/RightSidebarToggle.jsx` |
| Built-in file storage (ToolJet Storage) | On self-hosted EE an Admin first connects object storage on the Storage page: one S3-compatible bucket per Environment (or "same as Production"), all tested before anything is saved; until then Admins see the setup and everyone else a "not set up yet" notice. Files already in a bucket show up as they are. Admins set the upload rules (allowed file types, per-file size); Admins and Builders browse folders, upload, rename, download and delete files, and app queries reach files through the ToolJet Storage data source in the bucket of the Environment the app runs in. Only Admins make files public; a public file gets an unguessable link anyone can open, and private files get short-lived signed links. End Users have no Storage page. Enterprise-edition feature: CE serves the same routes as 501 stubs. | `server/src/modules/storage/` (routes, features, ability, types); `UBIQUITOUS_LANGUAGE.md` (Object Storage Connection, Storage File, Public Link) |
| Workflows and AI surfaces | Public base modules and UI/docs exist for workflow execution and AI-assisted building. Availability and concrete implementations vary by edition/license; several CE workflow webhook methods are stubs. | `server/src/modules/workflows/`; `server/src/modules/ai/`; `server/src/modules/workflows/controllers/workflow-webhooks.controller.ts` |
| Workflow human-in-the-loop approvals | A workflow can pause at a human-approval step and wait on an authorized user's decision. Admins and Builders list approval requests (filterable by status, approver, date, workflow, folder, and environment), open one to see its approvers, description, and any required input fields, then resolve it with one of the step's outcomes (plus input matching the step's schema) or, for Admins only, cancel it. The server re-validates on every resolve and cancel call, in that order: the request must belong to the caller's workspace (otherwise 404, so a foreign id is never confirmed to exist), the caller must be authorized (a listed approver or an admin to resolve; an admin — workspace admin or super admin — to cancel), and only then is request state and input checked. Cancel is deliberately narrower than resolve because it fails the whole workflow run rather than advancing it. The CE base controller/service define this contract; the workflow-editor UI and concrete resolution behavior are enterprise-edition-gated (`FEATURE_KEY.HUMAN_IN_THE_LOOP`, `FEATURE_KEY.LIST_APPROVAL_REQUESTS`). | `server/src/modules/workflows/controllers/workflow-approvals.controller.ts`; `server/src/modules/workflows/services/workflow-approvals.service.ts`; `server/src/modules/workflows/dto/{list-approvals,resolve-approval}.dto.ts`; `frontend/src/_services/workflow_approvals.service.js` |
| Workflow executions dashboard | The same audience as approvals (anyone who can edit at least one workflow, or a super admin) sees every run of every workflow in the workspace as a paged history, filterable by status, trigger, date, workflow, folder, and environment. Rows that are still running show live job state, refreshed on a slow poll and on demand, and can be stopped. A panel above the list shows each active schedule's next fire times, scoped by the same workflow, folder, and environment selectors. The CE base controller defines the routes (`GET workflow_executions/workspace`, `GET workflow_executions/workspace/upcoming`, `POST workflow_executions/workspace/states`) as stubs; the listing is enterprise-edition-gated (`FEATURE_KEY.LIST_WORKSPACE_EXECUTIONS`). | `server/src/modules/workflows/controllers/workflow-executions.controller.ts`; `server/src/modules/workflows/dto/list-executions.dto.ts`; `frontend/src/_services/workflow_executions.service.js` |

App-definition imports reject malformed declared-variable maps, reserved names, page declarations in modules, and statically detected variable cycles before creating resources. Empty objects, null, and missing maps remain supported. This import-only check also covers nested modules and all supplied versions; it never executes expressions. Evidence: `server/src/helpers/import-variable-validation.helper.ts`; `server/src/modules/import-export-resources/guards/import-variables.guard.ts`; `server/src/modules/import-export-resources/service.ts`.

## Important user journeys

### 1. Sign in and enter a workspace

1. A user signs in through password, Google, or GitHub flows implemented in CE; other SSO providers have public stubs and private implementations (`server/src/modules/auth/AGENTS.md`).
2. `AuthController.login` calls `AuthService.login` (`server/src/modules/auth/controller.ts`, `service.ts`).
3. `SessionUtilService.generateLoginResultPayload` signs the session and sets the `tj_auth_token` cookie (`server/src/modules/session/util.service.ts`).
4. The frontend calls workspace authorization and loads role/permission context (`frontend/src/_helpers/authorizeWorkspace.js`; `frontend/src/App/App.jsx`).

### 2. Build a data-backed app

1. A Builder creates an app from the dashboard (`frontend/src/HomePage/HomePage.jsx::createApp`; `AppsController.create`).
2. The backend transaction creates the App and initial Version/environment metadata (`AppsService.create`; `AppsUtilService.create`).
3. The Builder adds Pages and Components through the App-Builder; the server persists version-scoped pages, components, layouts, and events (`frontend/src/AppBuilder/`; `server/src/modules/apps/services/`).
4. The Builder configures a Data Source and Query (`server/src/modules/data-sources/`; `DataQueriesController.create`).
5. A preview run resolves environment-specific credentials and templates and invokes the selected connector (`DataQueriesUtilService.runQuery`).

### 3. Release and use an app

1. The Builder selects a Version and releases it (`AppsController.releaseVersion` → `AppsService.release`).
2. Release validates the target environment and applicable module/version rules, then updates the released version.
3. An End User visits `/applications/:slug/:pageHandle?` (`frontend/src/RootRouter.jsx`; `ViewerApp.jsx`).
4. Access guards allow the released public app anonymously or enforce private-app permissions (`server/src/modules/apps/guards/`).
5. `Viewer` hydrates the released pages, components, events, and queries and renders `AppCanvas` (`frontend/src/AppBuilder/Viewer/Viewer.jsx`; `_hooks/useAppData.js`).

### 4. Manage and use ToolJet Database

1. An authorized user creates a workspace table through `TooljetDbController.createTable`.
2. `TooljetDbTableOperationsService` applies schema operations to the ToolJet DB PostgreSQL connection and records table metadata through `InternalTable`.
3. App queries use table IDs; `PostgrestProxyService` maps them to workspace-scoped tables, issues a scoped JWT, and forwards row operations to PostgREST.

## Confirmed business rules

- A Workspace is the tenant boundary for apps, users, data sources, constants, and ToolJet Database tables (`organizationId` across entities and guards).
- Admin, Builder, and End User permissions are enforced server-side through CASL ability guards; UI visibility is not the authorization boundary (`server/src/modules/app/guards/ability.guard.ts`).
- Every backend feature route must declare module/feature metadata and an ability guard; `GuardValidator` checks this at boot (`server/src/modules/app/validators/feature-guard.validator.ts`).
- App content belongs to a Version; non-workflow app name, slug, icon, and public state are stored on version rows (`server/src/modules/apps/AGENTS.md`).
- End users consume a released version. A public app can bypass login, but query execution remains guarded and throttled (`QueryAuthGuard`; `AppScopedThrottlerGuard`).
- Query credentials and constants are resolved for the selected Environment on the server; secrets are decrypted there rather than exposed to the browser (`server/src/modules/data-queries/util.service.ts`).
- A rerunning query keeps showing its previous result while it runs, so bound components don't go blank; `queries.<name>.isLoading` is the loading signal (`frontend/src/AppBuilder/_stores/slices/queryPanelSlice.js::runQuery`).
- Component configuration must remain backward compatible with previously saved apps, and server/frontend component defaults must change together (`frontend/AGENTS.md`; `server/AGENTS.md`).
- Storage files live in their Environment's bucket and are never copied between Environments; promoting an app moves no files. An Environment set to "same as Production" sees and changes Production's files. Every file is private until an Admin makes it public (checked in the service as well as hidden in the UI); making a folder public skips files that anonymous visitors uploaded through a public app. After a licence lapse, files stay readable (including links) but writes are refused (`server/src/modules/storage/constants/feature.ts`).
- Feature availability may be constrained by edition, license terms, and resource-count guards (`server/src/modules/licensing/`; `AbilityGuard`).
- Usage analytics counts only logged-in users opening a released app through its released link; editor, preview and anonymous visits to public apps never count (signed-in members on a public app do), and days are UTC for every workspace (`server/src/modules/app-usage-analytics/AGENTS.md`).

## Inferences

- **Inference:** The public repository is intentionally both the CE implementation and the stable contract/base layer extended by private editions. Evidence: dynamic module selection in `SubModule.getProviders` and the documented edition inheritance/composition patterns in `AGENTS.md`.
- **Inference:** The App + Version aggregate is the dominant product boundary because pages, components, events, queries, release state, and most access checks converge on it.

### Query Library entitlement boundary

Query Library has an independent effective `queryLibraryEnabled` flag (`LICENSE_FIELD.QUERY_LIBRARY`), separate from Modules. Valid effective licenses omitting the entire `queryLibrary` object receive access automatically; present terms require `enabled === true`. Invalid/expired/missing licenses use disabled basic terms. CE feature operations remain unavailable. Management, consumer execution and consumer writes that set or change a library reference enforce access without removing stored definitions or pins. Like Modules, the licence never blocks moving an app: export, import and git pull of apps that reference the library keep working (definitions are bundled/created only when licensed; references are kept as-is), and edits that keep a reference need no licence. Consumer requests use the app workspace; ordinary queries remain available.

Public contracts: `server/src/modules/licensing/configs/LicenseBase.ts`, `server/src/modules/query-library/module.ts`, `server/src/modules/data-queries/service.ts`, `server/src/modules/apps/services/app-import-export.service.ts`. Frontend facades and inert state use existing edition registries; discovery/local execution require explicit effective access, and the editor fetches workspace access before management content. `server/src/modules/apps/app-data-revision.ts` includes effective Query Library access in released-viewer revision inputs.

### Query cache refresh events

Builders can select **Refresh Query Cache** alongside **Run query** in the event action list, with the same query and parameter controls. It uses the existing `run-query` event with `refreshCache: true`; cache availability remains edition-dependent. Existing saved refresh events display this action automatically. Evidence: `frontend/src/AppBuilder/RightSideBar/Inspector/ActionTypes.js::getEventActionId`, `EventManager.jsx`, and `frontend/src/AppBuilder/_stores/slices/eventsSlice.js`.

### Query cache feedback and disable control

For queries with response caching explicitly enabled, Query Preview displays cache hit/miss/refresh/bypass and
saved/not-saved outcomes using response metadata. Queries without caching show no cache feedback. It does not
infer why storage failed. Evidence: `frontend/src/AppBuilder/QueryManager/Components/Preview.jsx` and `QueryCacheStatus.jsx`.
The shared cache budget defaults to 128 MiB, and each workspace can use at most `QUERY_CACHE_MAX_WORKSPACE_BYTES`
(default 16 MiB) of it; setting `QUERY_CACHE_MAX_TOTAL_BYTES=0` bypasses cache reads and writes
without purging retained entries. Environment configuration: `.env.example`.
