# Ubiquitous Language

A formal glossary of ToolJet domain terminology. When code, docs, or conversation use different words for the same concept, this document declares the canonical term.

The "Also appears as" column maps only names that genuinely occur in code, docs, or issues (legacy names, overloaded terms) back to the canonical term — it is a translation map, not a synonym list. "—" means the term has no known collision.

---

## Instance & Tenancy

| Term | Definition | Also appears as |
|------|-----------|-----------------|
| **Instance** | A single ToolJet deployment (self-hosted or cloud) that contains one or more workspaces | — |
| **Workspace** | The top-level tenant containing apps, users, data sources, and settings | Organization (legacy code entity name) |
| **Personal Workspace** | An individual user's private workspace, restrictable by Super Admin | — |
| **Workspace Slug** | The URL-friendly identifier for a workspace (e.g., `app.corp.com/<slug>`) | Workspace ID (different — slug is user-facing) |
| **User** | An authentication identity that can belong to multiple workspaces; statuses: invited, verified, active, archived | — |
| **User Source** | How a user was created: signup, invite, google, git, openid, ldap, saml, workspace_signup | Auth method (that's the protocol, not the creation path) |
| **Super Admin** | An instance-level administrator with unrestricted access across all workspaces, ToolJet Database, and instance settings | — |
| **Session** | An authenticated login session tied to a user, device, and expiry | Token (a session contains tokens, but is not one) |
| **MFA** | Multi-factor authentication via OTP at login, per user (`UserMfaRepository`; EE feature) | 2FA (acceptable informal) |
| **Onboarding** | The first-run setup flow for new users | — |

## Roles & Permissions

| Term | Definition | Also appears as |
|------|-----------|-----------------|
| **Admin** | Workspace-level role with full access to settings, user management, and all resources | Workspace admin (redundant — Admin is always workspace-level; Super Admin is instance-level) |
| **Builder** | Workspace-level role that can create/edit apps, data sources, and queries; permissions are configurable | Editor (legacy license code term) |
| **End User** | Workspace-level role that can only view and interact with released apps they're given access to | Viewer (legacy license code term) |
| **Group** | A named collection of users with shared permissions; includes both default role groups and custom groups | Team (overloaded with the Team plan) |
| **Custom Group** | An admin-defined permission group beyond the three default roles (EE feature) | Custom role (roles ARE the default groups — a custom group is not a role) |
| **Group Sync** | Login-time mapping of identity-provider groups (OIDC claims, SAML assertions, LDAP groups) to ToolJet groups and roles; configured per SSO config (`SsoConfigOidcGroupSync` mapping rows) (EE feature) | Directory sync (that's SCIM — push provisioning; Group Sync happens at login) |
| **Permission** | A granular access right on a specific resource (app, data source, folder, constant) | — |
| **Ability** | Internal CASL-based authorization rule set evaluated at runtime (code concept, not user-facing) | — |

## App Building

| Term | Definition | Also appears as |
|------|-----------|-----------------|
| **App** | A ToolJet application; types: `FRONT_END` (visual app), `WORKFLOW` (automation), `MODULE` (reusable building block), `QUERY_LIBRARY` (reusable queries) | — |
| **App-Builder** | The visual IDE/editor where apps are constructed | Editor (frontend code term; ambiguous with the Builder role) |
| **Build Mode** | How an app is built, chosen once when it is created and stored on the app (`apps.build_mode`): React builder or Visual builder | — |
| **React Builder** | Build mode where the AI writes a React app that can be edited in ToolJet or locally (EE feature). User-facing name in the UI, errors and messages | Code mode, `build_mode: 'code'`, `CodeMode/`, `code-mode-source` (code and comments) |
| **Visual Builder** | Build mode where the app is assembled from components on the canvas; every app gets it where React builder is unavailable (CE, or a workspace without it) | Visual mode, `build_mode: 'visual'` (code and comments) |
| **Page** | A view/screen within an app; one page is designated the Home Page | — |
| **Page Handle** | The unique URL slug for a page within an app | — |
| **All Apps nav item** | A page menu entry (page `type` `all_apps`) that the released app expands, on each load, into links to every released app the viewer can open, listed flat or grouped by folder (`group_by_folder`), each filtered by the item's per-app hide expression | All released apps |
| **Component** | A pre-designed, drag-and-drop building block on the canvas (45+ built-in types) | Widget (legacy; docs folder is `widgets/` but content says "Components") |
| **Custom Component** | A user-created component built with React for functionality beyond built-in components | — |
| **Layout** | Positioning metadata (top, left, width, height) for a component on the canvas grid | — |
| **Canvas** | The visual workspace area in the App-Builder where components are placed | — |
| **Left Sidebar** | App-Builder navigation rail and contextual panel containing Pages, Components, Queries, and Settings. Each rail item is named after the panel it opens (`SIDEBAR_ITEMS` in `frontend/src/AppBuilder/panelLayout.js`): one name for its accessible name, tooltip, panel title and "Close <name>" button | — |
| **Right Sidebar** | App-Builder panel for component properties and styles | — |
| **Toolbar** | The top bar of the App-Builder with version management, undo/redo, preview, and release | — |
| **Module** | A reusable app-level building block shared across apps (EE feature; app type `MODULE`) | "module" also means a NestJS backend module — always qualify |
| **Module Pin** | A ModuleViewer component pinning a specific module version via `moduleReferenceId` (stable UUID per version row, survives git/zip round-trips); publishing blocks on draft/orphan/unpinned modules | — |
| **Pinned item** | An app or folder a user pins to the top of their dashboard list; per user, per branch (`pinned_items`), shown first in every dashboard v2 list mode | Not a Module Pin (a ModuleViewer locked to a module version) |
| **Query Library** | Workspace-owned reusable query identities (`LibraryQuery`, `library_queries`), folders, independent named drafts and immutable saved versions, edited in the dashboard Query library tab; no backing app or app version | — |
| **Library query draft** | An independent named editable snapshot (`LibraryQueryDraft`, `library_query_drafts`), edited and run in Development. Saving inserts an immutable saved snapshot with the same UUID and soft-deletes the draft. | — |
| **Version lifecycle adapter** | `useAppVersionLifecycle` or `useLibraryVersionLifecycle`, which supplies normalized rows, selection, capabilities and async resource actions to `VersionLifecycleContext` and the shared lifecycle dialogs. Library adapters disable Git. | — |
| **Library Query** | One reusable query in the Query Library (`LibraryQuery`, `library_queries`), with its drafts and saved versions | — |
| **Query Library consumer** | A query of kind `library` in an app, module or workflow that runs a Library Query, pinned to an explicit live draft or saved UUID (`options.libraryQueryId`, `options.libraryQueryVersionId`, inputs in `options.inputs`); saving preserves the UUID | Library Query (old glossary meaning), library node |
| **Query Library node** | The workflow-editor name for a Query Library consumer placed as a workflow node | Library node |
| **Library query version** | An immutable named snapshot (content, name and description) of one library query (`library_query_versions`) that starts in Development and is promoted through environments; numbers are never reused, deleting one is a soft delete and is blocked while it is Released or an app, module or workflow pins it | — |
| **Released version (library query)** | The one library query version marked Released (`library_query_states.released_version_id`); an app can release only when each direct pin is that version. Distinct from an app's released version | — |
| **Draft pin** | A Query Library consumer whose `options.libraryQueryVersionId` is the exact UUID of a live `LibraryQueryDraft`, for Development testing; the literal `'draft'` sentinel is invalid; it blocks releasing or promoting the app, module or workflow until it is pinned to a saved (and for release, Released) version | — |
| **Template** | A pre-built app sample that users can clone as a starting point; the set and its categories are defined in `server/templates` | — |
| **Conditional Styling** | Dynamic styles applied to components based on runtime conditions | — |
| **Custom CSS** | User-defined free-form CSS applied at component or app level | Custom Styling (related but different — see Flagged Ambiguities) |
| **Theme** | A workspace-wide color and font scheme (EE feature) | — |

## Events & Actions

| Term | Definition | Also appears as |
|------|-----------|-----------------|
| **Event** | A trigger fired by user interaction or system state (e.g., button click, query completion) | Trigger (reserve for workflows) |
| **Event Handler** | A configured response linking an event to one or more actions; can be chained | — |
| **Action** | A function executed in response to an event (e.g., Show Alert, Run Query, Switch Page, Set Variable) | — |
| **Component-Specific Action** | An action that targets a specific component instance (e.g., scroll into view, set value) | — |

## Variables & State

| Term | Definition | Also appears as |
|------|-----------|-----------------|
| **Variable** | An app-scoped runtime value set via `setVariable(key, value)` | Global variable (ambiguous with Workspace Constant) |
| **Page Variable** | A page-scoped runtime value set via `setPageVariable(key, value)` | — |
| **Declared Variable** | A Variable or Page Variable defined in the Variables panel with an initial value (static or `{{ }}`); saved in `globalSettings.variables` (app) or `pages.variables` (page), keyed by name (identified by scope + name, no separate id), and recomputed whenever what its initial value reads changes. `setVariable` / `setPageVariable` overwrite it until the next recompute. Code: `variablesSlice`, `_utils/variableDefinitions.js` | Variable definition (code name) |
| **Runtime-only Variable** | A Variable or Page Variable that only a script or event creates; it has no saved definition and is undefined until that code runs | — |
| **Exposed Variable** | An auto-generated, read-only variable holding component state (e.g., `components.textinput1.value`) | — |
| **Workspace Constant** | A reusable, non-secret value available across all apps in a workspace; resolved server-side; syntax: `{{constants.name}}` | Global Constant (acceptable), Workspace Variable / Environment Variable (deprecated docs terms) |
| **Workspace Secret** | An encrypted workspace constant for sensitive data; masked in frontend; syntax: `{{secrets.name}}` | — |
| **Environment-Specific Configuration** | Constants and secrets can hold different values per environment (dev/staging/prod). Each environment's value is reported with `has_value`; every workspace constant is listed in every environment, and one with no value there reports `has_value: false`. An `.env` constant is listed only in environments where its variable is set. Without the multi-environment license a constant takes one value, written to every environment | — |
| **Constant Type** | `Global` (`{{constants.name}}`) or `Secret` (`{{secrets.name}}`) (`OrganizationConstantType`). A Global and a Secret may share a name: the unique key is name + workspace + type | — |
| **Constant Source** | Where a constant comes from (`ConstantSource`): `workspace` (a database row, editable) or `env` (a server environment variable, read-only, id `env:<type>:<name>`, enterprise edition only). The Constants page labels them Workspace and `.env`. Not an Environment, and not a Write Source | `.env` constant |
| **Pinned Constant** | A constant the user pins to the top of its tab on the Constants page (`pins` in `constantsListStore`). Kept in memory only, so pins reset on reload; never stored on the server | — |
| **Bulk Delete Result** | The response of `POST /v2/organization-constants/bulk-delete`: `deleted_ids` and `skipped_ids`. An id is skipped when it is not a constant of the workspace, which includes every `.env` constant | — |
| **Inspector** | The Runtime Drawer tab for viewing runtime state: a split view with an entity list (sections: Queries, Components, Globals, Variables, Page, Constants) beside the selected entity's values | Debugger (separate tab) |
| **Debugger** | The Runtime Drawer tab listing runtime logs (errors, warnings, info, success) from queries, transformations, events and component validation, filterable by level and page, beside the selected log's details | Console (the browser console is separate) |
| **Runtime Drawer** | The collapsible bottom App-Builder panel containing Inspector and Debugger. In the UI it is always called by its open tab ("Open inspector", "Close debugger"), never "runtime panel" (`RUNTIME_PANEL_ITEMS`, `getRuntimeToggleLabel`) | Query Panel (legacy bottom panel) |
| **Transformation** | A JavaScript/Python transform applied to query results before binding to components | — |

## Versioning & Deployment

| Term | Definition | Also appears as |
|------|-----------|-----------------|
| **Version** | A named development snapshot of an app (`versionType: VERSION`); statuses DRAFT → PUBLISHED → RELEASED. With Git Sync branching, a `BRANCH`-type version is the working head of a Workspace Branch | "branch" alone (say Workspace Branch or branch-head version) |
| **Workspace Branch** | A named Git branch spanning a whole workspace's apps, data sources, and modules (`WorkspaceBranch` entity, table `organization_git_sync_branches`); one is the default branch (EE Git Sync feature) | App branch (branches are workspace-scoped, not per-app) |
| **Drift** | Local state diverging from the git remote on a Workspace Branch; detected by comparing stored meta-hashes (`app_meta_hash`, `data_source_meta_hash`, `module_meta_hash`) | — |
| **App Metadata** | Name, slug, icon (lucide name), icon colour (one of 7 palette tokens), and public flag of an app — stored on `app_versions` rows, NOT on `apps` | — |
| **Release** | The act of publishing a version to end users; makes the app accessible via its public URL | Deploy (docs use it for environments, not releasing) |
| **Environment** | A deployment stage — development, staging, production — with per-environment data source configs; priority-ordered per workspace | — |
| **Promote** | Moving an app version from one environment to the next (e.g., dev to staging to production) (EE feature) | Deploy (informal in docs) |
| **Maintenance Mode** | A flag that takes a released app offline temporarily while preserving the release | — |
| **Async Migration Mode** | `MIGRATION_MODE=async`: schema migrations apply at boot, data migrations run in the background while the instance serves, cleanup migrations run after writes reopen; runs listed on the super-admin Migrations page (`server/docs/MIGRATION_FLOW.md`, Async mode). The default is blocking mode | — |
| **Upgrade Gate** | `MigrationGateMiddleware`: in async mode, answers API writes with 503 while a migration runs or after it failed; the banner tells users | Maintenance (end-user banner text; not Maintenance Mode) |
| **Migration Phase** | `MigrationPhase`: schema (adds only, before boot), data (fills what schema added, writes paused), cleanup (removes what no released code uses, after writes reopen). Folders `server/migrations/{schema,data,cleanup}/`; set by `MIGRATION_PHASE` | Schema migration, data migration |
| **Migration Baseline** | A `migration_baselines` row: per newest shipped migration (`code_head`), the last migration id recorded when that code first ran. A cleanup migration runs only when its `requires` migration was recorded at or before the baseline (`planCleanup`) | Not **Baseline** (ToolJet Database) |
| **Migration Run** | One async-mode data phase, a `migration_runs` row: its steps, state and log, shown on the super-admin Migrations page | — |
| **Legacy 3.21.58 Upgrade** | The async upgrade of a 3.21.58 database: rules its data phase breaks are dropped first and restored if it fails (`legacy-3-21-58-upgrade.ts`, `npm run db:legacy-upgrade:restore`) | — |
| **App History** | An audit trail of changes to an app version with undo capability (EE feature) | — |
| **Write Source** | Who made an app-definition save: `ui`, `pat` (personal access token sessions — agents/MCP), `ext_api`, `import`, `git`, `ai` (AI builder sessions), `copy`, `restore` (`app-validation/core/constants.ts` `WRITE_SOURCES`; resolved from the request by `resolveSource`) | source |
| **Validation Mode** | What app validation does per write source: `off`, `report` (log + return `validationWarnings`), `enforce` (reject with 400 `APP_VALIDATION_FAILED`). `pat` is the only enforced source today; `copy`/`restore` are hard-capped to report | — |
| **Validation Warnings** | Non-blocking app-validation findings returned on the response (`validationWarnings` body key, `x-tooljet-validation-warnings` header) and logged for rollout calibration | — |

## Data Layer

| Term | Definition | Also appears as |
|------|-----------|-----------------|
| **Data Source** | A configured connector to an external database, API, or service — NEVER abbreviate to "ds" | Datasource (one word, used in some URL paths but not canonical) |
| **Global Data Source** | A data source configured at workspace level, shared across all apps | — |
| **App-Level Data Source** | A data source scoped to a single app | "local" type (code term, not user-facing) |
| **Data Source Version** | A branch-aware version row of a data source (`DataSourceVersion`; `is_default`, `branch_id`); its per-Environment options/credentials live in `DataSourceVersionOptions` — there is no single "the options", always resolve with an environment | DSV/DSVO (code shorthand) |
| **Query** | A parameterized operation against a data source; created in the Query Panel | Data Query (formal alias, use when distinguishing from SQL queries) |
| **Query Panel** | The App-Builder left contextual panel for creating and managing the query list | Bottom Query Panel (legacy) |
| **Query Manager** | The query-list surface in the left contextual panel | — |
| **Query Editor** | The right configuration panel for writing and configuring the selected query | — |
| **ToolJet Database** | ToolJet's built-in PostgreSQL-backed database offering | TJDB (informal shorthand in docs) |
| **Internal Table** | A table within ToolJet Database | — |
| **Internal Table Relation** | An Internal Table's physical presence at one (Environment, Workspace Branch) pair — carries the physical Postgres relation's identity and per-relation configuration (`internal_table_relations`) | Relation (short form, context-dependent) |
| **Internal Table Migration** | An immutable recorded schema change for an Internal Table — authored (`structured`/`raw_sql`) or synthesized for a pre-existing table (`baseline`) (`internal_table_migrations`) | — |
| **Baseline** | A synthesized `internal_table_migration` recording the shape a pre-existing physical table already has, so it has a migration history to promote/replay from without ever running DDL | Not **Migration Baseline** (runner) |
| **Internal Table Migration Application** | The record that one Internal Table Migration has been applied to one Internal Table Relation (`internal_table_migration_applications`) | — |
| **Run JavaScript** | A special query type that executes JavaScript code instead of querying a data source | RunJS (code shorthand) |
| **Run Python** | A special query type that executes Python code instead of querying a data source | RunPy (code shorthand) |
| **REST API** | Built-in data source type for making HTTP requests to external APIs | — |
| **Sample Data Source** | A pre-configured demo data source provided during onboarding | — |

## Sharing, Collaboration & Compliance

| Term | Definition | Also appears as |
|------|-----------|-----------------|
| **Folder** | A container for organizing apps within a workspace | — |
| **Public App** | An app accessible without authentication via its shareable URL | — |
| **Shareable URL** | The public URL for a released app that can be shared with end users | — |
| **SSRF allowlist** | Hostnames, IP addresses and CIDR ranges a Super Admin permits through SSRF protection (EE, Settings -> Security -> Outbound requests); a match skips all SSRF checks | Outbound request allowlist, Allowed addresses (`SSRF_ALLOWED_ADDRESSES` setting) |
| **SSRF protection** | Blocking outbound requests from data sources and queries to private network addresses; on EE a Super Admin toggles it under Settings -> Security | Outbound requests, "Block requests to private networks" (UI); `ssrf` in code, setting keys and API routes |
| **Embeddable Link** | A URL for embedding a ToolJet app in an iframe within another application | — |
| **Thread** | A spatially-positioned comment thread on an app canvas (x/y coordinates) | — |
| **Comment** | An individual message within a thread | — |
| **Multiplayer Editing** | Real-time collaborative editing of an app by multiple users simultaneously (EE feature) | — |
| **Audit Log** | A compliance record of user actions (who did what, when); retention varies by plan | — |
| **Git Sync audit event** | The Audit Log entry for one finished Git Sync push or pull: `RESOURCE_PUSH_COMMIT`, `RESOURCE_DELETE_PUSH_COMMIT`, `RESOURCE_PULL_COMMIT`, `WORKSPACE_PUSH_COMMIT`, `WORKSPACE_PULL_COMMIT` | `MASTER_PULL_COMMIT`, `GIT_SYNC_PUSH`, `GIT_SYNC_APP_CREATE` (older names) |
| **Usage analytics** | Workspace-admin dashboards of how released apps are used: active users, retention, reach, lifecycle (EE feature). Shown in the UI as "Analytics" | App usage analytics; `app-usage-analytics` module, `/api/analytics` routes |
| **App open** | A logged-in user loading a released app through its released link (a signed-in workspace member counts on a public app too); editor, preview and anonymous visits are not app opens | `app_opened` event |
| **Active user** | A distinct logged-in user with at least one app open in the selected period | — |
| **Lifecycle group** | Each user who ever opened an app falls in one per period: New (first open in the period), Retained (active in this and the previous period), Reactivated (active now, absent last period, first seen earlier), Inactive (opened before, not in the period) | — |
| **Reach** | Active users of an app ÷ users who can open it today (historical access is not stored) | — |
| **Git Sync** | Bidirectional sync between a workspace and a Git repository — apps, data sources, and modules pushed/pulled per Workspace Branch (EE feature) | Version control (docs use that for app Versions, a different feature) |
| **Correlation ID** | Portable identity (`co_relation_id`) carried by apps, versions, components, data sources, internal tables, and internal table migrations so entities survive git/zip round-trips; unique only per workspace (per table for internal table migrations) — git clones share it, always scope lookups | Git id (adapter-internal term) |
| **Import** | Loading an app definition (JSON) into a workspace from another ToolJet instance | — |
| **Export** | Saving an app definition (JSON) for transfer to another ToolJet instance | — |

## Automation (Workflows)

| Term | Definition | Also appears as |
|------|-----------|-----------------|
| **Workflow** | A visual automation composed of nodes and edges, executed on triggers or schedules (EE feature) | — |
| **Workflow Trigger** | What starts a workflow: `manual`, `schedule`, `webhook`, `app` (run triggered from inside an application), `workflow` (run invoked by a parent workflow), or `unknown` (history predating the `trigger_type` column — never back-fill by guessing) | Event — reserved for component-level interactions, but the executions dashboard also labels the `app` trigger "Event" per Figma; see Flagged Ambiguities |
| **Workflow Execution** | A single run of a workflow. DB `status`: `success` (also the insert default, so an in-flight run carries it), `failure`, `terminated`, and the non-terminal `waiting` / `waiting_for_delay`; `executed` separates a finished run from an in-flight one. The executions dashboard shows a derived display state (DB status plus BullMQ job state plus the termination flag) as Queued, Running, Stopping, Waiting, Success, Failed, Stopped or Unknown (no live job past the stale threshold) | Run; "Stopped" is the UI label for `terminated` |
| **Workflow Execution Node** | A single step within a workflow execution | — |
| **Wait Node** | A workflow node that pauses an execution for a configured duration, then continues through its single output | — |
| **Workflow Schedule** | A cron/trigger configuration for recurring workflow runs. Registered as a BullMQ job scheduler keyed by schedule id; the Postgres row and that registration are independent, so an *active* schedule may hold no registration and never fire | — |
| **Upcoming Run** | A future firing of a Workflow Schedule, shown on the executions dashboard. Not a Workflow Execution: no `workflow_executions` row exists until it starts | Workflow Execution — an Upcoming Run is a prediction, an Execution is a record |
| **Workflow Bundle** | Compiled workflow code (JS or Python, runtime version, binary); statuses: none, building, ready, failed | — |
| **Response Node** | The terminal node in a webhook-triggered workflow that sends data back to the caller | — |
| **Webhook** | An HTTP endpoint that triggers a workflow from external systems | — |
| **Workflow input** | A typed, version-level value that can be supplied by a manual run, schedule, webhook, or parent workflow; trigger values override its optional default | `definition.workflowInputs` |
| **Human Node** | A workflow node that pauses a run to await a person's decision (custom outcomes) and optional structured input; the run suspends until resolved via the approval API (`type: 'human'`, EE feature) | HITL node |
| **Approval Request** | A decision a suspended workflow run waits on — at most one pending per (execution, node); statuses `pending`, `resolved`, `expired`, `cancelled`. Resolved through the approval API either by its `token` (link route, session optional) or by id from the approvals dashboard (`WorkflowApprovalRequest`, `workflow_approval_requests`) | Approval |
| **Waiting** (execution status) | Non-terminal status of a workflow execution suspended at a **Human Node**, awaiting input (`status='waiting'`, `executed=false`) | — |

## AI Features

| Term | Definition | Also appears as |
|------|-----------|-----------------|
| **Build with AI** | AI-powered app creation from natural language prompts (docs-canonical name) | AI Builder (older name) |
| **AI Docs Assistant** | In-product AI assistant answering questions from ToolJet documentation | — |
| **AI Copilot** | In-editor AI assistant for code suggestions and fixes within the App-Builder | — |
| **AI Credits** | Per-builder monthly allocation for AI features; varies by plan | Tokens (ambiguous with auth tokens) |
| **AI Conversation** | A persistent chat session with the AI assistant within an app context | — |

## Licensing, Plans & Extensibility

| Term | Definition | Also appears as |
|------|-----------|-----------------|
| **Edition** | The product tier determined at deploy time via `TOOLJET_EDITION`: CE (Community), EE (Enterprise), Cloud. Cloud is not a third code tree — it runs the EE code with `TOOLJET_EDITION=cloud`, differentiated by runtime checks | Version (ambiguous with app versioning) |
| **License** | A cryptographic key that unlocks features for an edition; has a type and expiry date | — |
| **License Type** | One of: `basic`, `trial`, `business`, `enterprise` | Plan type (plans and license types have different naming) |
| **Plan** | A pricing tier on ToolJet Cloud determining feature limits and billing | — |
| **Free Plan** | Entry cloud plan (code id: `basic`) | Basic plan (code name) |
| **Pro Plan** | Mid cloud plan (code id: `flexible`) | Flexible plan (code name) |
| **Team Plan** | Full-featured cloud plan — SSO, custom groups, audit logs, git sync, multi-environment (code id: `business`) | Business plan (code name) |
| **Enterprise Plan** | Custom pricing, air-gapped deployment, custom AI, premium SLAs | — |
| **License Terms** | The feature limits and flags encoded in a license (interface: `Terms`) | — |
| **Feature Flag** (license) | A boolean in license terms gating a capability (e.g., `oidc`, `auditLogs`, `gitSync`) | — |
| **Subscription** | A Stripe-managed billing subscription for a workspace | — |
| **Billing Cycle** | Monthly or yearly subscription period | — |
| **Trial** | A time-limited license granting access to paid features for evaluation | — |
| **Plugin** | A data source connector package, either built-in or from the marketplace | Connector (informal in docs) |
| **Marketplace Plugin** | A third-party contributed plugin installed from the ToolJet marketplace | — |
| **White Labelling** | Custom branding (logo, text, favicon) applied to a workspace or the entire platform | — |
| **Custom Domain** | A user's own domain pointed at their ToolJet instance | — |
| **SCIM** | System for Cross-domain Identity Management; automated user provisioning (EE feature) | — |
| **SSO** | Single Sign-On; supported providers: OIDC, SAML, LDAP, Google, GitHub. Configured per workspace or at instance level (Instance SSO), workspaces can inherit instance config | — |
| **Personal Access Token (PAT)** | An API token scoped to APP or WORKSPACE for external API access | API key (different — PATs have scoped permissions) |
| **External API** | ToolJet's outward-facing REST API for programmatic access (import/export apps, trigger workflows) | — |

---

## Relationships

- An **Instance** contains one or more **Workspaces**
- A **Workspace** contains **Apps**, **Users**, **Data Sources**, **Folders**, **Workspace Constants**, and **Workspace Secrets**
- A **User** belongs to one or more **Workspaces** via a **Role** (Admin, Builder, or End User) and zero or more **Groups**
- An **App** contains one or more **Pages**, each containing **Components** with **Layouts**
- An **App** has one or more **Versions**; one version may be the current **Release**
- A **Workspace Branch** (Git Sync) spans all **Apps**, **Data Sources**, and **Modules** in a **Workspace**; each branch's working head is a `BRANCH`-type **Version**, and **Drift** vs the remote is detected via meta-hashes
- A **Component** exposes **Exposed Variables** and fires **Events**
- An **Event Handler** links an **Event** to one or more **Actions**
- A **Query** connects an **App** to a **Data Source** and may apply a **Transformation** to results
- A **Global Data Source** is shared across all **Apps** in a **Workspace**; an **App-Level Data Source** belongs to one **App**
- An **Environment** (dev/staging/prod) holds per-environment **Data Source** configurations and **Workspace Constant** values
- A **Workflow** is triggered by a **Workflow Trigger** (manual/schedule/webhook/app/workflow/unknown) and produces a **Workflow Execution** composed of **Workflow Execution Nodes**
- A **Human Node** suspends a **Workflow Execution** (status **Waiting**) and creates an **Approval Request**, resolved by token or by id via the approval API
- A **Plan** determines the **License Terms**, which gate **Features** via **Feature Flags**
- A **Plugin** backs a **Data Source** type; **Marketplace Plugins** extend the built-in set

---

## Flagged Ambiguities

- **"Organization"** is used throughout the backend codebase (`Organization` entity, `organizationId` columns, `organization_users` table) but user-facing docs and UI exclusively say **"Workspace"**. These are the same concept. Use **Workspace** in all new code, docs, and conversation. The code entity name is a legacy artifact.

- **"Widget"** appears as the docs folder name (`docs/docs/widgets/`) but the content inside consistently says **"Components"**. The `widgets` folder name is historical. Use **Component** everywhere.

- **"Editor" / "Viewer"** appear in license code (`editor` count, `NumberOfEditor`, `viewer` count) but user-facing terminology is **Builder** and **End User** respectively. Use the user-facing terms.

- **".env" (Constant Source) vs. "Environment"**: a `.env` constant is a **Workspace Constant** read from a server environment variable (**Constant Source** `env`). An **Environment** is dev/staging/production. A `.env` constant can still carry a value per Environment, but the two words name different things: never call the source "Environment".

- **"Workspace Variable" / "Environment Variable"** appear in legacy docs and some code paths but the current canonical terms are **Workspace Constant** (non-secret) and **Workspace Secret** (encrypted). The variable terminology is deprecated.

- **Plan code IDs vs. user-facing names** diverge: `basic` = **Basic** (the free tier), `flexible` = **Pro**, `business` = **Team**, `enterprise` = **Enterprise** (per `PLAN_DETAILS` in licensing). Product docs defer plan details to tooljet.ai/pricing — verify names there before writing user-facing copy.

- **"Branch"** is now three things: a **Workspace Branch** (workspace-scoped git branch entity), a **branch-head Version** (`versionType: BRANCH`, UUID name, display name from the Workspace Branch), and the plain git branch on the remote. Say which one; never use bare "branch" for an app Version.

- **"Event" vs. "Trigger"** serve different domains: **Event** is a component/UI-level interaction (button click, query success). **Trigger** starts a **Workflow** (manual, schedule, webhook, app, workflow, unknown). Do not use them interchangeably in code or general docs — **except** the workflow executions dashboard UI, which labels the `app` trigger "Event" (per Figma, product-owner call); that one shipped label is a known, accepted exception, not a precedent for reuse elsewhere.

- **"Module"** is heavily overloaded: in the backend it's a NestJS architectural module (`server/src/modules/*`); in the frontend it's a reusable app building block (EE feature, app type `MODULE`). Always qualify which you mean.

- **"Data Source" scope** is often unclear. A **Global Data Source** is workspace-level and shared across apps. An **App-Level Data Source** (code: "local" type) belongs to a single app. The distinction matters for permissions and environment configuration.

- **"Custom Styling" vs. "Custom CSS" vs. "Theme"** are three related but distinct concepts: **Custom Styling** is per-component conditional styles. **Custom CSS** is free-form CSS at app level. **Theme** is a workspace-wide color/font scheme (EE). Don't conflate them.

- **"Seed" vs. "Reference Data"** (ToolJet Database environments — *designed, not yet built*; no code identifiers exist for these yet, so they have no glossary rows above). **Seed** is copying rows between an Internal Table's environments: unrecorded, disposable, and permitted only from a higher-priority Environment to a lower one. **Reference Data** is inserting rows every Environment must hold identically (statuses, tiers, config rows) — a recorded migration step that promotes forward and travels between instances. The two share no properties, so never say "seed" for reference data: doing so leads someone to the row-copy path, and the reference rows then never reach production because nothing recorded them. Disposable per-environment test rows are a third thing again — neither of these, just SQL query mode (`sqlExecution`).
