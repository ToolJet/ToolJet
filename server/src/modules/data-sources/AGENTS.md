# data-sources module

Owns Data Source connections: creating/configuring connectors (Postgres, REST API, marketplace plugins, ...) at the workspace level, storing their per-Environment credentials encrypted, testing connections, OAuth2 flows, and resolving plugin services that execute queries. Registered as `MODULES.GLOBAL_DATA_SOURCE`; controller route is `data-sources`.

## Domain terms

- **Global Data Source** — workspace-level connection, `scope = 'global'` (`DataSourceScopes.GLOBAL`). The normal case; shared across apps, gated by granular permissions.
- **App-Level Data Source** — legacy per-app connection, `scope = 'local'` (code says "local", UI says app-level). `changeScope`/`convertToGlobalSource` migrates local → global; nothing creates new local ones here.
- **Sample Data Source** — `type = 'sample'` (`DataSourceTypes.SAMPLE`); auto-created Postgres pointing at the shared `sample_db` (`SampleDataSourceService`), refreshed nightly by `SampleDBScheduler`. Cannot be deleted; options hidden from list responses.
- **Static/default Data Source** — `type = 'static'`, kinds in `DefaultDataSourceKinds` (`restapi`, `runjs`, `runpy`, `tooljetdb`, `workflows`); one `${kind}default` row per workspace, no user-editable options.
- **Kind vs type** — `kind` = connector identifier (plugin name); `type` = `static | default | sample`.
- **DSV / DSVO** — `DataSourceVersion` (branch-aware version row, `is_default` / `branch_id` / `is_active`) and `DataSourceVersionOptions` (options per DSV per Environment). Options live here, not on `data_sources`.

## Key files

| File | Role |
|---|---|
| `module.ts` | `SubModule.register()`; imports app-environments, encryption, organization-constants; exports `DataSourcesUtilService`, `SampleDataSourceService`, `PluginsServiceSelector` |
| `service.ts` | CRUD orchestration, scope change, test-connection, OAuth authorize, `invokeMethod` (plugin method invocation + OAuth token refresh/retry), audit-log context |
| `util.service.ts` | The heavy lifter: create/update with option encryption (`parseOptionsForCreate/Update`), `parseSourceOptions` (decrypt + resolve `{{constants.*}}`/`{{secrets.*}}`), OAuth token fetch/update, branch DSV creation, unique-name enforcement |
| `repository.ts` | `allGlobalDS()` — permission-filtered listing with branch/environment DSV+DSVO joins; static/default helpers |
| `controller.ts` | REST endpoints incl. `POST :id/test-connection`, `:id/scope`, `:id/authorize_oauth2`, `:id/invoke`, `dependent-queries/:datasource_id` |
| `services/plugin-selector.service.ts` | Resolves `kind` → plugin `QueryService` from `@tooljet/plugins/dist/server`; EE adds marketplace plugin lookup |
| `services/sample-ds.service.ts` | Creates/updates the sample Postgres source from `SAMPLE_PG_DB_*` env vars across all Environments; boot sync (`syncSampleDataSources`) re-points sources whose `sample_fingerprint` is stale |
| `ability/` | `FeatureAbilityFactory` — CASL rules from granular `GLOBAL_DATA_SOURCE` permissions (`isAllConfigurable`, `usableDataSourcesId`, ...) |
| `guards/whitelist-plugin.guard.ts` | Restricts `:id/invoke` to an allowlisted set of kinds |
| `guards/validate-query-source.guard.ts` | `ValidateDataSourceGuard` — loads + org-checks the data source for param `id` |
| `dto/index.ts` | `CreateDataSourceDto`, `UpdateDataSourceDto`, `TestDataSourceDto`, `InvokeDataSourceMethodDto`, `ValidateOptionsDto`, ... |
| `dashboard/activity.service.ts` + `activity.interceptor.ts` | Dashboard v2 view/edit attribution (see "Dashboard v2 schema" below) |
| `dashboard/dashboard.controller.ts` + `dashboard.service.ts` | `GET /api/v2/data-sources` — paginated root / folder / search list (see "Dashboard v2 list" below) |
| `dashboard/bulk.service.ts` + `bulk-folder-delete.service.ts` | v2 bulk delete / move / remove and folder bulk delete (see "Dashboard v2 bulk" below) |
| `dashboard/dashboard.service.ts` `saveAll` | `PUT /api/v2/data-sources/:id` — every edited environment in one call (see "Dashboard v2 save all" below) |
| `suggestions/suggestions.controller.ts` + `suggestions.service.ts` | `POST /api/data-sources/suggestions` — see "Data source suggestions" below |
| `suggestions/suggestions-receiver.controller.ts` | `POST /api/data-source-suggestions` — Cloud-only public receiver for self-hosted relays |

## Edition split

- EE override: `server/ee/data-sources/` — all five providers extend CE and call `super()`. Deltas: `resolveConstants` adds `{{globals.server.*}}` (SERVER constants), controller adds `fetchGlobalDataSourcesForVersion`, plugin selector resolves marketplace plugins.
- Secrets/server constants and granular data-source permissions are license-gated (`LicenseTermsService`, `LICENSE_FIELD`).

## Invariants & gotchas

- **Options are encrypted at rest**: values marked `encrypted` are stored in the `credentials` table via `CredentialsService`; the options JSON keeps only `{ credential_id, encrypted: true }`. Decryption happens in `parseSourceOptions` at query/test time only. Never return decrypted values in list APIs (`getAll` strips sample options and restapi `tokenData`).
- **Options are per-Environment**: one `DataSourceVersionOptions` row per (DSV, environment). Creating a source writes options to every Environment of the workspace. There is no single "the options" — always resolve with an `environmentId`.
- Workspace-constant references (`{{constants.x}}` / `{{secrets.x}}`) inside encrypted fields are stored as `workspace_constant` alongside the credential and resolved per-environment at runtime — value follows the environment, not the stored string.
- **Constant resolution is session-workspace only**: `resolveConstants` trusts its `organizationId`, so HTTP entry points must pass `user.organizationId`, never a body/query id. `fetch-oauth2-base-url` (`DataSourcesService.getAuthUrl`) rejects a foreign `organization_id` (403) and an `environment_id` outside the workspace (404) before resolving; internal callers (data-queries `needs_oauth`) call the util directly with server-derived ids.
- Branch-aware behavior (this branch line): delete on a branch soft-deletes (`DataSourceVersion.isActive = false`); released apps read the `is_default` DSV. `branchId` only applies to global-scope sources.
- **A NULL `branch_id` counts as the default branch** until `CleanupLegacyBranchModel` runs (one upgrade after 3.21.58): 3.21.58 pods write rows without one during the rolling upgrade. Branch-scoped reads go through `src/helpers/branch_scope.helper.ts`; a plain `WHERE branch_id = :branchId` drops those rows.
- **`is_synced=false` on create in every mode** (git-off, multi-branch feature, single-branch default) — a brand-new DSV is never-committed, so it stays unsynced until a push (git-sync). There is no single-branch synced-on-create exemption (removed) — mirrors the apps/modules rule. A git-sync pull that finds a synced DSV absent from git **deactivates** it (`isActive=false`), it does not delete the row.
- Sample sources connect as a restricted `tooljet_sample_*` role (`helpers/sample-db-role.helper.ts`), provisioned on boot by `SAMPLE_PG_DB_USER` or `PG_USER`; never the admin user. If provisioning fails, `sample_sql_disabled` is set and queries are rejected. Role setup and `populate-sample-db` share one advisory lock.
- Scope change is one-way (local → global); sample sources can't be deleted; delete is blocked while dependent queries exist (`findQueriesLinkedToDatasource`).
- **Test connection SSRF check** (`validateTestConnectionOptionsForSSRF`): URL-style options are checked for every kind; `host`/`port`/`protocol` are checked for every kind, except that on EE (the SSRF runtime config is present) the built-in database drivers in `SSRF_UNCHECKED_DATABASE_KINDS` are skipped. CE and Cloud check the host for every kind. The skip never applies when the request carries a `plugin_id` (it picks a marketplace plugin whatever `kind` says). A new HTTP connector needs nothing; a new database driver (socket `host`) is added to that set.
- Marketplace plugins run in a `vm` sandbox (`PluginsServiceSelector.findMarketplacePluginService`). `...global` copies only enumerable globals, so web globals like `MessagePort`/`DOMException` must be listed explicitly or bundled libraries (e.g. undici 7) fail at load.
- NEVER abbreviate `data_source` as `ds` in code or docs.

## Dashboard v2 schema

- `data_sources.created_by` (nullable uuid, FK `users(id)` `ON DELETE SET NULL`) — set to the acting user by `DataSourcesUtilService.create`, by `app-import-export.service.ts` when an app/template import creates a new global or legacy local data source (not when it reuses/maps to an existing one), and by `DataSourcesRepository.convertToGlobalSource` (local → global) when the row is still unowned. Left `NULL` for sample, static, and any data source materialized by a git-sync pull (no acting user).
- `user_data_source_activity` (`user_id`, `data_source_id`, `branch_id` composite PK) mirrors apps' `user_app_activity`. Writer: `dashboard/activity.interceptor.ts` (global `APP_INTERCEPTOR`, registered only when `isMainImport`) upserts `last_viewed_at` after a successful `GET :id/environment/:environment_id` and `last_edited_at` after a successful v1 `PUT :id` (version-agnostic route match, so the v2 save-all `PUT` is picked up too), keyed off `request.tj_data_source` set by `ValidateDataSourceGuard`. Same 5-minute / "still latest editor" throttle as apps' `DashboardActivityService`; best-effort (a failed upsert is logged, never fails the request).
- `pinned_items.data_source_id` extends the apps pin table (`chk_pinned_items_one_resource` now allows exactly one of `app_id`/`folder_id`/`data_source_id`; `uq_pinned_items_user_branch_data_source` enforces one pin per user+branch+data source).

## Dashboard v2 list

- `GET /api/v2/data-sources?page&page_size&folder_id&search&branch_id` mirrors apps' `GET /api/v2/apps` (`apps/dashboard/`): `queries.ts` CTEs (`visible_data_sources`, `visible_folders`, `pins`) reuse apps' `SqlParams`, `PIN_ORDER`, `entryOrder(sort)`, `likePattern`.
- Rules in `dashboard/actions.ts` (pure, unit-tested): visibility copies `allGlobalDS`, folder visibility copies `FolderDataSourcesService.filterFoldersByPermissions`, folder actions copy `FoldersService.checkFolderManagePermission` / `assertFolderDeletable`. A data source's row on a branch = its active DSV there, else (no row at all there) the default branch's active DSV.
- `DataSourcesDashboardService` is factory-provided (edition-resolved `GitSyncConfigsUtilService`).
- Sample data source is listed for every caller, whatever their grants (as `allGlobalDS` appends it), with `actions.edit` / `actions.delete` false; static and local-scope rows never are.
- `sort=recent_activity` (default, caller’s last view for all roles), `last_modified` (row modification time, End Users get 400), `name_asc` or `name_desc`. Folders use filtered child aggregates with the empty-folder fallback. Search keeps each folder's matching data sources together and ranks those groups by the same sort. Pins keep position order. POST pins accepts the same optional body `sort` to insert among visible pins without filters, otherwise appends.
- `kind=mysql,postgresql` (comma or repeated, OR). `GET /api/v2/data-sources/kinds?branch_id` returns `{ kinds: string[] }` distinct and sorted for the caller’s visible branch rows. Filters affect pins, rows, totals and folder counts. Folder access uses unfiltered visible children.
- `used_in_count` on every data source row = distinct apps, modules and workflows with a query on it, on the caller's branch (NULL `branch_id` = default), stubs ignored, own workspace only: the same rule as `findDependents`, so it equals the dependents `summary.total` for that branch. Absent on folders and on the sample data source (not deletable; static ones are never listed). It comes from the `usage_counts` CTE in `queries.ts`, so a page costs the same number of statements at any size.
- `used_in=used|unused` filters like `kind` (rows, pins, totals, folder counts); the sample data source matches neither. `sort=used_in_desc|used_in_asc` orders by count, then name, then id (the sample row last; folders keep their place before data sources); search ranks folder groups by name under these sorts. Both are data-source-only: apps' `DASHBOARD_SORTS` is unchanged. The count and filter are visible to every role that can list data sources.
- **Bulk unpin**: `POST /v2/data-sources/pins/bulk-unpin` `{ resource_type: data_source|folder, resource_ids[1..500] | all: true, branch_id? }`; `all` clears this dashboard's pins of that kind only (app and app-folder pins in `pinned_items` are untouched). 204, idempotent.

## Dashboard v2 pins

- `POST /api/v2/data-sources/pins`, `DELETE /api/v2/data-sources/pins/:resource_type/:resource_id`, `PUT /api/v2/data-sources/pins/order` (`dashboard/pins.controller.ts` + `pins.service.ts`). Per user, per branch; one pin space (`resource_type` is `data_source` or `folder`, no `type` field — unlike apps' pins, which fan out per app type).
- Visibility reuses the dashboard list's `visible_data_sources` / `visible_folders` CTEs (`queries.ts` `visibleIdsQuery`); an app-folder id is invisible here because `visible_folders` already filters to `DATA_SOURCE_FOLDER_TYPE`.
- Reorder (`pins.service.ts` `planReorder`) keys pins by `data_source_id ? 'data_source' : 'folder'` — copied from apps' `pins.service.ts` rather than reused, since the apps version keys `app_id ? 'app' : 'folder'` and would collapse every data-source pin to `folder:null`. Only the caller's data-source-page pins (rows with `data_source_id` set, or `folder_id` pointing at a data-source folder) are in scope; app / app-folder pins in the same `pinned_items` table keep their `position` slots.

## Dashboard v2 bulk

- `POST /api/v2/data-sources/{bulk-delete,bulk-move,bulk-remove,folders/bulk-delete}` → 200 `{ blocked_ids }`, all-or-nothing (apps' bulk pattern). Bulk move also blocks data sources the caller can't configure (v1 `verifyCanConfigureDataSources` parity). Factory-provided `DataSourcesBulkService` / `DataSourcesBulkFolderDeleteService` (edition-resolved `DataSourcesService`, `FolderDataSourcesUtilService`, `FoldersService`, `GitSyncConfigsUtilService`).
- Delete checks (`splitDeletable`): listed on the branch (`listedIds`: global, not sample, not static), `canDeleteDataSource`, no dependent queries, git edit rule on the requested branch. Writes via `DataSourcesService.delete` with the resolved `branch_id` (absent → whole data source), one `DATA_SOURCE_DELETE` audit entry each.
- Move / remove: only listed ids (`listedIds`), `canManageFolderDataSources` (v1 folder-data-sources ability) on the target / source folder; `assertFolderWritable` guards git-locked default branches (403). Remove uses `FolderDataSourcesUtilService.bulkRemove`.
- Folder delete: `FoldersService.assertFolderDeletable` per folder; `folder_and_data_sources` deletes only data sources on the branch that pass the delete checks, the rest fall to root.

## Dashboard v2 save all

- Every data-source dashboard route resolves `branch_id` within the caller's workspace (`resolveScope` / `resolveBranchId`, 404 otherwise); the activity interceptor skips a foreign one. v1 routes that write or read by `branch_id` (POST, PUT, DELETE, `GET :organizationId`, `GET …/environments/:environmentId/versions/:versionId`, `GET dependent-queries/:id`) check it the same way (`DataSourcesUtilService.findWorkspaceBranchOrFail`); `GET :id/environment/:environment_id` (must still succeed for the activity interceptor's skip), test-connection and invoke only read the data source's own options by it and are unchanged. Id arrays are capped at 500. Audit metadata carries `null` for encrypted option values and OAuth token keys (`OAUTH_TOKEN_OPTION_KEYS`, `code`) (save-all and v1 update).
- `PUT /api/v2/data-sources/:id?branch_id` `{ name?, environments: [{ environment_id, options }] }` → 204. Runs `DataSourcesUtilService.updateWithManager` (the v1 `update` body, on a passed manager) per entry inside one `dbTransactionWrap`; refusals are prefixed with the environment name. Without the multi-environment licence exactly one entry (written to every environment, as v1).
- Refusals checked before writing: sample (400), environment outside the workspace (404), duplicate `environment_id` or empty `options` (400, DTO), a name already taken (400, checked once, unprefixed), constants on default branch (400) and the git-sync edit rule per entry — `assertDataSourceEditAllowed` (`guards/git-sync-datasource.guard.ts`, also what `GitSyncDataSourceEditGuard` calls). One `DATA_SOURCE_UPDATE` audit entry per environment.
- Save-all and bulk delete emit one audit entry per item through `dashboard/audit-log.ts` `emitRequestAuditLogEntry`, which adds the request metadata (`transactionId`, `route`, `totalDuration`, OAuth fields) `ResponseInterceptor` adds to v1 entries.

## Dashboard v2 dependents

- `GET /api/v2/data-sources/:id/dependents?branch_id&scope=all&type&search&page&page_size` (`dashboard.service.ts` `dependents`, SQL in `DataSourcesRepository.findDependents` next to `getQueriesByDatasourceId`). Ability `QUERIES_LINKED_TO_DATASOURCE` (admins and users with data source delete; builders hold it by default, end users and others get 403).
- Same branch scope as the delete guard (`appVersionOnBranch`; NULL `branch_id` = default). No `branch_id` = default branch, and `scope=all` = every branch, which is what `DELETE` without `branch_id` checks. Stub versions are ignored in the lookup; the delete guard does not skip them.
- One row per app (distinct), sorted by name then id; empty result is 200. `has_access` = `canEditInBuilder` (`apps/dashboard/actions.ts`): admin, group edit grant or folder edit grant. No-access rows are still returned.
- Slug and name live on `app_versions` (`apps.slug` and `apps.name` can be NULL); the row picked is the branch's, then any, non-stub first. Folder comes from `folder_apps` on the item's `use_branch_id`, after paging. `has_access` uses deferred folder membership (see `ability/AGENTS.md`). `owner` is null when the user row is gone (`apps.user_id` has no FK).
- `summary.unhydrated` counts git-sync stub apps (distinct, any app type) in the same branch scope and workspace, not only those using this data source: a stub has no queries to match. Stubs are never items; delete guards are unchanged.
- A foreign-workspace `branch_id` gets 400 from the session strategy before the route runs; a `branch_id` that is no branch at all gets 404. `page` is capped at 100000 (400 above). Item `branch_id` = the branch the use was found on: the default branch when the use exists there, else the lowest branch id.
- This lookup reads no `json` columns; any future read of `components.properties` / `data_queries.options` goes through `readableJson`.
- The per-row `use_branch_id` subquery reads `data_queries` by `app_version_id` and relies on `idx_data_queries_app_version_id` (data migration `AddVersionLoadIndexes`, in releases from 4.0.12). Without it the dependents lookup of a data source with thousands of apps is slow on deep pages (measured on 100k queries: p95 18 s at offset 5000, 140 ms with the index). The list count (`usage_counts`) aggregates all queries and does not use it.

## Data source suggestions

- `POST /api/data-sources/suggestions` (`FEATURE_KEY.SUGGEST`) lets a caller who can create data sources (admin,
  super admin, or granular `dataSourceCreate`) submit free-text `suggestion_text` (trimmed, 1-500 chars, no NUL
  character) for a connector they want. Own throttler bucket, 20/hour per user (`DATA_SOURCE_SUGGESTION_THROTTLE_*`
  env vars) — never shared with data-queries or frontend-metrics throttling.
- On Cloud, `SuggestionsService` inserts into `data_source_suggestions` with the session user's `email` and
  `organizationId`; a body `email`/`organization_id`/`instance_id` is ignored (stripped by the global
  `ValidationPipe({ whitelist: true })` — `CreateSuggestionDto` only declares `suggestion_text`).
- On CE/EE the same route relays `{ suggestion_text, instance_id, email }` to
  `<TOOLJET_CLOUD_API_URL>/data-source-suggestions` (default `https://app.tooljet.ai/api`, trailing slashes stripped)
  via `SuggestionsService.postToCloud`: 5s timeout, no retry, no redirects, nothing saved locally. Anything but 201,
  or no answer → 503; the log line names the URL and reason, never the email or text. Specs stub `postToCloud` or
  point the URL at a local server — never mock `got`. `instance_id` = the `metadata` row id.
- `POST /api/data-source-suggestions` (`FEATURE_KEY.RECEIVE_SUGGESTION`, `isPublic`) is the Cloud receiver:
  `CloudFeatureGuard` (403 on CE/EE), no session, own per-IP throttler bucket (same limits). Saves `instance_id` +
  `email` with `organization_id` null; never accepts a workspace id, does no lookups. Sender is unverified: treat
  `email` and `instance_id` as hints, never auto-mail them.
- Insert-only: no read/update/delete route, and the service never injects a data-source repository, service, or
  credentials — it writes only its own table and reads only the `metadata` row id.

## Related modules

- `data-queries` — queries belong to a data source; `DataQueriesUtilService` is registered inside this module for option parsing.
- `app-environments` — `AppEnvironmentUtilService.getOptions()` is the canonical per-environment options read path.
- `encryption` — `CredentialsService` / `EncryptionService` for credential storage and column decryption.
- `organization-constants` — workspace constants/secrets resolved into options at runtime.
- `group-permissions` / `ability` — granular usable/configurable data-source permissions feeding `allGlobalDS` and CASL.
- `plugins` — plugin manifests/operations; `PluginsRepository` + marketplace plugin services.
