# tooljet-db module

Owns ToolJet Database (TJDB): user-created Postgres tables scoped to a Workspace, exposed to
Builders as DDL/DML actions and to running apps as a PostgREST-backed data source.

## Domain terms

- **Internal table** — the logical table a Builder creates and names; one row in `internal_tables`,
  identified by a UUID that outlives any environment or branch.
- **Relation** — the physical table a logical table resolves to in one (environment, branch); one
  row in `internal_table_relations`, holding `configurations` (column metadata) for that instance.
- Five names for one table, each read by a different layer: **display name** (`tableName`), **logical
  id** (`internal_tables.id`), **portable id** (`internal_tables.co_relation_id`, git-sync's identity; a
  migration's own `internal_table_migrations.co_relation_id` is a different id), **relation id**
  (`internal_table_relations.id`, the actual Postgres table name), **schema**
  (`workspace_<organizationId>`, the tenant boundary).

## Key files

| File | Role |
|---|---|
| `services/relation-resolver.service.ts` | Resolves (logical id, environment, branch) → relation id. |
| `services/postgrest-proxy.service.ts` | Rewrites every table reference in a PostgREST request through the resolver before forwarding. |
| `services/tooljet-db-table-operations.service.ts` | DDL actions (`create_table`, `join_tables`, `view_table`, etc.) — the `perform()` dispatch table; also `applyMigrations` (replay). |
| `services/tooljet-db-data-operations.service.ts` | Row-level actions (`list_rows`, `create_row`, `update_rows`, `delete_rows`). |
| `services/tooljet-db-migration-recorder.service.ts` | Migration chain bookkeeping: `record`/`confirm`/`discard`/`adjudicatePending`/`assertSettled`, and the raw SQL claim/finish. |
| `services/tooljet-db-environment-assignment.service.ts` | Rollout migration B: re-points a migration-A relation to the highest-priority environment and clones a development twin; migration B2 (`assignMissingEnvironmentTwins`) clones a twin into every other environment. Also owns the two org-scoped read routes. |
| `services/tooljet-db-promote.service.ts` (CE stub, real logic in `server/ee/tooljet-db/services/`) | `POST .../table/:tableId/promote` — computes and replays the missing migration set into the next-priority environment. |
| `helpers/table-schema-snapshot.ts` | Introspects a relation's current shape; shared byte-identical between the recorder and baseline synthesis. |
| `helpers/row-default.ts` | Pure checks and SQL for `POST table/:tableId/rows/default` (`setCellToDefault`): `UPDATE … SET col = DEFAULT` for one row, because a PostgREST PATCH cannot say `DEFAULT`. The column must have a default and `where` must be exactly the primary key (never a partial key). Runs the UPDATE as the workspace's own database role (admin manager only without SQL mode), because a default expression runs with the executing role's rights; the physical table is the workspace's own relation (like bulk upload); ability `SET_ROW_DEFAULT` = who may use the proxy as a builder (never a data query). |
| `helpers/foreign-key-parents.ts` | Pure: pairs a migration's request foreign keys with the same keys in its own `resulting_schema` and returns the relation each was bound to. Fails closed (no match, or two parents) - never falls back to the name. |
| `helpers/foreign-key-parent-lookup.ts` | `findForeignKeyParents`: relation id -> table (`co_relation_id`, name, `deleted`), dropped tables included. One query for replay and for the promote listing. |
| `helpers/reconcile-columns.ts` | Mints a uuid for a raw-SQL-introduced column after DDL runs. Kept out of both callers' files — an inter-file import between them previously broke NestJS DI non-deterministically. |
| `controller.ts` | `/proxy/*` (PostgREST passthrough) plus the DDL/DML REST endpoints. |

## Edition split

- EE override: `server/ee/tooljet-db/` — `TooljetDbRelationResolverService` extends CE to swap in
  EE's `AppEnvironmentUtilService` (licence gate lives in `resolveEnvironmentId`, shared by both editions).
- The resolver is real logic in CE, not a stub — a stub would leave CE with nothing to resolve
  `perform()`'s table references to.
- Every service in `module.ts`'s `getProviders(...)` needs a same-path file under
  `server/ee/tooljet-db/services/` (even a pure `super()` forward) — `getImportPath()` swaps the
  whole services base path at once, and an omission only fails at EE/Cloud bootstrap.

## Invariants & gotchas

- **`internal_table_relations.id` and `internal_table_id` are unrelated in general** — a table's first
  relation (migration A's, or the development relation `create_table` makes) satisfies
  `id === internal_table_id`, so a release rolled back to still finds the physical table; promoted
  relations and migration B's development twins mint their own id. That equality is also migration B's
  idempotency discriminator. A physical table name always comes from the resolver, never a logical id.
- `configurations` (column metadata) lives on the relation row, not `internal_tables` — it's per
  (environment, branch).
- **Transition release:** `internal_tables.configurations` still exists for the previous release. App
  code never reads or writes it: the `trg_mirror_relation_configurations` trigger copies every write on
  an `id === internal_table_id` relation into it, and a later release drops both.
  `co_relation_id` is nullable with a `gen_random_uuid()` default instead of NOT NULL. After a
  rollback the previous release reads each table's `id === internal_table_id` relation: the
  development data of a table created after the upgrade, and the production data of a table migration B
  moved. Production data of a table created and promoted after the upgrade is orphaned, not deleted.
  Tables dropped after the upgrade are only soft-deleted, so the previous release lists them again with
  no physical table behind them (accepted); the substrate schema's `down()` removes them.
- **No relation at all** (async data phase before migration A commits, or a table the previous
  release created during a rollback): the resolver serves the table from its own id in every
  environment, with `internal_tables.configurations` (`tablesWithoutRelations`). DDL on such a table is
  not supported.
- Both proxy entry points (`PostgrestProxyService.proxy()`/`.perform()`) funnel through
  `resolveAndRewrite()`. Known third path: `server/ee/external-apis/service.ts`'s
  `exportTjdbTableAsCSV` calls PostgREST directly (needs `Accept: text/csv`); it resolves the
  relation id itself via the resolver — keep that if you touch it.
- **App-facing result shape is a contract:** data queries (`TooljetDbDataOperationsService.run()`) return SQL
  rows as `data.results` and join rows as `data.result`; apps bind to these. `sqlExecution()`/`joinTables()`
  return raw rows for internal callers (dashboard). Change the app shape only by adding a key, never by moving one.
- **A dummy** (`internal_tables.is_dummy`) is a row a query names for a table that never arrived: git's
  `co_relation_id`, name `unresolved_<co_relation_id>`, no relation. It is never a table: `liveOnBranchSql`,
  `tablesWithoutRelations`, the table limit and count, and co_relation_id lookups leave it out,
  `findForeignKeyParents` calls it `deleted`, and adding it to a branch is refused. A new reader of
  `internal_tables` must exclude it.
- **A table that arrives fills its dummy**, on the same row, so saved queries work unedited. `createTable` takes
  `coRelationId` or `fillTableId` as its own argument, never in `params` (requests supply those, and they are
  recorded): callers reach it through `createArrivingTable` and `fillMissingTable`. The `co_relation_id` is written
  with the row; `fillMissingTable` looks again under the lock, and commits on its own. An import fills dummies before
  it attaches anything or writes in its shared transaction.
- **What a file may do with a table dropped here** depends on `source` (`bulkImport` / `import`, required). With git
  sync, dropped means this branch dropped it (`findTablesDroppedOnBranch`), not that the row is soft-deleted: a
  person's import then makes a new table with a new `co_relation_id` each time, and a git import maps its queries to
  the dropped row and creates nothing. A row soft-deleted without this branch dropping it is apart from a person's
  import too, while a git import adds a new row under the file's `co_relation_id`. A person's file with a key to a
  table dropped here that it doesn't make anew is refused before anything is added. Without git sync a person's
  import ignores soft-deleted rows: the new table takes the file's `co_relation_id` and the next import reuses it.
- **An app import from git leaves every table id its queries name with a row** (`withWorkspaceTables` in the app
  import/export service): a live table before a dropped one, else whatever `createMissingTableRows` adds (nothing in
  CE). Queries store the local row id.
- A request naming a missing table (no live relation on the branch) is answered by `describeMissingTables`: which
  table and what to do, never a `_<table id>` suffix or `unresolved_`, and nothing about another workspace's id.
  `GET .../tables/missing` (ability of table dependents, it names apps) lists those the branch's queries use; CE
  returns none. Query references to tables are read by `collectTjdbTableRefs`
  (`import-export-resources/tjdb-table-refs.ts`), which sees join fields, sort, aggregates and group-by too.
- `run()` honours `context.signal`: PostgREST ops cancel their `got` request, SQL mode runs on one query runner and
  `pg_cancel_backend`s it on abort. Join and bulk ops ignore it. No signal: no cancel.
- Fail-closed: a uuid this workspace doesn't own is always 404. An owned-but-unpromoted uuid is 404
  in the URL path (doesn't exist here), 400 in an embedded querystring reference (malformed request).
- **Five independent resolution seams**, each wireable to `environmentId` — a miss silently resolves
  to development in the standard path. When `TOOLJET_DB_PROXY_LEGACY_COMPAT=true`, the HTTP proxy
  admits signed-in workspace members (and the table list, limits and single-table schema reads) and uses the workspace default for omitted `environment_id`
  when multi-environment is licensed. Unlicensed workspaces resolve to development.

  | Seam | Where | Reached by |
  |---|---|---|
  | Proxy path | `PostgrestProxyService.resolveAndRewrite()` | `list_rows`, `create_row`, `update_rows`, `delete_rows` |
  | Table-name resolve | `TooljetDbTableOperationsService.resolveTable()` | `sql_execution` |
  | Table-id resolve | `TooljetDbTableOperationsService.resolveTableById()` | both bulk ops' write target |
  | View-table shape read | `viewTable()` (`perform('view_table', ...)`) | `bulk_upsert_with_primary_key`'s shape check |
  | Join resolve | `TooljetDbTableOperationsService`'s join-table resolution | `join_tables` |

  DDL (`create_table`, `edit_table`, etc.) resolves with no environment — schema edits are development-only.
- `bulk_upsert_with_primary_key` resolves its write target (`resolveTableById`) and shape check
  (`view_table`) independently — both must receive the same `environmentId`, always change together.
- `joinTable` falls back to the `TOOLJET_DB_USER` admin role when SQL mode is disabled (Cloud) — an
  over-privileged DB role, not an unvalidated identifier (from/join tables are still workspace-checked).
  Because of that role, nothing from the query options is pasted into join SQL unchecked: JSON paths
  must fit `formatJoinsJSONBPath`'s grammar, column names may not contain `"` (`joinColumn`),
  operators and AND/OR come from allowlists, and left-hand values are bound like right-hand ones.
  The join names tables unqualified, so it relies on the role's `search_path`.
- Every table reference reaching a query builder must be workspace-validated first — same-shape leak
  as the proxy path if skipped.
- Column defaults reach DDL on the admin connection as raw SQL (TypeORM `default`), so every string
  default is a `pg` `escapeLiteral` literal: `addQuotesIfString` (text) and the DTO's
  `formatTimestamp`/`formatJSONB`. `view_table` reverses it (outer quotes off, `''` → `'`) — change
  the two together. SQL mode's privilege checks bind their values, and refuse any schema that isn't
  the workspace's before querying (`validateSchemaAndTablePrivileges`).
- The DTO's `column_default` transform runs `sanitizeInput` on every default, and sanitize-html throws
  on a boolean (since 2.18, htmlparser2 12). A JSON boolean is turned into `'true'` / `'false'` first
  (`stringifyBoolean`), the strings `validateDefaultValue` and the boolean `Match` expect.
- DDL ops (`create_table`, `drop_table`, `edit_table`, `add_column`, `drop_column`, `edit_column`)
  split `normalize*`/`apply*`: `normalize` resolves names→ids and mints every column uuid (the only
  place `uuidv4()` happens outside raw SQL); `apply` only writes DDL/`configurations` for the one
  relation it's handed. Exception: `editColumn`'s `writeThroughColumnConfigurations` (settings-only,
  fans out to every relation sharing that column uuid) lives in the handler, between `normalize` and `apply`.
- `column_default` on the column DTOs is typed `string | number | boolean`, but `MatchTypeConstraint`
  only accepts the strings `'true'`/`'false'` for a boolean column. `validateDefaultValue` normalizes a
  real boolean, and `sanitizeInput` passes booleans through untouched (sanitize-html parses text and
  throws `this.buffers[0].slice is not a function` on one). A raw boolean default used to 500 the whole
  create-table/add-column request; the dashboard never hit it because its inputs send strings.
- A timestamp default of `now()`/`current_timestamp` must reach the DDL unquoted (`isTimestampExpression`,
  shared by the DTO's `formatTimestamp` and `prepareColumnListForCreateTable`). Quoted, Postgres
  evaluates it once at DDL time, so every row gets the table's creation instant instead of the insert time.
- `drop_table` removes the table from one branch: it sets `dropped_at` on **every** environment's relation of that
  branch and drops those physical tables. A replayed drop (`applyMigrations`) does so for the replayed relation only.
  `retireRegistryRow` then soft-deletes `internal_tables` only when no branch has a live relation, and suffixes the
  registry name (`<name>_<table id>`) when the default branch has none. It locks the registry row first, so drops on
  two branches can't each see the other as live.
  A rename takes the same lock, and a drop re-reads its relations under it. The foreign-key blocker checks inbound keys into the branch's
  relations (`findRelationIds` → `findForeignKeyDependents`); the migration is still recorded against development.
  The resolver's raw joins add `deleted_at IS NULL` by hand since raw SQL skips TypeORM's automatic
  filter. The `(organization_id, table_name)` unique index is partial, so a dropped name is
  immediately reusable.
- A **leftover** is a table git dropped that higher environments still hold: its development relation is dropped and
  has `dropped_in_git`, set only by a pull that finished a history ending in the drop, and cleared by the next pull
  whose history no longer does or can't be read (the request's preflight too, so also when it refuses) and by every
  revive. `viewTables` marks it `dropped_in_git`; `DELETE .../tables/:tableId/leftover` (`dropLeftoverTable`) rechecks
  under the registry lock and drops the live relations, recording and pushing nothing. The edit guard lets it through
  on a synced default branch because it has no live development relation.
- Promote first runs `reviveDroppedRelation` (EE) on its target: under the registry lock, a relation marked dropped
  loses its leftover physical table and applications so the chain replays from the start. A live one is not touched.
  A dropped table or source relation is a 409.
- A history can drop a table and create it again. Replaying the create or baseline first brings the relation and
  registry row back (`restoreDroppedRelation`), in the DDL's transaction, keeping the applications; a name taken
  meanwhile becomes a temporary one. Only if the change applied last to the relation is a drop of that history (and, above
  development, the table is live in development on the branch): otherwise someone dropped it, and it is a 409.
- `viewTables` (the table list, `GET .../tables`) returns `migrationSync` per table, for the dots in the frontend list: `pending_in_development` when development holds migrations the next environment lacks, `pending_in_staging` when it does not but production lacks what development or staging hold, else `null` (also `null` with fewer than two licensed environments). The rule is `computeMigrationSync` (`helpers/migration-sync.ts`, pure, unit-tested): sets of confirmed migration ids per environment in priority order, never counts, and an environment with no relation counts as having applied nothing, so a table never promoted is `pending_in_development`. The ids come from one query over `internal_table_migration_applications` for every relation (not `computeMissingMigrations` per table and environment), counted only for the table the migration belongs to.
- Git sync (EE) works per branch. Push writes the branch's own name and `dropped_at`, never the registry's
  `_<table id>` suffix. Pull and import put a table onto a branch with `attachToBranch`, which also revives a
  dropped one; a second `create_table` for the same `co_relation_id` would fork its history, so a table another
  branch holds is added by replaying that history (`attachExistingTable`). Recorded schema snapshots name the
  default branch's relation of each FK parent (`preferDefaultBranchParents`).
- Adding a table to a branch is one critical section: `withAttachLock` (session advisory lock per table and branch,
  try-only, a second caller gets 409) from the presence check through replay and undo. `attachToBranch` requires that
  lock and a transaction, and refuses a relation that has a confirmed application or a physical table. A live
  relation with neither is a stopped attach; replay resumes it. So does one that is `pull_unfinished`, not `is_synced`
  and holds nothing the source lacks. App push attaches such a table again before it writes it. A built one is
  settled first (`assertSettled`) and finished only from another branch: its own higher environments hold copies of
  what it already has.
- Order: attach lock, then the registry row (`lockRegistryRow`), then TJDB DDL. An undo commits the app database
  before dropping the physical table, and restores only the values the attach wrote.
- A table is taken off a branch only by the attach that added it, while it still holds the attach lock. A later
  failure (the app import, a child table) leaves it: another request may be using it. The attach keeps it too, marked
  `pull_unfinished`, when a raw SQL line of its history has a transaction number here: that SQL may have changed other
  tables, and taking the table off would run it again.
- A pull changes the pulling branch's relations only, and never drops one that is not `is_synced`: the user drops it.
  Bringing an app, module or workflow from git pulls only the tables it needs and drops none; a workflow's tables are
  also added to the default branch where it lacks them.
- `internal_table_relations.pull_unfinished`: a pull or an attach added the table to this branch and its history hasn't
  run to the end. Cleared by whoever finishes it, or by a drop; an attach sets it before its replay and gives it the
  source's value after. A pull's table is also `is_synced`, and only a pull finishes it. A copy of the table onto
  another branch carries it; tables made here never set it. An app pull treats such a table as absent, except
  where it fills default from another branch's checkout; it is never taken off the branch for that, since its SQL may
  already have changed other tables.
- `internal_table_relations.is_synced`: true once the relation's chain was pushed to git; `record()`/`recordRawSql()` reset it to
  false on any authored migration (pending included). Promote/replay never touch it; only the workspace push sets it true.
  The push leaves out a relation that is `pull_unfinished`, not `is_synced`, while every line applied on it is applied
  on a live relation of another branch: a stopped attach, whose partial history would replace git's.
  `viewTables` returns the development relation's value as `isSynced` (`is_synced` on the wire).
- `findDependents` (the drop blocker and `/dependents` warning) scans every non-stub version of every app
  type, drafts included - `apps.current_version_id` is the *released* version and `released_at` is never
  written, so filtering on either hid drafts. Matches `options.table_id`, join tables (incl.
  `join_table.from.name`) and SQL-mode queries by table name (`tableNamesInSqlQuery`). Superseded versions
  still count, so a table can stay undroppable until the old version is deleted; the dependents entry
  names the app and its queries, not the version.
  On the default branch it also scans live Query Library saved versions and drafts (runs never leave that
  branch); each library query is one entry of type `library-query`, its `queries` the version/draft names.
- "Owned table, not in this (environment, branch)" is always worded by `tableNotInEnvironmentMessage`
  (`relation-resolver.service.ts`) and names the table, never its logical id - `getRelation()`, the proxy,
  join and `resolveTable` all route through it.
- The migration compiler's SQL (`compile()`) is display-only: history drawer, promote preview, raw-SQL
  response. Nothing executes it; replay re-runs the structured action instead.
- Baseline rows have no name/description in the DB (Migration A and `repairBaseline` write none), so
  `getTableMigrations` derives them on read (`baselineLabel`; a stored value wins) and compiles their
  SQL from `resulting_schema`, not `payload.ddl` (replay DDL: `{{self}}` placeholders, sequence
  statements). A foreign key's target is a physical relation id, resolved to a table name through the
  relation with `withDeleted` (a table dropped after the baseline still appears in it). The SQL is
  reconstructed: ON DELETE/ON UPDATE are not in the snapshot and are omitted.
- **Every environment gets a baseline twin (migration B2).** B only cloned development, leaving Staging with no copy of a
  table whose data sits in Production. `assignMissingEnvironmentTwins` (migration `TjdbRolloutMigrationB2EnvironmentTwins`) gives
  every environment below production an empty `LIKE` twin with the baseline applied (FK baseline replayed in a second pass), keyed
  on B's output shape (`id === internal_table_id` at the highest-priority environment). B is shipped and never edited, so B2 runs
  after it: in the same run for a workspace not yet upgraded, alone as a backfill for one B already ran for. Re-run safe (an
  environment already holding a relation with its physical table is skipped untouched); `down()` drops every relation strictly between development and production of a B-shaped
  table (including one promoted into before B2 ran - indistinguishable), never a post-rollout table's, and runs before B's `down()`. `materializeTwin` is the one place a twin is built (the
  physical copy itself is `helpers/clone-table.ts`, shared with branch creation) -
  B calls it for development only, so B's own `down()` still removes everything B created. Tables created after the rollout stay
  development-only until promoted (promote's `computeMissingMigrations` then replays only what the twin lacks).
- Licence lapse and migration-B tables: when an unlicensed table resolves to development while its
  migration-B relation (`id === internal_table_id`, re-pointed above an empty development twin) sits at a
  higher priority, the data is not in development. **Every caller is served the development twin, no 403**
  (dashboard, editor runs, Preview, released apps, workflows, AI, external API, templates): a lapsed workspace
  has one environment, like data sources falling back to their development config. The data returns on
  renewal; schema edits made on the twin meanwhile promote upward normally. `resolveWithNotice()` reports the
  situation and the dashboard `proxy()` sets `X-TJDB-Notice: data-in-higher-environment` (exposed to the
  browser) so a client can say where the data is. A table created after the rollout and promoted keeps its
  data in development (promote replays schema only), so it never sets the flag.
- A lapse still lets a workspace export data from staging or production (dump prod to dev before leaving
  multi-environment); everything else in those environments is locked. `resolve()` takes `{ readOnly: true }`,
  which lets a request name an environment the licence no longer covers. Only the HTTP `/proxy/*` route
  (GET/HEAD: row count and CSV export) passes it. `view_table`, App queries (`perform()`), `sql_execution`,
  joins and bulk ops never do, so they still refuse. `view_tables` and `table/:tableId/migrations` keep listing
  an unlicensed environment that still holds a relation so the export picker can offer it; empty ones drop out.
  The frontend flags it `enabled: false` and, like the App Builder, locks it everywhere except that picker.
- **Promote never leaves a ghost relation.** `has_relation` (and the resolver, and the app-promote block)
  mean "a relation row exists", so a row with no table behind it reads as "available in staging".
  `promote` therefore (1) rejects with 400 `Promote "<parent>" first` before creating anything when a missing
  migration references a table with no relation in the target (`referencedTablesOf`: FK parents as the relations the
  migration's own `resulting_schema` says they were bound to, baseline/raw-SQL `refs` by co_relation_id; a raw-SQL `{{table.<name>}}` is recorded in `refs` as `table.<name>` -> co_relation_id, and an older migration without that entry is found by name from its SQL) - all-or-nothing on FK order; (2) if replay still fails, deletes the
  target relation only when no physical table backs it (`discardRelationIfNothingMaterialized`) - a relation
  backing a real table is never deleted, its id is the physical name. The frontend refetches tables and migrations on a failed promote too.
  The reference lookup is `findUnpromotedReferences` (CE, `tooljet-db-promote.service.ts`); the EE gate and the app-promote dialog's table list (`orderByDependencies`, parents first) both call it, so they cannot disagree on what a table is waiting on.
  Tables that reference each other cannot be promoted in any order: `orderByDependencies` returns them as `cycles`, the dialog disables promote, and the EE gate says so when two tables reference each other directly (a longer loop still gets "promote X first" there). Promote replays a table's whole missing chain, so dropping one foreign key does not get out of a cycle.
- **No per-environment access control.** TJDB has no environment permissions yet: admins and Builders reach every
  environment. `promote` / `promote/preview` gate on licence only - never on the app's granular `environmentAccess`.
- HTTP `/proxy/*` serves only admins/builders (dashboard, App Builder editor). App queries reach
  PostgREST in-process (`.perform()`), never through this route, so anyone else needs a data query of
  their own workspace to pass `FEATURE_KEY.PROXY_POSTGREST`. That data query only opens its own
  `table_id` (path, embeds and filter prefixes; no `${name}` placeholders) and its own operation's
  method (`list_rows` GET/HEAD, `create_row` POST, `update_rows` PATCH, `delete_rows` DELETE);
  any other operation never opens the proxy (`isProxyRequestWithinDataQuery` in `ability/index.ts`).
- `internal_table_migrations.resulting_schema` and `internal_table_migration_applications.applied_at`
  are both NULL until `.confirm()` (raw SQL: `.finishRawSql()`) fills them together; `.discard()` deletes both rows.
  `.adjudicatePending()` is the crash-recovery sweep (ignores anything younger than 1 minute, so an
  in-flight sibling request's own pending row isn't discarded as crashed). Lines with a transaction number are
  settled first, at any age (see "Raw SQL runs once").
- Column names, types, defaults and foreign keys are validated (`helpers/column-definition.ts`) on the
  values handed to TypeORM, for requests, import and replay alike. A new path that builds a `Table`,
  `TableColumn` or `TableForeignKey` calls it there. A refused value is a 400. Every
  `apply*` that changes an existing table also calls `assertExistingNames` first (drop table excepted).
- A pulled `baseline` line's payload is rebuilt from the recorded schema (`rebuildBaselinePayload`), after that
  schema passes the checks above; the `ddl` in git is never stored or run. A line today's synthesis writes comes back
  byte for byte, so changing what `buildCreateTableDdl` / `buildForeignKeyStatements` write changes the file at the next
  push. An older line with serial columns both with and without a space in the name does not: the next push rewrites it.
  Refused too: names and defaults holding `{{...}}` or a quoted `workspace_<uuid>`, which replay would rewrite, and
  foreign key names holding `;` + newline, which replay splits on. A `nextval` default names its schema quoted.
- FK identity is structural, never the constraint name (Postgres names constraints per-relation).
  `create/update/deleteForeignKey` convert to an `FkSpec` in `normalize`, re-resolve it to whatever
  constraint matches on the target relation in `apply` (`resolveFkConstraintName`, backed by
  `fetchForeignKeys`) — never trust a captured name. No FK sibling in the same (environment, branch) fails closed.
- `perform()`'s recorder wiring is uniform except `create_table`, which records inside its own
  still-open transaction (no table id exists to record against beforehand) and needs no `discard()`.
  FK ops thread `migration` explicitly to `apply*` instead of sharing the other six's try/catch.
- **`applyMigrations(migrationIds, targetRelation, connectionManagers?)` replays a chain into a
  different relation, reusing the same nine `apply*` methods.** One application row per migration,
  committed/confirmed per migration in order (raw SQL: confirmed by its own `finishRawSql`) — resumable, never skips already-confirmed rows. Dispatch
  is three-way: `baseline` → `replayBaselineMigration`, `raw_sql` → `replayRawSqlMigration`, else →
  `replayStructuredMigration`. No `uuidv4()` on replay — uuids come from the migration's own
  `resulting_schema`. FK ops replay against a never-persisted stand-in `InternalTableMigration` so
  their internal confirm/discard become no-ops. Migration A's baseline DDL uses `{{self}}`/`{{ref_N}}`
  placeholders (resolved via `refs`/`resolveSiblingByCoRelationId`) and rewrites any `serial` default
  to a `{{self}}`-derived sequence — never bakes in a physical relation id. A baselined FK's target is a
  physical relation id; `buildForeignKeyDdl` maps it through `internal_table_relations` to the table's
  `co_relation_id` (a promoted or twin relation's id is not an internal table id), falling
  back to reading it as an `internal_tables` id for Migration A's not-yet-inserted targets.
  Known gaps: replay's `edit_column` never re-applies `writeThroughColumnConfigurations` (only the
  inserting migration's display settings survive); `targetRelation` and any FK sibling must already be
  committed/visible (a crash before `applyMigrations` runs is self-healing via retry, not stuck); a
  replayed `serial` column always starts its sequence at 1 (fine for schema-only replay).
- Workspace connections (`createTooljetDatabaseConnection`) log in as the workspace's role, also when
  `TOOLJET_DB_URL` is set: the driver prefers the URL's login, so the helper puts the role's login in the URL.
  With SQL mode off there is no such role and the URL's login stays.
- A physical table is owned by `user_<organizationId>`, never the TJDB admin —
  `transferTableOwnershipToTenant` runs after every physical `CREATE TABLE` (`applyCreateTable`,
  migration B's `LIKE`-clone, `replayBaselineMigration`); Postgres requires ownership, not a grant, to
  run DDL as the tenant role. On managed Postgres the admin is not a superuser, and a non-superuser
  can only hand an object to a role with CREATE on its schema: the helper grants CREATE for the one
  `ALTER ... OWNER TO` and revokes it in the same transaction. CI runs as a superuser, which skips the
  check; `tenant-ownership-transfer.spec.ts` reproduces it with `SET ROLE`.
- **Raw SQL runs once.** The SQL commits in the ToolJet Database and is recorded in the app database, and the table
  can't say whether arbitrary SQL ran. So `internal_table_migration_applications.tjdb_transaction`
  (`<server id>:<txid>`) is saved, committed, before the SQL runs, and `txid_status` answers later.
  - Order, for new SQL (`recordRawSql`: migration with NULL `resulting_schema`, application pending) and replay
    (`claimApplication`: an upsert that fails if the row is claimed or applied): `transactionClaim` (reads the number,
    then makes a logged write on the admin connection so a crash can't hand it out again) → record/claim → SQL →
    `SET synchronous_commit = on` → COMMIT → finish. New SQL (`finishNewRawSql`) still asks for the status: one that
    ends in its own `ROLLBACK` commits nothing, is discarded and answers 400. A replay whose COMMIT returned is
    finished (`finishRawSql`), since older recorded SQL may do that and has to run once.
  - `recordRawSql` takes the registry row (`lockRegistryRow`) and refuses a dropped table. It can't deadlock with a
    drop: the SQL's own transaction has read only catalogs by then, so the drop has nothing of it to wait for. Keep
    the line recorded before the SQL runs, and touch no user table on that transaction before it.
  - `finishRawSql` is the only writer of a raw line's columns and `applied_at`: under the relation's lock, once. It also
    updates `configurations` on the relation object it is given.
    A column the SQL added takes its id from the line's own `resulting_schema` on replay; only authoring mints one.
  - Settling: committed → finish; aborted → discard (replay: the application; new SQL: the migration); in progress,
    unknown (Postgres answered: other server, too old, not reached yet) or unreachable (it couldn't be asked) → left
    pending, never guessed.
  - Every change to a table (structured handlers, new raw SQL, `applyMigrations`, promote, pull) calls
    `assertSettled` before it loads what it will save, and refuses while a claimed line is left: a line recorded on top
    of an unsettled one gets it as parent, and push then fails. Opening a table settles and never refuses.
  - A discard matches the `tjdb_transaction` it read (none by default), so it can't delete another run's claim.
  - Unknown: check the table in the ToolJet Database (`TOOLJET_DB`), then write the outcome on the line in ToolJet's
    application database (`PG_DB`); the next open or change settles it.
    `UPDATE internal_table_migration_applications SET tjdb_transaction = 'committed' /* or 'aborted' */ WHERE
    migration_id = '<id>' AND relation_id = '<id>' AND applied_at IS NULL AND tjdb_transaction = '<claim>';` (the
    server log prints both statements, when Postgres answered that it can't tell, not when it couldn't be asked).
  - Drop: refused while a line is running on any environment or can't be asked about, allowed while unknown. Both are checked again under the
    registry lock, with a refusal for SQL recorded after the drop's line. It deletes unsettled new SQL; a claimed
    replay line stays, git has it. `chainTail` skips unsettled new SQL. `discard` moves a line's children to its parent.
  - Push writes a claimed, unconfirmed line only if git already holds it or the table is dropped.
  - Not covered: SQL with its own `COMMIT`; a ToolJet Database failover to a replica that lost the last
    seconds while a line was claimed; two changes to one table at the same moment.
- Revert's destructiveness check has two separate discriminators: `add_column` is read off the
  payload directly; a type change is detected via `findTypeChangedColumns` (diffs `resulting_schema`
  against its predecessor, by column uuid) since the payload only records the type changed *to*, and
  this also catches a type change made through `raw_sql`.
- `reconcileColumns` (`helpers/reconcile-columns.ts`) is the one place a column uuid is minted outside
  `normalize*` (raw SQL has no normalize pass). Kept standalone — see Key files.
- Two org-scoped read routes on `TooljetDbEnvironmentAssignmentService`: `baseline-report`
  (`listBaselineErrors`, not licence-filtered — inner-joins relation→environment) and
  `table/:tableId/migrations` (`getTableMigrations`, licence-filtered like `view_tables`). Known
  accepted gap: a relation created while licensed still shows in `baseline-report` after the licence
  lapses — route is admin-gated and repair-oriented.
- `repairBaseline` synthesizes from the highest-priority relation but records and confirms the
  baseline on every sibling relation that has a physical table (twins are structural clones). A
  twin left with no applications reads as "nothing applied" to promote. When no relation has a
  physical table it returns 400 rather than record a migration nothing applies.
- **No orphan migrations:** every `internal_table_migrations` row has at least one application row.
  Deleting a relation cascades to its application rows. `deleteMigrationsWithoutApplications`
  (`server/ee/workspace-branches/tjdb-migration-cleanup.util.ts`) sweeps the whole workspace; branch delete
  removes only the migrations the branch's relations had applied.
- Deleting a git branch, or failing to create one, goes through `dropBranchTables`
  (`server/ee/tooljet-db/services/branch-tables.ts`) inside the app transaction, before the branch row is
  deleted; a delete that skips it leaks physical tables. It commits the `DROP TABLE` (no `CASCADE`) on the
  ToolJet Database first, so an app-DB failure leaves rows a retry can finish. It also repoints
  `resulting_schema` foreign key parents away from the doomed relations. The same `DROP` names every
  `uuidv5(table id, branch id)` of the workspace, deleted tables included, that no relation on the branch holds: a
  copy a lost app commit left behind would otherwise hold a foreign key into one of the branch's tables and fail the
  drop on every retry. A later pull can give that table a relation under another id, so having a relation does not
  rule a leftover out.
- Merging a branch into the default branch (`reconcileDefaultBranchName`, `server/ee/git-sync/default-branch.util.ts`)
  moves no table: it calls `dropBranchTables` with `keepRegistry`, and default gets the tables from git on its next
  pull. `keepRegistry` soft deletes a table only that branch had, so the pull revives it under the same id, which the
  apps moved onto default still name. The merge is refused, before any write, while a live relation of the branch is
  not `is_synced` and has a change that would be lost. With no live relation on default, any migration on it counts.
  With one, only a migration the branch authored that default's relation lacks: not a baseline and not one authored on
  default, which default may have swapped for git's history under an untouched copy. Unconfirmed applications count.
  A drop on the branch that never reached git does not refuse it: the database does not record whether git's copy
  still has the table. The restart and env config save paths log a refusal; a save that hits a lock says "try again".
- `lockBranch` (`branch-tables.ts`) is taken before anything is read to destroy a branch: it holds off new relations
  and migrations on it, and sets `lock_timeout` for the transaction. The timeout is required: `edit_table` and
  `drop_column` hold the registry row on one connection while `record()` inserts on another, so they and a
  transaction that holds the branch and wants that row wait on each other with nothing for Postgres to detect. The
  branch transaction gives up and is retried; the edit goes through.
- Creating a git branch brings tables in this order: git's chains, then `cloneDefaultTablesToBranch`
  (same file) for default branch tables git has no folder for, then the legacy per-app files - which would
  otherwise record a second `create_table` for a table default already has. A copy has no rows, shares default's
  migration ids (so a later merge replays nothing), has sequences of its own (`<id>_<column number>_seq`, the rest
  of the default unchanged) and gets its foreign keys from the source's constraints, not from snapshots. Never copy
  a table default has not placed: its first relation anywhere hides it on default. The copies are added and removed
  inside one uncommitted app transaction, under `pg_try_advisory_xact_lock` on the attach key; ToolJet Database
  commits first under relation ids `uuidv5(table id, branch id)`, so a rerun drops what a lost app commit left.
  It looks for leftovers as branch delete does, because a leftover's foreign key can hold another in place. If they can't be dropped, the tables are reported as
  not copied and the pull goes on.
- The copy takes `SHARE UPDATE EXCLUSIVE` on a source table before reading its configurations and history, and
  fails that table if a migration on it is unconfirmed. That covers edits committing the app database first. An
  edit committing ToolJet Database first (`edit_table`, `drop_column`, `edit_column`) must take `lockRegistryRow`
  before its DDL; a new one has to do the same.
- A table failing to pull or copy does not fail branch creation: the job data keeps the list for the
  notification, and `lastSyncedCommit` stays unset so a pull is not skipped as up to date (a push does
  not set it while it is unset). A pull of a non-default branch with no `lastSyncedCommit`
  copies again; a table with any relation on the branch, dropped too, is skipped. There a failed copy is reported
  the same way and the rest of the pull goes on; a failure in git's tables still stops it.
- Branches in use at upgrade (`created_by` set, or an app version on them) get the same empty copies from data
  migration `TjdbCopyTablesToExistingBranches`, with nothing from git. A failed table or branch clears that branch's
  `last_synced_commit`, so its next pull copies what is missing. It calls the copy without attach locks: they last
  to the end of the run's transaction and would fill the shared lock table. Its `down()` removes every relation
  whose id is `uuidv5(table id, branch id)`, later branches' copies included.
- The create job gives each attempt its own branch id, saved in `branchIds` before the row is inserted, and saves
  `finished` as soon as the branch is complete (before last-branch, audit and cache), only as the newest attempt.
  Only a same-name row under one of the job's ids, in an unfinished job, may be purged; any other is "already
  exists". The processor re-reads the job data after it gets the workspace lease, and renews the lease while the
  job runs.
- Column, key and constraint names can hold anything (raw SQL renames them): every identifier built into admin DDL
  goes through `quoteIdentifier`.
- `internal_table_migrations.branch_id` means "authored on" and is `ON DELETE SET NULL`: a migration
  outlives the branch it was authored on.
- `internal_table_migrations.co_relation_id` has a `gen_random_uuid()` DB default. The upgrade backfills
  existing rows with `co_relation_id = id`; rows written during the upgrade run get random values.
  NOT NULL lands one upgrade later (cleanup migration).
- Query result keys `<table>_<rest>` are bounded to 63 bytes (Postgres' identifier limit) by
  `boundedAlias` (`services/tooljet-db-result-alias.ts`), which truncates the table part.
- `view_tables`'s per-environment shape adds `has_relation` (no equivalent in the other two routes,
  which imply "no relation" by omission). "Applied on environment X" is always
  `computeMissingMigrations(internalTableId, sourceRelation, targetRelation: null, manager)` — never
  re-derived another way.
- Column type change splits on cast safety: the three lossless widening pairs
  (`integer→bigint`, `integer→double precision`, `bigint→double precision`, `helpers/column-type-change.ts`)
  go through TypeORM's `changeColumn` with no `USING` clause; every other cast is a user-reviewed
  `raw_sql` migration with an explicit `USING`, generated by the frontend
  (`frontend/src/TooljetDatabase/columnTypeChange.js`) — its `lossless` tier must stay in lockstep with the backend allowlist.
- **Every DDL path must `NOTIFY pgrst, 'reload schema'`** (on the DDL's own transaction, not after
  commit) or PostgREST serves a stale cached schema (`PGRST204`). ~15 call sites do this;
  `recordRawSqlMigration` was missed once already. No test coverage — the e2e suite mocks PostgREST
  with Polly.js, so a missing notify doesn't fail a write in tests.
- Raw SQL can't introduce an unsupported column type — `recordRawSqlMigration` snapshots before/after
  and rejects (`assertNoUnsupportedColumnTypes`) if a column *this migration* made new/changed lands
  outside `TJDB`'s type set (pre-existing unsupported columns are grandfathered; a hardcoded relation
  UUID instead of a `{{placeholder}}` escapes the check). `replayRawSqlMigration` is deliberately
  ungated — gating it would block already-recorded migrations from promoting; the intended end state
  is deleting the CE-vs-native-type gate once native Postgres types are added to `TJDB`.
- `applyEditColumn` introspects the column's *current* type rather than being told what changed (so
  replay stays idempotent); `buildEditTableColumnDiff`'s `typeChanged` predates this and still diffs
  the client-supplied `old_column` — don't copy that shape for new code. A type change resets that
  column's `configurations` entry, same as `applyEditTable`.
- Both raw SQL paths (`recordRawSqlMigration`, `replayRawSqlMigration`) set
  `SET LOCAL lock_timeout = '3s'` after `search_path` — the tjdb pool sets `statement_timeout` (60s)
  but no `lock_timeout`, so a migration blocked behind an app query would otherwise burn the whole
  statement budget queued. Ceiling: a rewrite exceeding `statement_timeout` can't change a column type at all.
- Row limit (`getRowsCount`): counts rows in every environment's relation of every non-soft-deleted
  table — per workspace on Cloud, instance-wide otherwise — and skips relations whose physical table
  is missing. Every write path (create_row, CSV upload, bulk upsert, sql_execution INSERT) gates on
  that one total. sql_execution passes its transaction's runner so uncommitted inserts count; only
  the caller's own schema goes through it, since a tenant role can't read other workspaces' schemas.
- CSV upload has one implementation, `TooljetDbUtilService.bulkUploadCsv`; `TooljetDbBulkUploadService`
  delegates to it with the environment and remaining row capacity. Don't fork it again — the two
  copies drifted once (missing CSV fixes on one side).

- `reconfigurePostgrest*` (`helper.ts`) rewrites the tjdb role's `statement_timeout` on every boot from
  `TOOLJET_DB_STATEMENT_TIMEOUT`. It is written as a bare integer of milliseconds (`TO 60000`), never
  `'60s'`: Postgres stores the text verbatim, and tools that manage the role (e.g. Terraform) parse ms only.
  The value is overwritten each boot, so externally managed roles must set the env var to match.

## Related modules

- `app-environments` — owns environment/branch resolution; the relation resolver defers to it rather
  than re-implementing priority-1 pinning or licence checks.
- `git-sync` — `co_relation_id` is git-sync's identity, not this module's; do not repurpose it as an
  environment or relation discriminator. It is unique per workspace among live tables only
  (partial index `organization_id_co_relation_id_unique`): a dropped (soft-deleted) table keeps it,
  and re-importing or pulling that table reuses it.
- A foreign key's parent is identified by the migration's own `resulting_schema`, never by `request.foreign_keys[].referenced_table_name`. That name is the parent's name when the key was created: a rename makes it stale and a new table can take it. Replay (`fkSpecsFromRecordedMigration`) and the promote listing (`referencedTablesOf` / `findUnpromotedReferences`) both resolve relation id -> `co_relation_id`. A dropped parent fails replay with a 400 naming it only while the last line of the replayed history still has the key; the listing leaves it out. Live requests still name tables by current display name.
- **A key to a parent since lost is not replayed.** Lost = the parent has no live relation in the target (environment, branch) and the history itself ends without a key to it (`findLostForeignKeyParents`). `helpers/foreign-key-history.ts` decides that for replay, pull and planner alike: a line counts for what it adds and removes against its `parent_migration_id` line, because the schema of a line made on another branch can still list a key that was removed meanwhile. Never read a table's keys off its last line. Replay leaves the key out of create, edit, FK and baseline lines and skips its later update or delete; a raw SQL line that names the lost table still fails. Pull lets such a parent through too and records it as one of its local relations, or as `git:<co_relation_id>` (`absentParentId`) when the workspace never had it; anything that maps a recorded parent back to a table goes through `parentCoRelationId` or `findForeignKeyParents`, which finds a marker by `co_relation_id`, so the same row works on a branch where the parent is alive and a push writes the same line back. The history is what the relation has, what runs now and `applyMigrations` option `alsoInHistory` (a pull passes git's whole chain there). Attach (import) requires only the parents of the last line.
- **A removed key is told by parent and columns, not by name.** `delete_foreign_key`, `update_foreign_key` and a key-deleting `edit_column` record it as `payload.removes` (parent by `co_relation_id`); older lines are read through the name in an earlier recorded schema. `foreignKeyHistory` answers with `removed` per line, and replay and `adjudicatePending` use it. When the table can't say whether such a line ran, a replayed one is discarded and runs again; one made here stays pending.
- **A pull replays tables in the order their changes were made** (`planTableReplay`, `ee/platform-git-sync/table-replay-plan.ts`), not table by table: pending lines of related tables run in replay order, except that a line waits for the table or column it needs, and a drop for every line that names the table. A revert pair runs when a line between its halves uses it. That is why `sequence` is a clock reading above every other in the workspace (`chainTail`), not a counter per table.
- **A pull refuses before it writes, and goes on around a failure.** A table that can't be pulled is stopped and the rest is planned again: tables that name it are refused, lines that would take away what its SQL or keys still need are held, and after a failed replay nothing is dropped for the rest of that pull. Per group of related tables: attach locks for all, then one transaction that attaches every table and inserts git's rows, then the steps. Afterwards rows that didn't run are deleted, and a table with no confirmed line goes back to where it was. A table that git drops and changes afterwards is refused, whether or not the change is applied here; only `create_table` or a baseline may follow a drop. A drop checks once more under the relation's row lock that no change arrived, pending ones included. The branch's stored tree sha is cleared before the first write, so going back to the previous tree is pulled too.
- **A chain that ends in a drop counts from its first drop** (`readDrops`): later lines are recorded as applied without running. One that uses another table and hasn't run here refuses the table instead, since skipping it would lose that change. A change after a drop that no later drop follows is refused too.
- **A pull never drops a table that holds changes git doesn't have.** What this branch has and git lacks comes from the applied and pending lines (`readHistoryHere`), not from `is_synced` alone; the flag still refuses by itself, because an import can bring a dropped table back without a line.
- **A pull gives names last**, in one transaction. A new table whose name is still taken runs under a temporary one, so never assume a table mid-pull has git's name; the next pull finishes a name that was left, and a push keeps git's name for a table with nothing unpushed.
- A replayed drop first removes the keys into the table from tables of the branch that git no longer keys to it and that hold no change unknown to git (`releaseKeysFrom`, `releasableChildRelationIds`). Any other key stays and the drop is refused naming its table.
- `applyMigrations` seeds `priorSchema` from the confirmed migration ahead of the first missing one (`schemaBeforeFirstMigration`), so an incremental promote replays `drop_column`, `edit_column` and foreign-key updates with the right "before". The predecessor is taken only among migrations with a confirmed application on the target relation.
- `applyMigrations` empties the TJDB runner's `loadedTables` before every line: raw SQL runs on another connection, so TypeORM's remembered columns would be stale, and the next edit would fail or silently change nothing.
- **Replay order is `(sequence BigInt, created_at, co_relation_id)`** (`compareMigrationOrder`), never the row `id`, which is minted per instance. Every instance must replay a forked chain the same way.
- `createPhysicalRelation` is the one place replay creates relation rows; promote and git pull share it.
- Git carries an FK target as the parent's `co_relation_id`, never a relation id: rewritten on push, and on pull back to the local parent's development relation on the pulling branch.
- `createForeignKeysOnRelation` creates FK constraints on one relation. It records no migration and never touches `is_synced`.
- Git pull can adopt a local snapshot chain (a legacy import or baseline, no authored history) instead of replaying git's chain onto it, matching the latest git line whose schema equals the local one; nothing executes for the matched lines except missing FKs, and later lines replay on the development relation only.
- The other way round (`findGitSnapshotRow`): when git holds only a snapshot chain and its schema is one the local history had, the local history wins. Git may lack foreign keys local has, never the reverse.
  - Push replaces the snapshot. Pull leaves the table alone and unsynced, and goes on.
  - A new branch, or one on its first pull, swaps the snapshot it got from git for the default branch's history up to that schema (`takeDefaultHistories`): the default branch can't push, so only a branch can bring that history to git.
  - Once git has a line on top of the snapshot, both sides have a history and the pull refuses the table.
- A revert pair git carries is recorded applied without running, only after replay succeeds.
- **Raw SQL from git runs only when a person asks for it.** Replay needs `RequestContext.isAttended`, set by `@Attended()`
  on the routes that bring tables in (pull, app import, clone, templates), by the jobs a user started, and by promote
  and push. It is off by default: an auto-sync pull, a tag webhook or opening an app leaves the table as it is, and
  `assertNoSqlToRun` throws `WaitingTableException`. Mark a new route only when a person uses it to bring tables in.
  A queue doesn't carry the scope, so the job sets it again.
- **No raw SQL while SQL mode is disabled** (`isSQLModeDisabled()`: Cloud, or `TJDB_SQL_MODE_DISABLE=true`). Writing
  and reverting are refused first thing (400). Replay is refused by `assertNoSqlToRun`: `applyMigrations` calls it
  before recording anything, so a new caller is covered, and one that changes anything ahead of the replay (a revived
  relation, an attached parent) calls it earlier on what it would run. A raw SQL line that only counts as applied is
  fine. Promote then doesn't run a revert pair that no line in between uses: it records it as applied. With SQL mode on
  it runs both. `computeMissingMigrations` and the preview still list such pairs.
  Replay without SQL mode takes a column's id from the target relation first and from the previous line's recorded
  schema second, since a rename and its revert may not have run there; with SQL mode on the order is the other way
  round. The browser reads
  `TJDB_SQL_MODE_DISABLE` from `/api/config`.
- Pull also reads legacy per-app `tooljet_database` files for tables git has no chain for; those tables stay `is_synced=false` until the next push.
- Git sync locks schema authoring only: `TjdbSchemaCreateGuard` / `TjdbSchemaEditGuard` (`guards/tjdb-schema-edit.guard.ts`) sit on the create/edit/drop/column/FK/raw-SQL/revert routes, never on the proxy, data writes, seed, promote or repair. They read `user.branchId` (the JWT strategy resolves `?branch_id=`, else the default branch); `TjdbBranchInterceptor` opens the same branch for relation resolution. The module aliases the base `GitSyncConfigsUtilService` token to the edition's class so EE builds resolve it.
- Which branch pushes (`tjdb-push-guard.util.ts`): with multi-branch on, any feature branch and never the default,
  which receives tables by merge; off, the default only. A push writes and marks synced only that branch's relations,
  so a chain carries what is applied on them and `is_synced` elsewhere is untouched. The target must be that branch.
- An env config save (`PATCH /git-sync/env-configs`, GitHub and GitLab) that could not switch the default branch
  still succeeds and answers `defaultBranchWarning`.
- A copy `cloneDefaultTablesToBranch` makes on branch create or pull is `is_synced=false` (git has no folder for it); the upgrade copy inherits the source's flag.
- An app or library promote asks only for tables the default branch still has (`findTablesLiveOnDefault`).
- A drop reaches git through `afterTableDropped` (CE no-op; EE emits `tjdb.table.deletion.push-to-git` for the branch
  the table was dropped on, except the default branch with multi-branch on). The worker pushes a `tooljetdb`-scoped commit limited to `tableCoRelIds`; the tombstone is the `drop_table` line, not a folder removal. One job per branch: a drop made while it runs is queued by the worker's completed hook, since its job id is still taken; a branch deleted before its job ran has its pending ids cleared.
- Table names are unique per branch (a table the default branch lacks holds a suffixed registry name), so git sync checks them on the target branch before any write. `detectPullConflicts` (also branch create) and a `tooljetdb`-scope push call `gatherTableNameConflicts` (`ee/platform-git-sync/git-conflict-detection.service.ts`), which 409s with a `type: 'table'` group. Only the same `co_relation_id` is not a clash, and a chain ending in `drop_table` is skipped (last in replay order, not last in the file). A name held only above development passes the check; the pull then refuses it, naming those environments. Other push scopes write no table folders, so they are not checked.
- **Temporary:** `replayBaselineMigration` rewrites `"workspace_<uuid>"` in baseline DDL to the target tenant schema, because baselines hardcode the authoring workspace's schema. Remove when baselines are stored schema-free.
- A table's name is per environment and branch: `internal_table_relations.table_name` pins the old name above development until promote, and holds a feature branch's own name (NULL = `internal_tables.table_name`, the default branch's development name). Resolve names through the resolver's `resolveNames` / `resolveIdsByName` with an environment, never `internal_tables.table_name` alone. Write the column with raw SQL only.
