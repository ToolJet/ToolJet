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
- EE util `runQuery` override: query-level access check (`AppPermissionsUtilService.checkQueryAccess`)
  in `view` mode, gated by `LICENSE_FIELD.APP_PERMISSIONS_QUERY`; public app + any query permission = denied.
- EE controller adds `POST /workflow-node` (create workflow-node query) and re-guards run/update endpoints.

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
- Query folders (`data-query-folders` module) are part of the same query panel: create, rename, reorder,
  batch-reorder and delete go through `GitSyncQueryFolderEditGuard`, with the same rules and messages as
  queries: a saved version is read-only (400, any git state), a synced default-branch draft is locked (403).
  `resolveQueryFolderVersionIds` maps a folder write to its app version(s), shared with `GitDirtyFlagInterceptor`.
  EE builds bind the `@ee/...` guard subclass, which injects the EE `GitSyncConfigsUtilService` token.
- Raw SQL: for plugins in `SQL_PARAMETERIZED_PLUGINS` (sql-param-binding.ts), user `{{}}` values are
  written into the SQL text as they were before values were bound, so queries built then keep running.
  Inside quotes the value's quotes (and backslashes, per database) are escaped, so it cannot leave the
  string. A quoted list (`a','b` in `'{{x}}'`) is written as a list only as an item of `IN (…)` or `[…]`.
  Outside quotes it is written as is, because existing apps put table names, conditions and whole
  queries there: that position is open to injection by design, and text that is a value belongs in
  quotes. A value outside quotes is bound
  (`tj_param_N`) only where it cannot be written safely. A marker is never written inside
  quotes: a quoted value that cannot be escaped refuses the query with a `QueryError`. A new SQL plugin needs
  an entry there with its string rules, and must pass `query_params` to its driver as real bindings.
  The query editor warns about a value outside quotes with its own approximation of these rules
  (`frontend/src/AppBuilder/QueryManager/unquotedSqlValue.ts`): change both together.
- `{{globals.server.*}}` is filled in by the server only; `parseQueryOptions` drops it from the request's options.
  In SQL, `bindSqlParams` writes `currentUser` details as one string inside quotes (`NULL` with no user), and as is
  outside them. That position stays open by decision, since apps may take a schema name from
  `metadata`; the query editor warns about it. Constants and secrets are written as SQL.
- Delete removes query events first (`deleteDataQueryEvents`) inside the same transaction.
- `after*` history hooks are fire-and-forget — never await them in request flow.
- Never abbreviate `data_source` as `ds`.

## Related modules

- `data-sources` — parseSourceOptions, PluginsServiceSelector, OAuth token update/auth-url
- `app-environments` — per-Environment data source option resolution (`getOptions`)
- `versions` / `apps` — version scoping, promoted-version checks, app type (workflow vs app)
- `app-permissions` + `app-history` (EE) — query-level permissions; change history hooks
- `data-query-folders` (EE) — folder mappings created/removed with queries
- `tooljet-db`, `plugins` — ToolJet Database operations service; marketplace plugin loading
