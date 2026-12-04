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

`server/src/main.ts::bootstrap` creates `AppModule.register`, validates the selected edition, configures Pino logging, global validation/interceptors/exception handling, cookies/compression/body limits, CSRF-origin checks, security headers, URI versioning, static assets, and `WsAdapter`, then listens on `PORT` (default 3000). `GuardValidator.validateJwtGuard` fails startup validation for unguarded feature routes.

`server/src/modules/app/loader.ts::AppModuleLoader.loadModules` initializes configuration, the event emitter, schedules, BullMQ, the main and ToolJet DB TypeORM connections, Redis, request context, logging, optional static frontend serving, Sentry, and optional OpenTelemetry.

## Data stores

| Store | Content | Access path |
|---|---|---|
| Main PostgreSQL | Workspaces, users/sessions, apps/versions, pages/components/layouts/events, data source metadata and encrypted options, queries, permissions, workflow records, audit and configuration metadata. | `server/ormconfig.ts::buildConnectionOptions`; entities in `server/src/entities/`; schema migrations in `server/migrations/schema/`. |
| Main PostgreSQL (agent skills) | `agent_skills` holds the workspace's skills library: named instruction blocks for the workflow Agent node, unique by name per workspace. Agent nodes refer to a skill by name, so renaming or deleting one breaks the nodes that use it (the Skills page warns first). | `server/src/entities/agent_skill.entity.ts`; `/api/agent-skills` in `server/src/modules/workflows/AGENTS.md`. |
| ToolJet DB PostgreSQL | User-created workspace tables and rows, with per-workspace schema/user isolation unless SQL mode is disabled. | Named TypeORM connection from `buildToolJetDbConnectionOptions`; `TooljetDbTableOperationsService`. |
| Main PostgreSQL (agent eval tables) | `agent_eval_suites` and `agent_eval_cases` hold workspace-scoped eval suites and cases for a workflow's Agent node; `agent_eval_runs` and `agent_eval_results` hold each run and its per-case, per-variant results, written by the runner. | `server/src/entities/agent_eval_*.entity.ts`. |
| PostgREST | HTTP data plane over ToolJet DB; not a source of truth itself. | `PostgrestProxyService::{proxy,perform}` signs a database JWT, selects the workspace schema, and forwards requests. |
| Redis | BullMQ queues and shared runtime coordination/cache facilities. | `AppModuleLoader` Bull/Redis configuration; `server/src/modules/workflows/module.ts`. |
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

### 4. Operate on ToolJet Database

`TooljetDbController` exposes guarded table/column/foreign-key/bulk-upload operations. Row operations enter `/tooljet-db/proxy/*` or `PostgrestProxyService.perform`; the service maps opaque table IDs to workspace tables, creates a scoped Postgres JWT/profile header, validates JSONB input, and calls PostgREST. PostgREST performs the SQL against ToolJet DB PostgreSQL and returns representations/count metadata.

Raw SQL and seed-data migrations (`TooljetDbRawSqlMigrationService`) let an authenticated org member run arbitrary SQL against a table's tenant schema; the SQL commit (tenant DB) and the migration-record commit (main DB) are two independent transactions, so a crash between them is a known, currently-undetected gap (main DB's migration row can end up confirmed for tenant-DB SQL that never committed). Environment promote/replay walks these recorded migrations across environments in sequence.

### 5. Queue and execute background work

Nest schedules and BullMQ share Redis configuration from `AppModuleLoader`. Workflow scheduling/execution queues are registered in `server/src/modules/workflows/module.ts`; processors and schedule bootstrap are registered only when `WORKER=true`. `npm run worker:prod` starts the same compiled server entry with that flag.

Agent node eval runs use the `agent-evals` BullMQ queue (`AGENT_EVALS_QUEUE`, `server/src/modules/workflows/constants/index.ts`), worked at concurrency 1 per pod. The API snapshots the Agent node from the suite's editing version, the suite's tool settings, judge and case list (`AgentEvalRunSnapshot`, `server/src/entities/agent_eval_run.entity.ts`) and stores a `queued` run; edges, queries, case contents and stubs are read when the job runs. The worker then runs each case × variant pair of the snapshot's case list (a case deleted since start is skipped and the total lowered) through the Agent node with stub and model overrides, two pairs at a time, writes one result per pair, and computes per-variant totals when the run finishes. Before each pair it re-reads the run status (so a cancel, or the stale-run clear marking it failed, stops it) and records a heartbeat. The non-Cloud deployment also exposes Bull Board under `/jobs`, protected by configured basic authentication. **Boundary:** public workflow contracts are present, but some CE webhook methods throw `Method not implemented`, so full behavior is edition-dependent.

## Authentication and authorization

- JWT session: `server/src/modules/session/`, cookie `tj_auth_token`.
- Feature authorization: module/feature metadata plus CASL in `server/src/modules/app/ability-factory.ts` and `guards/ability.guard.ts`.
- Resource validation: App, Version, Data Source, workspace, public/private, and feature/license guards close to each controller.
- Workflow approval links: `GET /workflow-approvals/:token` and `POST /workflow-approvals/:token/resolve` are authorized by the approval request's token, not a session. `OptionalJwtAuthGuard` (`server/src/modules/session/guards/optional-jwt-auth.guard.ts`) attaches the session user when the JWT is valid and proceeds anonymously otherwise (never 401), so a signed-in approver is identified when the request does not allow token-only resolution.
- Secrets: source options and workspace secrets are decrypted/resolved server-side during query execution.
- Security middleware: CSRF-origin checks for custom domains, body validation/whitelisting, security headers, redacted request logging, parameterized-query rule, and throttling on app query runs.

## External integrations

Built-in plugins under `plugins/packages/` cover SQL/NoSQL databases, REST/GraphQL/OpenAPI/gRPC, object storage, messaging/email, and SaaS services. `PluginsServiceSelector` provides the runtime boundary. Other platform integrations include SMTP/email, Git providers for sync interfaces, S3/GCS/Azure-style storage providers, AI providers, Sentry, OTLP collectors, and PostHog in the frontend. Availability and credentials are environment/configuration dependent. The `mcp` plugin is an outbound MCP client: it reaches builder-supplied remote MCP servers over Streamable HTTP (legacy SSE fallback) with `@modelcontextprotocol/sdk`, and every request goes through `plugins/packages/mcp/lib/fetch.ts::createMcpFetch` (SSRF URL check, SSRF-safe DNS lookup, no redirects, response byte cap).

The workflow Agent node calls AI model providers (OpenAI, Anthropic, Gemini, Mistral, OpenRouter, AWS Bedrock) from the server through the Vercel AI SDK, with the credentials of the AI model data source the node's model query uses. A custom OpenRouter base URL is held to the outbound request (SSRF) rules on every call (`server/src/modules/ssrf/AGENTS.md`); Bedrock calls use only the data source's keys and the region's standard endpoint.

The S3 and GCS plugins return an object's body as UTF-8 text, or as base64 with `BodyEncoding: 'base64'` when its type is binary (or, with no specific type, when its bytes are not valid UTF-8), so binary files survive JSON and can be passed on, for example to an Agent node as a document. A declared binary object over 25 MB is refused; use a signed URL instead (`plugins/packages/common/lib/object-body.ts`).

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
| PostgREST or ToolJet DB schema/data error | `PostgrestProxyService` translates failures to `QueryError`; ToolJet DB exception filters normalize responses. |
| Redis/worker unavailable | Scheduled/queued work cannot progress; queue/worker gauges and Bull Board expose backlog when enabled. |
| Agent eval run stops responding (crashed worker) | A running run with no progress for 15 minutes, or a queued run not picked up for 60 minutes, is marked `failed` ("The run stopped responding") when the next run starts in that workspace, so it cannot block the workspace for ever. |
| Agent eval job restarted (retry or worker restart) | The runner skips case × variant pairs that already have a result (results are inserted once per run, case and variant), so a restart resumes instead of repeating finished pairs. |
| Stale frontend chunks after deployment | `RootRouter.jsx::ChunkErrorBoundary` reloads once, then presents a manual refresh action. |
| Main DB, ToolJet DB, or PostgREST unavailable at boot/runtime | Health/startup or dependent requests fail; Compose/Kubernetes declare these service dependencies. |
| Server/frontend component config drift | Existing saved apps may render incorrectly; repository instructions require synchronized config and migrations for key changes. |
| SSRF allowlist or toggle change not yet applied (EE) | The server publishes the SSRF runtime config in-process and refreshes it every 30 s, so a change can lag by up to 30 s; before the first read it fails closed (protection on, empty allowlist). EE blocks private ranges (10/8, 172.16/12, 192.168/16) by default; CE keeps env-var behaviour; Cloud ignores the env vars and always blocks private ranges (`server/src/modules/ssrf/AGENTS.md`). |
| Remote MCP server unreachable, rejects credentials, or drops a tool | The query fails with one message per case (`plugins/packages/mcp/lib/errors.ts::toQueryError`); a removed tool asks the builder to refresh the saved tool. |
| PAT write fails app validation | Enforced source (`pat`) gets 400 `APP_VALIDATION_FAILED` with `issues`+`warnings`; every other source saves and receives `validationWarnings` in the body and the `x-tooljet-validation-warnings` header (`server/src/modules/app-validation/`). |

## Inferences

- **Inference:** The architecture favors a modular monolith for control-plane/API behavior, with connector execution and background workers as extension/execution boundaries rather than independently deployed feature services.
- **Inference:** App Version is the consistency boundary for editor/viewer behavior; environment-specific source options are deliberately resolved late so the same app definition can move between environments.

### Query cache deletion cleanup

EE/Cloud data-query module registration adds a BullMQ cleanup queue only on the main worker import (`WORKER=true`).
The worker periodically scans cache tracking in cursor batches and compares query IDs with the database before clearing
orphaned cache entries. This covers cascading deletions without cache I/O on delete requests. Jobs have bounded concurrency,
rate limiting and retries; later sweeps recover interruptions. With no worker, cleanup depends on expiry and subsequent
cache activity. A zero cache budget pauses the sweep. Registration and invariants: `server/src/modules/data-queries/module.ts`
and `server/src/modules/data-queries/AGENTS.md`.
