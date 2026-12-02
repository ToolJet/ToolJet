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
| Built-in database | Create and alter tables, manage columns/foreign keys, upload CSV data, query and mutate rows, and join tables. | `server/src/modules/tooljet-db/controller.ts::TooljetDbController`; `frontend/src/TooljetDatabase/` |
| App lifecycle | Create versions, edit in an environment, release a selected version, roll back by releasing an earlier version, and import/export app definitions. | `server/src/modules/versions/`; `server/src/modules/apps/service.ts::release`; `server/src/modules/apps/services/app-import-export.service.ts` |
| Sharing and consumption | Access released apps by slug, make an app public, embed it, or require authenticated app access. | `frontend/src/ViewerApp.jsx`; `server/src/modules/apps/controller.ts::{validateReleasedAppAccess,appFromSlug}` |
| Workspace administration | Authenticate users, switch workspace, manage membership, roles/groups, folders, constants, environments, and settings. | `server/src/modules/auth/`; `server/src/modules/session/`; `server/src/modules/group-permissions/`; `frontend/src/modules/WorkspaceSettings/` |
| Instance upgrades | Operators upgrade with `MIGRATION_MODE=async` so apps keep reading during data migrations; users see a banner and saves get a retry error while writes pause; super admins follow each step on the Migrations page and can set end-user banner text. Rules: `server/docs/MIGRATION_FLOW.md`. | `server/src/modules/app/middlewares/migration-gate.middleware.ts`; `server/src/modules/app/migration-runs/`; `frontend/src/_components/MigrationBanner/`; `frontend/src/MigrationsPage/` |
| Extensibility and deployment | Use built-in connector packages, marketplace plugins, and self-host through Docker, Kubernetes, Helm, or OpenShift assets. | `plugins/package.json`; `marketplace/`; `docker/`; `deploy/` |
| Git Sync editor restrictions | In branching-enabled workspaces, the configured default branch blocks App Builder AI chat and Code mode inspector controls; users switch to a feature branch to use them. | `frontend/src/_hooks/useIsAiBlockedOnDefaultBranch.js`; `frontend/src/AppBuilder/LeftSidebar/LeftSidebar.jsx`; `frontend/src/AppBuilder/RightSideBar/RightSideBar.jsx`; `frontend/src/AppBuilder/RightSideBar/RightSidebarToggle.jsx` |
| Workflows and AI surfaces | Public base modules and UI/docs exist for workflow execution and AI-assisted building. Availability and concrete implementations vary by edition/license; several CE workflow webhook methods are stubs. | `server/src/modules/workflows/`; `server/src/modules/ai/`; `server/src/modules/workflows/controllers/workflow-webhooks.controller.ts` |
| Workflow Agent node | Builders add an Agent node to a workflow, write its system and user prompts, connect a model query and attach queries as tools. Each tool input is a `{{aiParameters.x}}` the query uses, with a type, description and allowed values set on the tool; a missing or wrongly typed input goes back to the model as a tool error, not a failed run. A run that reaches its step limit (default 10) while the model still wants tools fails instead of returning a partial answer. An optional output schema makes the node return validated JSON, retrying the model up to 5 times. What the model sees of a tool result can be transformed and cut to a character limit (default 20,000); the tool node keeps the full result. The node's result has Output, Steps and Usage tabs. The model comes from an OpenAI, Anthropic, Gemini, Mistral, OpenRouter or AWS Bedrock data source, picked from the provider's live model list. Prompt caching is on by default. An optional backup model takes over when the main model's provider keeps failing with a retryable error (rate limit, server error, network); the result records which model answered each step. Files, images, PDFs and links from earlier nodes can go to the model as documents (up to 10, 20 MB each, 25 MB in all) when the chosen model reads that type; the node fails before calling the model otherwise. | `server/src/modules/workflows/interfaces/IAgentNodeService.ts`; `server/src/modules/workflows/AGENTS.md` (Agent models endpoint). **Inference:** the run itself is implemented only in EE editions. |
| Workflow human-in-the-loop approvals | A workflow can pause at a human-approval step and wait on an authorized user's decision. Admins and Builders list approval requests (filterable by status, approver, date, workflow, folder, and environment), open one to see its approvers, description, and any required input fields, then resolve it with one of the step's outcomes (plus input matching the step's schema) or, for Admins only, cancel it. The server re-validates on every resolve and cancel call, in that order: the request must belong to the caller's workspace (otherwise 404, so a foreign id is never confirmed to exist), the caller must be authorized (a listed approver or an admin to resolve; an admin — workspace admin or super admin — to cancel), and only then is request state and input checked. Cancel is deliberately narrower than resolve because it fails the whole workflow run rather than advancing it. The CE base controller/service define this contract; the workflow-editor UI and concrete resolution behavior are enterprise-edition-gated (`FEATURE_KEY.HUMAN_IN_THE_LOOP`, `FEATURE_KEY.LIST_APPROVAL_REQUESTS`). | `server/src/modules/workflows/controllers/workflow-approvals.controller.ts`; `server/src/modules/workflows/services/workflow-approvals.service.ts`; `server/src/modules/workflows/dto/{list-approvals,resolve-approval}.dto.ts`; `frontend/src/_services/workflow_approvals.service.js` |
| Workflow executions dashboard | The same audience as approvals (anyone who can edit at least one workflow, or a super admin) sees every run of every workflow in the workspace as a paged history, filterable by status, trigger, date, workflow, folder, and environment. Rows that are still running show live job state, refreshed on a slow poll and on demand, and can be stopped. A panel above the list shows each active schedule's next fire times, scoped by the same workflow, folder, and environment selectors. The CE base controller defines the routes (`GET workflow_executions/workspace`, `GET workflow_executions/workspace/upcoming`, `POST workflow_executions/workspace/states`) as stubs; the listing is enterprise-edition-gated (`FEATURE_KEY.LIST_WORKSPACE_EXECUTIONS`). | `server/src/modules/workflows/controllers/workflow-executions.controller.ts`; `server/src/modules/workflows/dto/list-executions.dto.ts`; `frontend/src/_services/workflow_executions.service.js` |
| Workflow agent skills library | A workspace library of named instruction blocks that Agent nodes can reuse. Super admins, Admins and Builders open Workflows > Skills to search, create, edit, and delete skills, or import one from a SKILL.md file (front matter supplies the name and description; nothing is saved until Save). A skill has a name (letters, digits, underscores; unique per workspace, a taken name returns 409), a description, and instructions. Before a rename or delete, the page checks which workflows reference the skill and warns that references are not updated. End users get 403 on every route, and the community edition answers 403 as well. | `server/src/modules/workflows/controllers/agent-skills.controller.ts`; `server/src/modules/workflows/dto/agent-skills.dto.ts`; `frontend/src/_services/agent_skills.service.js` |
| MCP server data source | Builders connect a remote MCP server (Streamable HTTP or legacy SSE) with no auth, a bearer token or custom headers. Test connection reports how many tools the server offers. Each query calls one tool: the query editor lists the server's tools, saves the chosen tool's description and input schema with the query (base64-encoded so `{{ }}` in them is never resolved), builds an argument field per schema property, and Refresh tool re-reads the tool and says whether it is unchanged, updated (and which filled fields were removed) or gone. Tool errors and JSON-RPC errors fail the query with the server's message. Outbound requests follow the instance's SSRF rules and admin allowlist, and redirects are refused. MCP OAuth sign-in is not supported yet. In workflows, an MCP query attached to an Agent node is offered to the model as a tool with the MCP tool's own input schema; arguments filled in the query are pinned and hidden from the model, and the model's arguments are passed to the server without template resolution. ToolJet checks the model's arguments against that schema without its regex `pattern` constraints (the MCP server enforces those itself), and the tool list flags a filled argument that mentions `aiParameters`, which MCP tools don't use. A call on a resumable stream (one that has sent an event id) survives a dropped connection by resuming. | `plugins/packages/mcp/lib/index.ts`; `plugins/packages/mcp/lib/fetch.ts`; `plugins/packages/mcp/__tests__/`; `frontend/src/AppBuilder/QueryManager/QueryEditors/Mcp/Mcp.jsx` |
| Workflow Agent node evals (Workflows → Evals page, storage and API) | Super admins, admins and builders manage eval suites on the Workflows → Evals tab: a list of suites, and a suite page with Setup (name, Agent node target, judge model), Cases (add, edit, import), Run (up to 3 variants, polled while a run is active) and Results (summary, per-case grid, and a detail view that marks each tool step as stub or real). In the workflow editor's execution logs, a successful Agent node run has a Save as eval case button (Output tab) that adds the run's input and output as a case to a suite for that node, with the input's constants, secrets and globals removed. They keep eval suites for a workflow's Agent node, and see and change only suites on workflows they can edit (other suites answer 404 and are left out of the list): cases with an input state and expected output fields (rules exact, number with tolerance, contains, one of, ignore, AI judge with a rubric), tool stub settings and a judge model. A suite holds at most 100 cases. Cases can be imported from CSV or JSON: a dry run returns the valid rows and per-row errors and saves nothing; a real import with any row error saves nothing. A suite's judge data source must be a workspace-level (not app-local) AI model data source that the caller may use (same rule as listing an Agent node's models). A suite reads its target's tools, output fields and prompt inputs from the workflow's current editing version. End users and the community edition get 403. Runs: a super admin, admin or builder can start a run of a suite (up to 3 variants besides "As configured"), list runs, read one run's per-case results, and cancel it. Only one run per workspace may be queued or running at a time. Tools are stubbed by default with canned results, and a variant can replace the node's model. Fields are scored by rules (exact, number with tolerance, contains, one of, ignore) or by the AI judge. Runs use the workflow's development environment. | `server/src/modules/workflows/controllers/agent-evals.controller.ts`; `server/src/modules/workflows/dto/agent-evals.dto.ts`; `server/src/modules/workflows/helpers/agent-eval-validation.ts`; `server/src/modules/workflows/helpers/agent-eval-import.ts`; `frontend/src/_services/agent_evals.service.js` |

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
- Feature availability may be constrained by edition, license terms, and resource-count guards (`server/src/modules/licensing/`; `AbilityGuard`).

## Inferences

- **Inference:** The public repository is intentionally both the CE implementation and the stable contract/base layer extended by private editions. Evidence: dynamic module selection in `SubModule.getProviders` and the documented edition inheritance/composition patterns in `AGENTS.md`.
- **Inference:** The App + Version aggregate is the dominant product boundary because pages, components, events, queries, release state, and most access checks converge on it.

### Query cache refresh events

Builders can select **Refresh Query Cache** alongside **Run query** in the event action list, with the same query and parameter controls. It uses the existing `run-query` event with `refreshCache: true`; cache availability remains edition-dependent. Existing saved refresh events display this action automatically. Evidence: `frontend/src/AppBuilder/RightSideBar/Inspector/ActionTypes.js::getEventActionId`, `EventManager.jsx`, and `frontend/src/AppBuilder/_stores/slices/eventsSlice.js`.

### Query cache feedback and disable control

For queries with response caching explicitly enabled, Query Preview displays cache hit/miss/refresh/bypass and
saved/not-saved outcomes using response metadata. Queries without caching show no cache feedback. It does not
infer why storage failed. Evidence: `frontend/src/AppBuilder/QueryManager/Components/Preview.jsx` and `QueryCacheStatus.jsx`.
The shared cache budget defaults to 128 MiB, and each workspace can use at most `QUERY_CACHE_MAX_WORKSPACE_BYTES`
(default 16 MiB) of it; setting `QUERY_CACHE_MAX_TOTAL_BYTES=0` bypasses cache reads and writes
without purging retained entries. Environment configuration: `.env.example`.
