# data-queries module

Owns the **Query** concept: a named, parameterized operation against a Data Source, belonging to an
App Version (`data_queries.app_version_id`). Handles Query CRUD and server-side execution — resolving
the right plugin, per-Environment credentials, and `{{ }}` templates before invoking the connector.

## Domain terms

- **Query** — connects an App to a Data Source; options hold the operation definition (glossary: /UBIQUITOUS_LANGUAGE.md)
- **Transformation** — JS/Python transform applied to query results *on the frontend*; not handled in this module
- **Run JavaScript / Run Python** — special query types against static data source kinds `runjs`/`runpy`
  (`DefaultDataSourceKinds` in `@modules/data-sources/constants`). Executed in the browser for apps;
  server-side only for workflows (see `ee/data-queries/guards/create-workflow-query.guards.ts`)

## Key files

| File | Role |
|---|---|
| `module.ts` | `register()` per SubModule pattern; per-(user, app) run throttling via `ThrottlerModule` (`DATA_QUERY_RUN_TTL`/`DATA_QUERY_RUN_LIMIT`, default 50/s, single-pod counters); exports `DataQueriesUtilService` |
| `controller.ts` | CRUD + `POST :id/versions/:versionId/run/:environmentId` (RUN_EDITOR), `POST :id/run` (RUN_VIEWER, `QueryAuthGuard` allows unauthenticated on public apps + `AppScopedThrottlerGuard`), preview, list-tables, change data source |
| `service.ts` | CRUD orchestration; `runQueryOnBuilder`/`runQueryForApp`/`preview` → `runAndGetResult` (wraps `QueryError` into `{status: 'failed'}`); `before/afterQuery*` hooks are CE no-ops for EE App History |
| `util.service.ts` | `runQuery` core: env option resolution, `parseQueryOptions` template resolution (`{{constants.}}`/`{{secrets.}}`/`{{globals.server.}}` via `resolveConstants`), OAuth refresh + `needs_oauth` flow, `query_timeout` abort, REST cookie/XFF forwarding, audit-log locals |
| `repository.ts` | `getAll`, `getAllWithPermissions`, `getOneById`, `getQueriesByVersionId`, `createOne`, `deleteDataQueryEvents`, `findPublicParentAppForModuleQuery` |
| `ability/app/`, `ability/data-source/` | two CASL guard factories: app-scoped (incl. workflow variant) and global-data-source-scoped |
| `guards/` | `query-auth.guard.ts` (public-app-aware JWT), `validate-query-app.guard.ts`, `validate-query-source.guard.ts` |
| `streams/controller.ts` | `QueryStreamController`: `POST :id/versions/:versionId/stream/:environmentId` (RUN_EDITOR) and `POST :id/stream` (RUN_VIEWER), same guards and feature keys as the two run routes. Loaded through `getProviders`, so each edition serves its own controller; keep its guards equal to that edition's run routes |
| `streams/query-stream.service.ts` | `QueryStreamService`: one plugin `subscribe()` per open response; admission, SSE headers, abort on disconnect/max duration/shutdown, audit |
| `streams/sse-pump.ts` | `SsePump`: SSE frames (`open`, `messages`, `error`, `end`), batching, per-stream rate limit and slow-client backpressure (drop and count), value truncation, heartbeat, max-duration timer |
| `streams/admission.ts` | `StreamAdmission`: open-stream counters per pod, workspace and principal (user id, or `ip:<address>`) |
| `streams/limits.ts` | `readQueryStreamLimits`: every `QUERY_STREAM_*` variable and default (`.env.example`); `parsePositiveInt` |
| `services/status.service.ts` | `DataQueryStatus` — timing/status metadata attached to results and audit logs |

## Execution flow (runQuery)

Steps 1-2 live in `resolveQueryExecution` (also used by streaming queries); editor-run option write-back lives in
`DataQueriesService.applyAuthoredRunOptions`. `assertQueryAccess` is the query-permission hook: a CE no-op; the EE
override holds EE-only pre-run access checks.

1. `AppEnvironmentUtilService.getOptions(dataSourceId, orgId, envId, branchId)` — picks the
   Environment-specific `data_source_options` row; `branchId` comes from `dataQuery.appVersion`
   (lazy-loaded), making credential resolution git-branch-aware.
2. `fetchServiceAndParsedParams` — `DataSourcesUtilService.parseSourceOptions` (decrypt credentials,
   resolve constants) + `parseQueryOptions` + `PluginsServiceSelector.getService(pluginId, kind)`
   (`@modules/data-sources/services/plugin-selector.service.ts`): `tooljetdb` →
   `TooljetDbDataOperationsService`; `pluginId` set → marketplace plugin eval'd from DB `indexFile`
   in a `vm` context (cached); else built-in `new allPlugins[kind]()` from `@tooljet/plugins/dist/server`.
3. `service.run(sourceOptions, parsedQueryOptions, '${dataSourceId}-${environmentId}', updatedAt, ctx)` —
   the third arg is the plugin connection-cache key; env-scoped so environments never share connections.

## Execution flow (stream)

A query streams when its plugin has `subscribe()` (`isStreamingService`); the frontend decides from
`streamingOperations` in the plugin's `operations.json`. Kafka (`plugins/packages/kafka`) is the only one so far.

1. Guards as for a run (controller), then `QueryStreamService.stream`: 403 if `QUERY_STREAM_ENABLED=false`; editor
   route writes back options (`applyAuthoredRunOptions`).
2. `assertQueryAccess`; any refusal becomes 403, never 401.
3. `resolveQueryExecution`; 400 if the plugin does not stream (Query Library consumer queries included), and for
   multi-auth sources on public apps.
4. `StreamAdmission.tryAcquire`; over a limit, 429 `{statusCode, code: 'STREAM_LIMIT', limit: 'user'|'workspace'|'pod', message, ...}`.
5. SSE headers and timers (heartbeat, max duration), then `plugin.subscribe(sourceOptions, queryOptions, id,
   updatedAt, {user?, app?, signal, limits: {maxInitialMessages}, resumeFrom?, emit, reportDropped, ready})`. The
   `open { maxBufferSize }` frame is sent only when the plugin calls `ready()` (Kafka: after partitions are
   assigned), or with its first `emit`/`reportDropped`; the app fires `onDataQuerySuccess` on it. `subscribe()`
   resolves, never rejects, once `signal` has aborted. A normal return ends with `end {reason: 'source_closed'}`; a
   throw sends `error {code, message, description?, retryable}`: code and retryable from `QueryError.data`, the
   description as a failed run returns it (before `open` if the source never connected).
6. Response `close`, max duration (`end max_duration`) or `beforeApplicationShutdown` (`end server_shutdown`) abort
   the signal and release the slot.

## Query libraries

**Query Library** identities belong directly to a workspace in `library_queries`; independent editable snapshots live in `library_query_drafts`, and saved snapshots in `library_query_versions`; no backing app or app version is involved. Lifecycle routes and the service live in `query-library/`. Apps use its queries as **Library Queries**: kind `library`, options `{ libraryQueryId, libraryQueryVersionId, libraryKind, inputs }`; `libraryQueryVersionId` is a UUID of a named draft or saved version. Only a reference being set or changed is checked; a carried one (import, git pull, version create, edits of other fields) may point at a query this workspace lacks (rules: `../query-library/AGENTS.md`). Helpers in `library/`: `library-lifecycle.util.ts` (pure rules); `query-library/lifecycle.service.ts` (transactions), `library-query.util.ts`, `library-export.util.ts`, `add-to-library.util.ts`; migration `1792600000000-AddLibraryQueryLifecycle`.

- **Where the EE library code lives.** The EE `DataQueriesService` (`addToLibrary`, `runLibraryQuery`, `getLibraryDefinition`) and EE `AppImportExportService` (`collectLibraryQueriesForExport`, `assertImportAccess`, `importLibraryQueries`) only hand off to `ee/query-library/consumer.service.ts` (`LibraryConsumerService`) and `ee/query-library/import-export.service.ts` (`LibraryImportExportService`). `QueryLibraryModule` registers and exports both on EE/Cloud only. The data-queries service keeps the app-history wrap around add-to-library and passes its own `runAndGetResult` into a library run.
- **Standalone lifecycle/editor.** `query-library/` owns workspace drafts, immutable versions, catalog, usage and editor runs under `/query-library/*` (EE/Cloud only). It never needs a backing app/version. See `../query-library/AGENTS.md`.
- **Run path** (`runLibraryQuery`/`loadLibraryTarget`): routes `run-library` and `library-definition` take the **consumer** query id and nothing else (no `libraryQueryId`); auth and public access come from the consumer app; mode is `'view'` for app consumers, while a workflow node (`caller: 'workflow'`) runs without a mode like every other workflow node, so query-level permissions are not checked. End users run in the app's environment; the builder's editor route (EE, `:id/versions/:versionId/run-library/:environmentId`) runs in the selected environment behind `ValidateEnvironmentAccessGuard`. That guard lets module queries through, so for a module consumer `LibraryConsumerService.assertModuleEditorRunAccess` applies the library page's rule itself: no end users, and a non-admin runs only in environments their app permissions allow (when multi-environment is licensed). All three routes are rate limited like `:id/run`. Library target and data source lookups are workspace-scoped; foreign or missing targets return 404 `LIBRARY_QUERY_MISSING`/`LIBRARY_VERSION_MISSING`. Consumer identity and app-version metadata stay intact, while `DataQueryExecutionOptions.library` forces default-branch source options. It resolves the exact UUID from saved storage first, then live drafts, scoped to the query; a version of another query is 404. The pinned version's environment is only a promote/release gate for consumers: run time uses the run's environment credentials (see above). The standalone library run route (`ValidateLibraryEnvironmentAccessGuard`) is stricter: with multi-environment licensed, a saved version runs only in its own environment or an earlier one, like drafts only in Development. No library-to-library calls: library RunJS scope is `moment, _, axios, constants, globals, input, timers` (no `queries`, no siblings, no depth cap, no `components`/`variables`). `inputs` merge over the library defaults; library queries have no `parameters`. Python transformations are refused. The result carries `libraryTransformation` and `libraryScope: { input }` (unresolved `{{constants.x}}`/`{{secrets.x}}` default text), so the browser never gets a resolved secret; `runLibraryQuery` strips `metadata.request`/`queryDefinition`. The catalog never exposes query text or URLs.
- **Workflow consumers** (EE `WorkflowExecutionsService.executeLibraryQuery`, the `library` case of `executeQueryNode`): the runner plays the browser's role. It resolves the node's `inputs` against workflow state (a blank binding is left out so the library default applies), calls `runLibraryQuery(..., 'workflow')`, turns `LIBRARY_QUERY_IS_CLIENT_SIDE` into a node error (RunJS Library Queries can't run in a workflow yet) and applies `libraryTransformation` on the server with `runLibraryCode` (own isolate per run, `WORKFLOW_JS_TIMEOUT_MS`/`WORKFLOW_JS_MEMORY_LIMIT_MB`, defaults 100 ms / 20 MB; no `axios`, timers or `await`). Preview uses the same path and runs as the caller. An execution with no `executingUserId` (webhook, API call without `userId`) runs the library query with no user and `globals.currentUser = {}`: the runner's user lookup returns an arbitrary row there (`libraryRunUser`).
- Constants and secrets resolve only inside library DEFAULTS (`resolveLibraryServerReferences`, consumer's environment), never in caller-supplied values.
- **Consumer gates** (apps `util.service.ts`): `release` and the external API auto-deploy (`server/ee/external-apis/service.ts`, which sets the current version) run `checkLibraryQueriesReleasedInApp` (each direct pin ID must equal that query's Released version ID; storage status identifies draft pins regardless of names); `checkLibraryQueriesPromotableToEnvironment` blocks promote when a pinned version has not reached the target environment (called from `server/ee/versions/service.ts` and `server/ee/external-apis/service.ts` for apps, modules and workflows). `GET /apps/:id/versions/:versionId/library-pins` returns `{ pins: LibraryPin[] }` with `releasedVersion`, `pinnedEnvironment` (`getLibraryPinsForAppVersion`; `VersionService.getLibraryPins` 404s a version not in the URL app). `queryLibraryConsumers` matches consumers (apps, modules and workflows; usage is grouped as `apps`/`modules`/`workflows`) by `libraryQueryId` across every app version; deleting a consumed query is refused.
- **Export/import**: export bundles each used query's explicit named drafts and pinned saved versions (`collectLibraryExport` → `appV2.libraryQueries`, plus data sources and ToolJet DB tables); `importLibraryQueries` matches by `co_relation_id`, id, then name ignoring case (like Modules); a name-only match whose snapshots clash (`libraryQueryFits`) is treated as unrelated and the incoming query is created under a free name. It maps draft/saved identities and saved environment placement for new snapshots, reuses an existing same-name version wherever the workspace has promoted it (ToolJet DB `organization_id` is not content: `comparableLibraryOptions`), and sets the Released pointer only when the workspace has none (the workspace's release always wins), then re-points consumer pins. Destination release prerequisites and immutable snapshot conflicts are validated before commit. Writing refuses end users only, the library page rule (preflighted before ToolJet DB tables commit). The preflight and the import lock plan read bundles through one walk (`libraryBundleApps` / `appBundledLibraryQueries` in `library/library-export.util.ts`), so a malformed `libraryQueries` is refused before any table is written, in every edition. Tables travel for library queries of the app and of each exported module. Unlicensed: export bundles no definitions, import creates none, references are kept. A reference to a deleted query/version is exported as-is; a saved version whose environment the target lacks lands in its lowest environment. Git push/pull never carries library queries (`{ forGit: true }` → `withLibraryQueries: false`; `import` skips them when `isGitApp`).
- **Add to library** (`POST :id/versions/:versionId/add-to-library`, `DataQueriesService.addToLibrary`): one transaction copies an app or workflow query (module queries are refused) into the library root, saves **v1 in Development** (nothing Released) and rewrites the app row in place to a consumer (same id/name; app-level settings kept from the **stored** row). Client sends `sourceOptions` (must equal stored row, else 409), `libraryOptions`, `inputs`; server re-checks that options only read `input`/`constants`/`globals.currentUser` (+ built-ins, `moment`, `_`), inputs have empty defaults, no parameters, and import write permission. Because v1 is not Released, the app must pin a Released version before it can release.

## Edition split

- `server/ee/data-queries/` — `service.ts`, `util.service.ts`, `controller.ts` all extend CE bases and `super()`.
- EE service: implements `before/afterQuery*` hooks (App History via `AppHistoryUtilService`), query
  folder mappings (`DataQueryFolderMappingRepository`), permission-aware `getAll` (`getAllWithPermissions` in edit mode).
- EE util `runQuery` override: query-level access check (`AppPermissionsUtilService.checkQueryAccess`),
  gated by `LICENSE_FIELD.APP_PERMISSIONS_QUERY`; public app + any query permission = denied. The request's `mode` is
  the caller's claim and can only tighten the check: `view` always checks; any other mode (or none) skips it only for
  someone who can edit the app (admin, direct edit, or edit on a folder holding it). Code mode apps check whatever the
  mode. One rule for every route: `appLimitsApply` in `ee/app-permissions/code-app-limits.ts`. `getAll` hands out
  `permissions` (`getAllWithPermissions`) only to callers the limits do not apply to.
- A refused query is HTTP 201 with `status: 'failed'` and `data.type: 'tj-401'`, on purpose: the frontend's
  `handleResponse` treats any HTTP 401 as an expired session (reload or log out), and the query panel reads `tj-401`
  from the body to show the refusal.
- EE controller adds `POST /workflow-node` (create workflow-node query) and re-guards run/update (and `add-to-library`) endpoints.
- EE response cache (`ee/data-queries/cache/`, loaded by `module.ts` only for EE/Cloud): opt-in per query via
  saved `options.responseCache` (`enabled`, `ttlSeconds` ≤ 1 day, `keyByUser`). Entries live in Redis under a
  per-query token; Clear (`POST :id/versions/:versionId/cache/clear`, builder-only) invalidates the token.
  Query ids are per app version, so that Clear never reaches the released version end users run. The app-wide
  Clear (`POST /apps/:id/query-cache/clear`, app edit ability, Global settings → Clear cache) collects every query
  of every version and clears them with `QueryResultCacheService.clearInBackground`; it answers 202 at once.
  Refresh clears every user's cached responses, so public apps never get it: the viewer run (`runQueryForApp`,
  `app.isPublic`) and the workflow trigger (`tj_app.isPublic`, set by its guard, modules in public apps included)
  treat `cacheControl: 'refresh'` as a normal run, and the frontend stops sending it in a public app's viewer.
  `AppsModule` imports `DataQueriesModule` for the service. The e2e harness boots in get-context mode, which
  leaves the cache out of DI, so specs inject a cache service themselves.
  Run body `cacheControl: 'refresh'` (`RunDataQueryDto` → `runExecutionOptions`) = replace the token, run, cache
  the result; Preview replaces only its own entry. CE accepts and ignores `cacheControl`. RunJS/RunPy are never
  cached; workflow queries are cached at the workflow trigger instead (see `workflows/AGENTS.md`). A workflow query
  saves the workflow's `co_relation_id` as `workflowId`; the trigger's cache step binds it to the app id the trigger
  resolved (`resolveWorkflowRefsForTrigger`), never comparing the saved id to the app id directly.
  License: `QueryResultCacheService.begin` bypasses (no read, write or token change) unless the workspace license
  has `features.queryResponseCache` (`LICENSE_FIELD.QUERY_RESPONSE_CACHE`); a missing key or failed check means off.
  Caching off on the query, or unlicensed, returns `QUERY_CACHE_OFF`: the run and workflow trigger results then carry
  no `metadata.cache` at all. Other skips on a cache-enabled query (cookie forwarding, zero budget, Redis down) report `bypass`.
  The builder disables the toggle with the upgrade crown; Clear stays available to free entries saved earlier.
  Memory: Redis is shared with BullMQ (`noeviction`). `RedisQueryCacheStore` enforces one fixed
  `QUERY_CACHE_MAX_TOTAL_BYTES` budget (default 128 MiB; 0 bypasses reads/writes without purging). `QUERY_CACHE_MAX_WORKSPACE_BYTES`
  (default 16 MiB, 1/8 of the default budget; 0 stops that workspace's writes) caps each workspace on the same ledger,
  checked in the same Lua script as each charge, so parallel writers cannot overshoot either limit. Charges always go to
  the workspace that owns the query (`appFromParam.organizationId`), never a signed-in visitor's. Published entries
  charge `MEMORY USAGE` plus `3 × key length + 512` for query/global tracking. A separate 2048-byte
  `@overhead` record charges container overhead once per query until its last entry/pending/purge record
  is removed; all admission checks include it. Token-only queries reserve this overhead before creation;
  capacity refusal reports miss/refresh with `stored: false`; purge-in-progress and Redis failures bypass. Clear does not create a replacement token; refresh admits one normally. Every pending save has
  its own charged staging record; the entry record is a zero-byte publication owner until confirm.
  Reserve → plain `SET … PXAT` to `<entry>:pending:<reservationId>` → confirm atomically checks ownership,
  publishes with `RENAME`, rechecks limits and transfers the charge. Stale writers delete/release only
  their own staging allocation. Clear revokes publication but retains pending charges until completion/expiry.
  The global `tj:qc:expiry` sorted set lets any write reclaim expired values AND tracking across idle
  queries/workspaces, in bounded batches. Clear drains the existing index in place; a generation-tagged
  purge marker blocks new tokens until cleanup finishes and permits interrupted purges to recover there.
  Small oversized tracking containers are rebuilt in bounded copies to reclaim retained dictionary capacity.
  Usage hashes group bytes in 10-minute windows, but never forgive a charge merely because its window
  ended. Accounting/index keys have no TTL: they disappear when their last record is reclaimed. With no
  writes, expired records remain charged; the next writes clean them up. Redis server time controls expiry.
  Usage/expiry keys are outside query hash tags, so the cache requires single-node Redis.
  Rollout from any earlier ledger (including workspace counters) requires stopping old cache writers and draining
  their `tj:qc:*` cache keys first; mixed ledger implementations are not compatible. Do not flush shared Redis.

- Transformation code (`transformation` and `transformations`) is excluded from cache identity because it runs in the browser.
- The ToolJet release (`TOOLJET_VERSION`) is stored in each entry, not in its key. Another release reads it as a miss and its
  save replaces the entry under the same key (reserve drops the old value first), so upgrades and rolling deploys never leave
  unreadable copies counted against the budget. Entries of queries nobody runs after an upgrade still wait for their TTL.
- Create and update reject invalid `responseCache` settings (`validateResponseCacheOptions`), including a `ttlSeconds` above
  1 day. Import (`normalizeImportedQueryOptions`, also used by git pull) caps an over-long TTL at 1 day instead, so a value
  from another instance never leaves a query that fails validation on every later save. The editor Run applies the same
  rules whenever it may author the query (CE hook `prepareOptionsSavedOnRun`): it caps an over-long TTL and answers 400 to
  anything else a save would reject. That includes runs while the upgrade gate pauses writes (`res.locals.writesPaused`):
  invalid settings still get 400, valid ones run without being saved. Runs that may not author the query (view mode,
  released version, app-scoped tokens, read-only git-sync versions) ignore their posted options and skip the check.
  Specs (`ee/test/modules/data-queries/`): `e2e/response-cache-ttl-cap.spec.ts`,
  `unit/run-options-validation-writes-paused.spec.ts`.
- Cache refusal logs include workspace/query identifiers and the token/reserve/confirm stage, without inputs or response data.
- Telemetry (`ENABLE_OTEL=true`, `src/otel/query-cache-metrics.ts`): `tooljet.query_cache.writes{write_result}` counts each
  logged write outcome; `tooljet.query_cache.bytes_stored{organization.id}` adds the charge CONFIRM returns. The
  `memory.used`/`memory.limit` gauges read a snapshot each pod refreshes from the global usage hash every 30 s, since
  gauge callbacks cannot wait on Redis. Every pod reports the same global value: aggregate with max, not sum.
- On `WORKER=true`, BullMQ's `query-cache-cleanup` queue scans the shared expiry index every minute, in cursor batches
  limited to one job per second. It checks committed query existence before clearing deleted queries, covering cascades
  without adding work to delete requests. Jobs retry three times; later sweeps recover interrupted work. No worker means
  no proactive deletion cleanup. Zero budget pauses sweeps; manual Clear remains available. In-flight saves retain their
  charges until they finish or expire; expired tracking is reclaimed in bounded batches during sweeps.

## Invariants & gotchas

- **Streams:** `QueryStreamService` is deliberately not `@Injectable`: `module.ts` builds it with a factory because
  `DataQueriesService`/`DataQueriesUtilService` are edition-routed classes registered under their own tokens. Nest
  still calls its `beforeApplicationShutdown`.
- Stream limits are **counted per pod**, in memory; there is no Redis or worker involved.
- Stream routes reuse the `RUN_EDITOR`/`RUN_VIEWER` feature keys, so abilities and public-app handling are exactly
  those of a run. There are no `STREAM_*` keys.
- A new run or stream route must also be added to the migration gate's `ASYNC_MODE_WRITE_ALLOWLIST`
  (`app/middlewares/migration-gate.middleware.ts`), the PAT viewer-write exception
  (`personal-access-tokens/interceptors/pat-scope.interceptor.ts`) and the PAT route snapshots
  (`test/modules/personal-access-tokens/{routes,viewer-routes}.json`).
- Anonymous viewers are keyed by `request-ip` `getClientIp(req)` (`X-Forwarded-For` etc.), not `req.ip`: there is no
  trust-proxy setting. The value is client-spoofable, so the per-IP limit is best effort (workspace and pod caps
  still apply); a `null` IP shares one bucket.
- Audit: an admitted stream writes one `DATA_QUERY_RUN` entry when it **closes** (`ResponseInterceptor` runs on
  handler completion), with status failure on a plugin error. Refused streams and anonymous viewers write none.
  Streams do not emit the OTel query metric.
- Errors before the first write (400/403) throw normally. The 429 is written to the response directly, because
  `AllExceptionsFilter` would drop `limit` and `code`.
- `compression()` buffers SSE, so every write is followed by `res.flush()`. Listen to `res` `close`, not `req`.
- Zero is a valid limit value; timer floors (flush 10 ms, heartbeat and max duration 1000 ms) and the ceiling
  (2147483647 ms, Node's largest timer) are in `sse-pump.ts`. A batch is dropped and counted while
  `res.writableLength` exceeds `QUERY_STREAM_MAX_WRITE_BUFFER_BYTES`.
- **Kafka plugin:** bootstrap brokers are checked for SSRF before any connection. Advertised brokers are checked on
  a short-lived producer (no `group.id`, so no group coordinator lookup) before a consumer is created, and test
  connection uses only that producer. Known limitation: they are checked once, when the stream opens; later metadata
  changes and DNS rebinding are not re-checked, and the consumer then connects (ApiVersion, SASL) to the brokers and
  coordinator it learns. Broker entries other than `host`, `host:port` or bracketed IPv6, and Client IDs outside
  `[A-Za-z0-9._-]{1,255}`, are rejected.
- Kafka consumers assign and seek; no group is joined, but librdkafka needs a `group.id`, and group-authorization
  errors are ignored. Authentication, topic authorization or fatal errors end the stream with a non-retryable error
  (`AUTHORIZATION_FAILED`, `FATAL_ERROR`); only a consumer in a bad state is a retryable `SOURCE_ERROR`. During a
  broker outage the stream stays open and silent until the brokers return or max duration. Idle poll is 100 ms.
- A Query belongs to an **App Version**, not an App — every CRUD route is version-scoped.
- Query name unique per app version — enforced via `pg_advisory_xact_lock` in `assertUniqueQueryName`
  (service.ts), not a DB constraint; keep name changes inside `dbTransactionWrap`.
- Create/update are blocked on promoted versions (`validateQueryActionsAgainstEnvironment`) — only the
  priority-1 (development) Environment version is editable.
- Data source credentials are per-Environment **and per-branch**: always pass `branchId` through to
  `getOptions`; `null` branchId falls back to the default data source option row.
- `runQueryOnBuilder` saves the sent `options` back (editor convenience) but skips the write when the
  git-sync edit rule forbids it (e.g. synced draft on the default branch under branching) — the run itself
  still executes. Update/create/delete enforce the same rule as a 403 via `GitSyncQueryEditGuard`.
- Raw SQL: for plugins in `SQL_PARAMETERIZED_PLUGINS` (sql-param-binding.ts), user `{{}}` values are
  written into the SQL text as they were before values were bound, so queries built then keep running.
  Inside quotes the value's quotes (and backslashes, per database) are escaped, so it cannot leave the
  string. Outside quotes it is written as is, because existing apps put table names, conditions and whole
  queries there: that position is open to injection by design, and text that is a value belongs in
  quotes. A value is bound (`tj_param_N`) only where it cannot be written safely. A new SQL plugin needs
  an entry there with its string rules, and must pass `query_params` to its driver as real bindings.
- `runQuery` request details: `metadata` and error `data` are scrubbed of resolved secrets, and of data source
  header/parameter values inside the request parts only (`redactRequestCredentials`). Not on the viewer route
  (`POST /:id/run`): `mode` is read from the query string on the builder route alone, so only an editor session
  gets `mode=edit`. Any other mode masks header and parameter values to `[REDACTED]` and drops the URL query
  (`maskMetadataForViewer`). Scrub before `setFailure`: the audit log reads the same error object.
- Draft query of a public app: needs membership of the app's workspace (`QueryAuthGuard`). A module query runs
  anonymously only from the module's released version.
- Query folders (`data-query-folders` module) are part of the same query panel. Writes need an editable,
  unreleased version (`QueryFolderScopeGuard`, 400) and, on EE, pass the git-sync lock (`QueryFolderGitSyncGuard`,
  403) with the same messages as queries. `resolveQueryFolderVersionIds` maps a folder write to its app version(s)
  for `GitDirtyFlagInterceptor`, which marks the app uncommitted (`@MarksQueryFolderDirty`).
- Delete removes query events first (`deleteDataQueryEvents`) inside the same transaction.
- `after*` history hooks are fire-and-forget — never await them in request flow.
- **Stale-save guard**: `update`, `bulkUpdateQueryOptions` and the builder-run write-back (`runQueryOnBuilder`) call `assertLibraryConsumerOptions`, refusing (400) options that drop the `libraryQueryId` the stored row already has (a fresh library query saves freely), so a stale editor (or another builder's) can't overwrite a converted query with its old options. Standalone library editor runs belong to `query-library`: supplied options preview an existing draft without write-back; saved-version runs use the immutable snapshot and reject options overrides.
- Ids in a body never decide scope. `POST /workflow-node` has no `:versionId`: `ValidateQueryAppGuard` hands `body.app_version_id` to `findById`, so the version must belong to the authorised `app_id`, and EE `create` checks `folder_id` is in that version before writing anything. Pinned by `ee/test/modules/data-queries/e2e/workflow-node-scope.spec.ts`.
- `list-tables` has a data source but no app, so `tj_app` is unset. EE `ValidateEnvironmentAccessGuard` then uses group-level environment access only (a builder always keeps development). Run and preview always have `tj_app`. Pinned by `list-tables-environment.spec.ts` and the guard's unit spec.
- Never abbreviate `data_source` as `ds`.
- **Builder run saves options only for app editors.** The app guard and the data source guard both write `request.tj_ability`, and the data source guard runs last, so the app guard also keeps its ability in `request.tj_app_ability`. `runQueryOnBuilder` saves options only with app `UPDATE_ONE` and data source `UPDATE_ONE`; `mode=view` can skip the save but never enables it.

## Related modules

- `data-sources` — parseSourceOptions, PluginsServiceSelector, OAuth token update/auth-url
- `app-environments` — per-Environment data source option resolution (`getOptions`)
- `versions` / `apps` — version scoping, promoted-version checks, app type (workflow vs app)
- `app-permissions` + `app-history` (EE) — query-level permissions; change history hooks
- `data-query-folders` (EE) — folder mappings created/removed with queries; folder permissions reuse `defineAppQueryAbility` (`ability/app/index.ts`)
- `tooljet-db`, `plugins` — ToolJet Database operations service; marketplace plugin loading

- **Add to library** keeps its app-scoped route and stored-options conflict check, but creates a workspace `LibraryQuery`, state and Development v1 through `QueryLibraryService`/`LibraryLifecycleService` using the same transaction as consumer conversion. It creates no backing app. Export reads workspace drafts/folders and `library_query_id` versions; deleted-source drafts still travel.

- **Pin write/delete serialization:** create, update, bulk update, editor run write-back, source conversion and Add to library call `query-library/locking.ts` with their persistence transaction. Only writes that touch the library (`writeTouchesLibrary`: a stored or target kind `library`, or a reference being set) lock consumer rows before rereading their source/options (`readLibraryConsumerForWrite`); bulk updates run the version-scoped reads first, then lock consumer IDs and parent query IDs in sorted order (`relockLibraryConsumers`). Every other query write runs without these locks or wider reads. The stored kind comes from the request guard or the pre-lock scoped reads, so a conversion to library committing inside that window is last-write-wins, as on main. The `update` route passes the guard's data source kind into `update()` for that check. The parent lock remains held through the write, and the exact live draft/saved reference is revalidated after acquiring it. Ordinary read-only runs do not lock.

- **Named file bundles** (`library/library-export.util.ts`): export explicit `drafts[]` and named saved `versions[]` with nullable descriptions/parent UUIDs, environment placement and the query's Released pointer. Import requires this format; it preserves status/identity relationships and rejects conflicting snapshot names within one query; an unrelated same-name query gets a free name instead. Module bundles carry the same format. `DataQueriesService.addToLibrary` creates and saves the initial `v1` draft with the same UUID and converts the consumer inside the same transaction; a conversion failure rolls back identity, state, draft and saved row.

## Explicit library reference resolution

Consumers require `options.libraryQueryId` plus `options.libraryQueryVersionId`, identifying one exact live draft or saved snapshot. `resolveLibraryReference` resolves saved storage first, then the live draft scoped to the authorized query. When a reference is set or changed, missing, empty, sentinel, conflicting and unknown references fail; carried references are kept and fail only when run (and at release/promote). No selected-draft fallback or name-based status exists. Standalone editor requests choose exactly one `draftId` or `libraryVersionId`. Saving preserves the UUID and freezes the snapshot, so consumers keep their pin. Runtime uses the run's environment credentials and existing workspace/source/environment authorization.

Query Library entitlement: running a consumer calls `assertLibraryConsumerAccess` (stored source kind). Writes (create/update/bulk/source change/editor-run write-back) go through `lockLibraryConsumers`, which needs the licence only when a write sets or changes a reference, and then also checks the builder can use the pinned snapshot's data source (`QueryLibraryService.authorizeDataSource`, the library page's rule; running needs no data source permission, like any app query); renames, other option edits and moving a query off the library keep working without it, like Modules. Bulk requests check every row before any write. Conversion, definition retrieval and library execution live in the selected EE service; CE refuses these operations. Internal library loading checks the consumer app workspace through QueryLibraryService.assertEnabled, including public apps. No caller header or libraryKind hint determines licensing.
