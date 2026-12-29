# ToolJet public architecture map

## Scope

This map covers the public repository and Community Edition paths. It does not inspect private code in `frontend/ee` or `server/ee`. Where public base classes are extended by other editions, the boundary is stated rather than inferred.

## System summary

ToolJet is a JavaScript/TypeScript monorepo. A React/Webpack frontend provides the administrative dashboard, App-Builder, ToolJet Database UI, and an isolated released-app viewer bundle. A NestJS server exposes REST and WebSocket endpoints, enforces authentication and CASL permissions, persists platform metadata with TypeORM/PostgreSQL, executes connector queries, and coordinates scheduled/background work through Redis and BullMQ. ToolJet Database uses a second PostgreSQL connection and PostgREST for workspace-scoped row operations.

```mermaid
graph LR
  B[Browser] --> F[React frontend]
  F -->|REST / WebSocket| N[NestJS server]
  N --> M[(Main PostgreSQL)]
  N --> T[(ToolJet DB PostgreSQL)]
  N --> P[PostgREST]
  P --> T
  N --> R[(Redis / BullMQ)]
  W[Worker process] --> R
  W --> M
  B -->|long-lived POST, text/event-stream| N
  N --> PL[Connector plugins]
  PL --> X[External databases, APIs and SaaS]
  N --> O[SMTP / object storage / Git providers]
```

## Repository and runtime components

| Path/component | Responsibility and entry point |
|---|---|
| `frontend/src/index.jsx` | Browser bootstrap and Sentry-wrapped React root. |
| `frontend/src/RootRouter.jsx::RootRouter` | Root bundle split: `/applications/*` and `/embed-apps/*` load `ViewerApp`; other routes load the main app. |
| `frontend/src/App/App.jsx::AppComponent` | Dashboard/editor/settings router and instance/workspace initialization. |
| `frontend/src/AppBuilder/` | Zustand-based visual editor and viewer runtime: canvas, component rendering, expression resolution, events, actions, and query state. |
| `frontend/src/ViewerApp.jsx` | Lightweight released/embedded-app router and app-scoped authentication routes. |
| `server/src/main.ts::bootstrap` | Nest application bootstrap, middleware, `/api` prefix, validation, security headers, observability, and HTTP/WebSocket listener. |
| `server/src/modules/app/module.ts::AppModule.register` | Composes platform infrastructure and approximately 50 feature modules. |
| `server/src/modules/app/sub-module.ts::SubModule` | Dynamically selects the CE or edition-specific provider tree and caches DynamicModules. |
| `server/src/modules/apps/` | App aggregate, versions/pages/components/events, release, viewer hydration, and import/export. |
| `server/src/modules/data-sources/` + `data-queries/` | Connector configuration, environment-scoped credentials, template resolution, query execution, throttling, and result status. |
| `plugins/packages/` | Built-in connector implementations for databases, APIs, storage, email, and SaaS systems. |
| `marketplace/plugins/` | Installable third-party connector workspaces. See `marketplace/AGENTS.md`. |
| `server/src/modules/tooljet-db/` | Built-in database schema operations and authenticated PostgREST proxy. |
| `server/src/modules/workflows/` | Workflow models, schedules, queues, execution records, and edition-extension points. Some CE controller methods are stubs. |
| `docker/`, `deploy/` | Development/production images and Docker, Kubernetes, Helm, OpenShift deployment definitions. |

## Boot and request processing

`server/src/main.ts::bootstrap` creates `AppModule.register`, validates the selected edition, configures Pino logging, global validation/interceptors/exception handling, cookies/compression/body limits, CSRF-origin checks, security headers, URI versioning, static assets, and `WsAdapter`, then listens on `PORT` (default 3000). `GuardValidator.validateJwtGuard` fails startup validation for unguarded feature routes. Selected mutating endpoints (e.g. branch/version create) additionally opt into a per-route, Redis-backed `Idempotency-Key` interceptor (`server/src/modules/idempotency/`) so a retried request replays the original response instead of re-running the handler.

`server/src/modules/app/loader.ts::AppModuleLoader.loadModules` initializes configuration, the event emitter, schedules, BullMQ, the main and ToolJet DB TypeORM connections, Redis, request context, logging, optional static frontend serving, Sentry, and optional OpenTelemetry.

## Data stores

| Store | Content | Access path |
|---|---|---|
| Main PostgreSQL | Workspaces, users/sessions, apps/versions, pages/components/layouts/events, data source metadata and encrypted options, queries, permissions, workflow records, audit and configuration metadata. | `server/ormconfig.ts::buildConnectionOptions`; entities in `server/src/entities/`; schema migrations in `server/migrations/schema/`. |
| ToolJet DB PostgreSQL | User-created workspace tables and rows, with per-workspace schema/user isolation unless SQL mode is disabled. | Named TypeORM connection from `buildToolJetDbConnectionOptions`; `TooljetDbTableOperationsService`. |
| PostgREST | HTTP data plane over ToolJet DB; not a source of truth itself. | `PostgrestProxyService::{proxy,perform}` signs a database JWT, selects the workspace schema, and forwards requests. |
| Redis | BullMQ queues and shared runtime coordination/cache facilities. | `AppModuleLoader` Bull/Redis configuration; `server/src/modules/workflows/module.ts`. |
| Usage analytics rollups (main PostgreSQL) | `app_usage_daily` (one row per app, user and UTC day; partitioned by month, 13-month retention; 60 days for workspaces without the licence), `app_user_first_seen`, `workspace_user_first_seen`. No raw event table. | Written only by the EE `app-usage-analytics` queue worker; read by `/api/analytics/*`. Migration `server/migrations/1794700000000-CreateAppUsageAnalyticsTables.ts`. |
| Files/object storage | Uploaded assets/files through configurable storage providers. | `server/src/modules/files/`; deployment environment configuration. |

Migrations are split by phase: `server/migrations/schema/` (additive schema), `server/migrations/data/` (row changes), `server/migrations/cleanup/` (drops and tightenings a release later). How they run: `server/docs/MIGRATION_FLOW.md`.

## End-to-end flows

### 1. Authentication and workspace authorization

```mermaid
sequenceDiagram
  Browser->>AuthController: POST /api/authenticate
  AuthController->>AuthService: login(...)
  AuthService->>SessionUtilService: generateLoginResultPayload(...)
  SessionUtilService-->>Browser: tj_auth_token cookie + session/permissions
  Browser->>AuthController: GET /api/authorize
  AuthController-->>Browser: active workspace context
```

`AuthController` supports global, super-admin, and workspace login. `SessionUtilService` signs the JWT cookie and builds the user/workspace permission payload. Subsequent controllers combine `JwtAuthGuard`, resource validation guards, and an `AbilityGuard`. Google/GitHub OAuth have CE implementations; OIDC/SAML/LDAP services are public stubs with private edition implementations (`server/src/modules/auth/AGENTS.md`).

### 2. Author, release, and render an app

1. `frontend/src/HomePage/HomePage.jsx::createApp` calls `frontend/src/_services/apps.service.js` and `AppsController.create`.
2. `AppsService.create` wraps creation in `dbTransactionWrap`; `AppsUtilService.create` writes the App, initial Version, environment association, and default metadata.
3. App-Builder operations persist pages, components, layouts, events, and queries under an App Version through `server/src/modules/apps/services/` and `server/src/modules/versions/`.
4. `AppsController.releaseVersion` calls `AppsService.release`, which validates environment/version constraints and sets the released version.
5. `RootRouter` loads the isolated `ViewerApp` bundle for `/applications/:slug`. Access guards resolve public/private access; `useAppData` hydrates the released definition; `Viewer` renders `AppCanvas`.

### 3. Execute a connector query

1. Builder or viewer calls `DataQueriesController.runQueryOnBuilder` or `runQuery`.
2. Guards validate the App, Version, Data Source, ability, public/private access, and per-app throttle.
3. `DataQueriesService.runAndGetResult` delegates to `DataQueriesUtilService.runQuery`.
4. `AppEnvironmentUtilService.getOptions` selects environment- and branch-specific source options.
5. `parseSourceOptions` decrypts credentials; `parseQueryOptions` resolves constants, secrets, and server globals.
6. `PluginsServiceSelector.getService` chooses ToolJet DB, REST API, workflow, or a built-in/marketplace connector and executes it with a timeout.
7. The result becomes `queries.<name>.data` in frontend state; dependency resolution updates bound components and query success/failure events run. Starting a run only sets `isLoading`; the previous result stays until the run settles (`queryPanelSlice.runQuery`; see `frontend/AGENTS.md` § Events and queries).

Library queries (kind `library`) take a variant of this path: the browser resolves the consumer's `inputs` and calls `POST /data-queries/:id/run-library` with the consumer query id; `DataQueriesService.runLibraryQuery` loads the library query version the consumer pins (a saved `library_query_versions` snapshot, or the exact live `library_query_drafts` UUID for Development testing; saved storage is resolved first), resolves `{{input.x}}` in isolated-vm (a `.run({ ... })` call overrides inputs by name; library queries have no parameters and cannot call other library queries), and runs it through the same `runAndGetResult` pipeline under the consumer's authorization and the run's **environment credentials** (the app's for end users; builders use the EE editor route `POST /data-queries/:id/versions/:versionId/run-library/:environmentId` with the selected environment and its access guard; the pinned version's environment is only a gate). A pin whose library query or version is not in the workspace (kept by import, git pull or deletion) fails here with 404. Standalone workspace routes (`server/ee/query-library/controller.ts`, CE declares no routes) use `QueryLibraryAccessGuard` to exclude end users and scope query/folder lookups by workspace; Add to query library and library imports apply the same any-builder rule. Editor runs enforce effective source usability and workspace `MODULES.APP.environmentAccess` without an app id; environment ownership is always validated, including admin/superadmin and licence-off permission bypasses. Draft overrides preview without persistence; saved versions reject overrides. Per-query lifecycle (`query-library/lifecycle.service.ts`): independent named draft (`library_query_drafts`; identity in `library_queries`, folders in `library_query_folders`, no app or app version) → UUID-preserving immutable saved version (`library_query_versions`, starts in Development) → promote → release (`library_query_states.released_version_id`). App release (`AppsUtilService.checkLibraryQueriesReleasedInApp`) requires each direct pin to equal the query's Released version; app/module/workflow promote (`checkLibraryQueriesPromotableToEnvironment`, called from EE versions and external-apis services) requires pinned versions to have reached the target environment. `GET /apps/:id/versions/:versionId/library-pins` returns `{ pins }` with `releasedVersion` and `pinnedEnvironment`. RunJS library queries instead fetch their code from `library-definition` and run in the browser (`frontend/src/AppBuilder/_utils/libraryQuery.js`). In a workflow the runner plays the browser's role: `WorkflowExecutionsService.executeLibraryQuery` (EE) resolves a Query Library node's inputs against workflow state, calls `runLibraryQuery` without a query-permission mode (like other workflow nodes), refuses RunJS targets and applies the transformation server-side with `runLibraryCode` (own isolate per run). **Add to query library** (`POST /data-queries/:id/versions/:versionId/add-to-library`, `DataQueriesService.addToLibrary`) copies an app or workflow query into the workspace library, saves `v1` in Development (nothing Released) and rewrites the app query row to a consumer in one transaction; `assertLibraryConsumerOptions` makes later saves of non-library options on that row fail.

#### Live (streaming) queries

The browser opens one `POST /api/data-queries/:id/stream` (viewer) or `.../:id/versions/:versionId/stream/:environmentId` (editor) per live query; the response is a long-lived `text/event-stream` held by the web pod that received it (`server/src/modules/data-queries/streams/`; client `frontend/src/AppBuilder/_utils/queryStreamClient.js`). Guards, feature keys, environment options and credential resolution are those of a run. Per-pod in-memory limits apply (`QUERY_STREAM_*`); no Redis or worker is involved. The plugin's `subscribe()` connects from that pod straight to the source: Kafka uses one consumer per open stream, assigns partitions and seeks, joins no consumer group and commits no offsets (`plugins/packages/kafka/lib/subscribe.ts`). The browser holds the last offsets and sends them as `resumeFrom` when it reconnects (network error, 5xx, `max_duration` except for editor previews, `server_shutdown`, retryable error), so reconnects can land on any pod. The editor route saves the authored options it receives; the client sends them on the first accepted connect only.

### 4. Operate on ToolJet Database

`TooljetDbController` exposes guarded table/column/foreign-key/bulk-upload operations. Row operations enter `/tooljet-db/proxy/*` or `PostgrestProxyService.perform`; the service maps opaque table IDs to workspace tables, creates a scoped Postgres JWT/profile header, validates JSONB input, and calls PostgREST. PostgREST performs the SQL against ToolJet DB PostgreSQL and returns representations/count metadata.

Raw SQL and seed-data migrations (`TooljetDbRawSqlMigrationService`) let an authenticated org member run arbitrary SQL against a table's tenant schema; the SQL commit (tenant DB) and the migration-record commit (main DB) are two independent transactions, so a crash between them is a known, currently-undetected gap (main DB's migration row can end up confirmed for tenant-DB SQL that never committed). Environment promote/replay walks these recorded migrations across environments in sequence.

### 5. Queue and execute background work

Nest schedules and BullMQ share Redis configuration from `AppModuleLoader`. Workflow scheduling/execution queues are registered in `server/src/modules/workflows/module.ts`; processors and schedule bootstrap are registered only when `WORKER=true`. `npm run worker:prod` starts the same compiled server entry with that flag. The non-Cloud deployment also exposes Bull Board under `/jobs`, protected by configured basic authentication. Usage analytics (EE/Cloud) uses the same pattern: `AppsService.validateReleasedApp` emits an in-process `app-usage.app-opened` event, a listener adds it to the `app-usage-analytics` BullMQ queue without awaiting, and the `WORKER=true` processor batches jobs (5 s or 500) into one upsert transaction; a daily, advisory-locked cron keeps monthly partitions ahead (`server/src/modules/app-usage-analytics/AGENTS.md`). **Boundary:** public workflow contracts are present, but some CE webhook methods throw `Method not implemented`, so full behavior is edition-dependent.

On EE/Cloud, app-version creates and branch creates always run through BullMQ: the `app-version` queue (`server/src/modules/versions/constants/index.ts`; the worker processor ships with the enterprise edition) and the existing `git-sync-queue` (`server/src/modules/workspace-branches/constants/index.ts`). The request validates and returns an enqueue ack; completion arrives as a live notification, which the frontend uses to switch the user onto the new branch or version.

## Authentication and authorization

- JWT session: `server/src/modules/session/`, cookie `tj_auth_token`.
- Feature authorization: module/feature metadata plus CASL in `server/src/modules/app/ability-factory.ts` and `guards/ability.guard.ts`.
- Resource validation: App, Version, Data Source, workspace, public/private, and feature/license guards close to each controller.
- Workflow approval links: `GET /workflow-approvals/:token` and `POST /workflow-approvals/:token/resolve` are authorized by the approval request's token, not a session. `OptionalJwtAuthGuard` (`server/src/modules/session/guards/optional-jwt-auth.guard.ts`) attaches the session user when the JWT is valid and proceeds anonymously otherwise (never 401), so a signed-in approver is identified when the request does not allow token-only resolution.
- Secrets: source options and workspace secrets are decrypted/resolved server-side during query execution.
- Security middleware: CSRF-origin checks for custom domains, body validation/whitelisting, security headers, redacted request logging, parameterized-query rule, and throttling on app query runs.

## External integrations

Built-in plugins under `plugins/packages/` cover SQL/NoSQL databases, REST/GraphQL/OpenAPI/gRPC, object storage, messaging/email, and SaaS services. `PluginsServiceSelector` provides the runtime boundary. Other platform integrations include SMTP/email, Git providers for sync interfaces, S3/GCS/Azure-style storage providers, AI providers, Sentry, OTLP collectors, and PostHog in the frontend. Availability and credentials are environment/configuration dependent.

## Deployment and observability

- Development Compose runs frontend, server, plugin watcher, PostgreSQL, Redis, and PostgREST (`docker-compose.yaml`).
- Local development without Compose runs through the dev toolkit `tools/tj/bin/tj` (`tools/tj/README.md`). It needs PostgreSQL and Redis running.
  - Per-branch worktrees each get their own DBs (`tooljet_<slug>_<hash>[_test]`) and their own free ports.
  - Server and frontend run as background processes and are health-checked through `/api/health`.
- Production assets support CE images plus Docker Compose, Kubernetes, Helm, and OpenShift (`docker/`; `deploy/`). Nest can serve `frontend/build` or run with `SERVE_CLIENT=false`.
- `/health` and `/api/health` are prefix-exempt health endpoints (`AppController.healthCheck`).
- Pino supplies structured/redacted HTTP logs and transaction IDs (`AppModuleLoader`).
- Optional Prometheus-format metrics use `ENABLE_METRICS`; optional Sentry uses `APM_VENDOR=sentry`. Public OTLP instrumentation is configured through `ENABLE_OTEL` and `server/src/otel/tracing.ts`, while `server/src/helpers/bootstrap.helper.ts::initializeOtel` currently limits initialization to EE/Cloud editions.
- Recent history shows active work in viewer isolation, deployment certificates, connector validation, migrations, and agent context. Architecture claims should be revalidated as `main` evolves.

## Tests and fixtures

- Backend Jest unit/e2e tests mirror modules under `server/test/modules/`, with database transaction/savepoint isolation documented in `server/docs/testing.md`.
- Frontend Jest/Testing Library tests live beside source; Storybook supports UI components (`frontend/.storybook/`).
- Cypress end-to-end suites, fixtures, and plugin tests live in `cypress-tests/cypress/`.
- Connector packages have Jest tests under `plugins/`; CI definitions are in `.github/workflows/`.

## Expected failure modes

| Failure | Handling/evidence |
|---|---|
| Database migration on upgrade (many pods; `MIGRATION_MODE=blocking\|async`) | Advisory locks serialise pods. In async mode the upgrade gate answers API writes with 503 while a migration runs and after a failed run; blocking mode has no gate. Async mode applies schema migrations before boot, data migrations in the background, and cleanup migrations after writes reopen. `server/docs/MIGRATION_FLOW.md` (Many pods, one migration; Upgrade gate; Async mode; Failure modes). |
| Invalid/expired session or insufficient permission | Guards return authorization errors before service execution. |
| Public/private or unreleased app mismatch | App access guards and release validation prevent hydration. |
| Query timeout, connector error, OAuth refresh requirement, or throttling | Data query services return structured failed/`needs_oauth` states; throttler limits per-app runs. |
| Live query: broker unreachable, authentication fails, advertised broker refused or topic missing when the stream opens | `error` frame, not retryable, and no `open` frame before it (`open` waits for `SubscribeContext.ready()`, sent after partitions are assigned); `onDataQueryFailure`, never a success first (`kafka/lib/subscribe.ts`, `streams/sse-pump.ts`). |
| Live query: broker outage mid-stream | The stream stays open and silent while librdkafka retries, until the brokers return or max duration (`kafka/lib/rdkafka-adapter.ts`). |
| Live query: authentication or topic authorization lost mid-stream | `error` frame, not retryable (`AUTHORIZATION_FAILED`); the client stops. A consumer in a bad state is a retryable `SOURCE_ERROR`; the reconnect backoff only starts over after a `messages` frame or 30 s open. |
| Live query: Kafka OAuth token refresh refused or timed out mid-stream | The client keeps the current token and retries (`handleClientErrors`, `kafka/lib/rdkafka-adapter.ts`; the token request is bounded by `KAFKA_OAUTH_TOKEN_TIMEOUT_MS`); once the token expires the broker refuses it and the stream ends as above. The frame's `description` carries the token endpoint's reason. |
| Live query: pod restart or deploy | `end server_shutdown`; the client reconnects (backoff up to 30 s) and resumes from its offsets, capped by `QUERY_STREAM_MAX_INITIAL_MESSAGES` per partition. |
| Live query: topic deleted | `end source_closed`; no reconnect. |
| Live query: busy topic or slow client | Messages beyond the per-stream rate, or while the response holds more than `QUERY_STREAM_MAX_WRITE_BUFFER_BYTES` unsent, are dropped and counted (`droppedCount`). |
| Live query: access revoked while open | Takes effect at the next reconnect, at most `QUERY_STREAM_MAX_DURATION_MS` later. |
| Live query: over a stream limit | 429 `STREAM_LIMIT`; the client does not retry. |
| PostgREST or ToolJet DB schema/data error | `PostgrestProxyService` translates failures to `QueryError`; ToolJet DB exception filters normalize responses. |
| Redis/worker unavailable | Scheduled/queued work cannot progress; queue/worker gauges and Bull Board expose backlog when enabled. |
| Stale frontend chunks after deployment | `RootRouter.jsx::ChunkErrorBoundary` reloads once, then presents a manual refresh action. |
| Main DB, ToolJet DB, or PostgREST unavailable at boot/runtime | Health/startup or dependent requests fail; Compose/Kubernetes declare these service dependencies. |
| Server/frontend component config drift | Existing saved apps may render incorrectly; repository instructions require synchronized config and migrations for key changes. |
| SSRF allowlist or toggle change not yet applied (EE) | The server publishes the SSRF runtime config in-process and refreshes it every 30 s, so a change can lag by up to 30 s; before the first read it fails closed (protection on, empty allowlist). EE blocks private ranges (10/8, 172.16/12, 192.168/16) by default; CE keeps env-var behaviour; Cloud ignores the env vars and always blocks private ranges (`server/src/modules/ssrf/AGENTS.md`). |
| PAT write fails app validation | Enforced source (`pat`) gets 400 `APP_VALIDATION_FAILED` with `issues`+`warnings`; every other source saves and receives `validationWarnings` in the body and the `x-tooljet-validation-warnings` header (`server/src/modules/app-validation/`). |

## Inferences

- **Inference:** The architecture favors a modular monolith for control-plane/API behavior, with connector execution and background workers as extension/execution boundaries rather than independently deployed feature services.
- **Inference:** App Version is the consistency boundary for editor/viewer behavior; environment-specific source options are deliberately resolved late so the same app definition can move between environments.

Query Library and Modules share `VersionLifecycleContext` and the existing lifecycle renderers. `useLibraryVersionLifecycle` adapts workspace query actions; `useAppVersionLifecycle` retains app/module permissions and Git actions. Library capabilities disable Git, and library actions never call app services. Consumer references require both `libraryQueryId` and `libraryQueryVersionId`; standalone runs require exactly one `draftId` or `libraryVersionId`. Names never determine reference type. Parent query locks serialize snapshot writes, imports, consumer pin writes and authoritative dependency deletion checks. Consumer authorization and environment credentials remain unchanged.

### Query Library entitlement boundary

Query Library has an independent effective `queryLibraryEnabled` flag (`LICENSE_FIELD.QUERY_LIBRARY`), separate from Modules. Valid effective licenses omitting the entire `queryLibrary` object receive access automatically; present terms require `enabled === true`. Invalid/expired/missing licenses use disabled basic terms. CE feature operations remain unavailable. Management, consumer execution and consumer writes that set or change a library reference enforce access without removing stored definitions or pins. Like Modules, the licence never blocks moving an app: export, import and git pull of apps that reference the library keep working (definitions are bundled/created only when licensed; references are kept as-is), and edits that keep a reference need no licence. Consumer requests use the app workspace; ordinary queries remain available.

Public contracts: `server/src/modules/licensing/configs/LicenseBase.ts`, `server/src/modules/query-library/module.ts`, `server/src/modules/data-queries/service.ts`, `server/src/modules/apps/services/app-import-export.service.ts`. Frontend facades and inert state use existing edition registries; discovery/local execution require explicit effective access, and the editor fetches workspace access before management content. `server/src/modules/apps/app-data-revision.ts` includes effective Query Library access in released-viewer revision inputs.

### Query cache deletion cleanup

EE/Cloud data-query module registration adds a BullMQ cleanup queue only on the main worker import (`WORKER=true`).
The worker periodically scans cache tracking in cursor batches and compares query IDs with the database before clearing
orphaned cache entries. This covers cascading deletions without cache I/O on delete requests. Jobs have bounded concurrency,
rate limiting and retries; later sweeps recover interruptions. With no worker, cleanup depends on expiry and subsequent
cache activity. A zero cache budget pauses the sweep. Registration and invariants: `server/src/modules/data-queries/module.ts`
and `server/src/modules/data-queries/AGENTS.md`.
