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
| `util.service.ts` | `runQuery` core: env option resolution, `parseQueryOptions` template resolution (`{{constants.}}`/`{{secrets.}}`/`{{globals.server.}}` via one `resolveConstantsInTexts` call for all options), OAuth refresh + `needs_oauth` flow, `query_timeout` abort, REST cookie/XFF forwarding, audit-log locals |
| `repository.ts` | `getAll`, `getAllWithPermissions`, `getOneById`, `getQueriesByVersionId`, `createOne`, `deleteDataQueryEvents`, `findPublicParentAppForModuleQuery` |
| `ability/app/`, `ability/data-source/` | two CASL guard factories: app-scoped (incl. workflow variant) and global-data-source-scoped |
| `guards/` | `query-auth.guard.ts` (public-app-aware JWT), `validate-query-app.guard.ts`, `validate-query-source.guard.ts` |
| `services/status.service.ts` | `DataQueryStatus` — timing/status metadata attached to results and audit logs |

## Execution flow (runQuery)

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
- EE controller adds `POST /workflow-node` (create workflow-node query) and re-guards run/update endpoints.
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
- Delete removes query events first (`deleteDataQueryEvents`) inside the same transaction.
- `after*` history hooks are fire-and-forget — never await them in request flow.
- Ids in a body never decide scope. `POST /workflow-node` has no `:versionId`: `ValidateQueryAppGuard` hands `body.app_version_id` to `findById`, so the version must belong to the authorised `app_id`, and EE `create` checks `folder_id` is in that version before writing anything. Pinned by `ee/test/modules/data-queries/e2e/workflow-node-scope.spec.ts`.
- `list-tables` has a data source but no app, so `tj_app` is unset. EE `ValidateEnvironmentAccessGuard` then uses group-level environment access only (a builder always keeps development). Run and preview always have `tj_app`. There it first tries the permissions the app guard left in `request.tj_user_permissions` and queries again only when those do not settle access. Pinned by `list-tables-environment.spec.ts` and the guard's unit spec.
- Never abbreviate `data_source` as `ds`.
- **Builder run saves options only for app editors.** The app guard and the data source guard both write `request.tj_ability`, and the data source guard runs last, so the app guard also keeps its ability in `request.tj_app_ability`. `runQueryOnBuilder` saves options only with app `UPDATE_ONE` and data source `UPDATE_ONE`; `mode=view` can skip the save but never enables it.

## Related modules

- `data-sources` — parseSourceOptions, PluginsServiceSelector, OAuth token update/auth-url
- `app-environments` — per-Environment data source option resolution (`getOptions`)
- `versions` / `apps` — version scoping, promoted-version checks, app type (workflow vs app)
- `app-permissions` + `app-history` (EE) — query-level permissions; change history hooks
- `data-query-folders` (EE) — folder mappings created/removed with queries; folder permissions reuse `defineAppQueryAbility` (`ability/app/index.ts`)
- `tooljet-db`, `plugins` — ToolJet Database operations service; marketplace plugin loading
