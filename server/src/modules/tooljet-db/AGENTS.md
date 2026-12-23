# tooljet-db module

Owns ToolJet Database (TJDB): user-created Postgres tables scoped to a Workspace, exposed to
Builders as DDL/DML actions and to running apps as a PostgREST-backed data source.

## Domain terms

- **Internal table** — the logical table a Builder creates and names; one row in `internal_tables`,
  identified by a UUID that outlives any environment or branch.
- **Relation** — the physical table a logical table resolves to in one (environment, branch); one
  row in `internal_table_relations`, holding `configurations` (column metadata) for that instance.
- Five names for one table, each read by a different layer: **display name** (`tableName`), **logical
  id** (`internal_tables.id`), **portable id** (`co_relation_id`, git-sync's identity), **relation id**
  (`internal_table_relations.id`, the actual Postgres table name), **schema**
  (`workspace_<organizationId>`, the tenant boundary).

## Key files

| File | Role |
|---|---|
| `services/relation-resolver.service.ts` | Resolves (logical id, environment, branch) → relation id. |
| `services/postgrest-proxy.service.ts` | Rewrites every table reference in a PostgREST request through the resolver before forwarding. |
| `services/tooljet-db-table-operations.service.ts` | DDL actions (`create_table`, `join_tables`, `view_table`, etc.) — the `perform()` dispatch table; also `applyMigrations` (replay). |
| `services/tooljet-db-data-operations.service.ts` | Row-level actions (`list_rows`, `create_row`, `update_rows`, `delete_rows`). |
| `services/tooljet-db-migration-recorder.service.ts` | Migration chain bookkeeping: `record`/`confirm`/`discard`/`adjudicatePending`. |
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
- Fail-closed: a uuid this workspace doesn't own is always 404. An owned-but-unpromoted uuid is 404
  in the URL path (doesn't exist here), 400 in an embedded querystring reference (malformed request).
- **Five independent resolution seams**, each wireable to `environmentId` — a miss silently resolves
  to development:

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
- `drop_table` soft-deletes `internal_tables` and drops the physical table of **every** environment's
  relation, not just development's — once the registry row is soft-deleted nothing can reach a
  survivor again. Its drop guard (below) checks inbound foreign keys into all of those relations
  (`findRelationIds` → `findForeignKeyConsumers`); the migration is still recorded against development.
  The resolver's raw joins add `deleted_at IS NULL` by hand since raw SQL skips TypeORM's automatic
  filter. The `(organization_id, table_name)` unique index is partial, so a dropped name is
  immediately reusable.
- `viewTables` (the table list, `GET .../tables`) returns `migrationSync` per table, for the dots in the frontend list: `pending_in_development` when development holds migrations the next environment lacks, `pending_in_staging` when it does not but production lacks what development or staging hold, else `null` (also `null` with fewer than two licensed environments). The rule is `computeMigrationSync` (`helpers/migration-sync.ts`, pure, unit-tested): sets of confirmed migration ids per environment in priority order, never counts, and an environment with no relation counts as having applied nothing, so a table never promoted is `pending_in_development`. The ids come from one query over `internal_table_migration_applications` for every relation (not `computeMissingMigrations` per table and environment), counted only for the table the migration belongs to.
- **Table dependents** (`dependents.ts`, `dependents.queries.ts`, `dependents.service.ts`). `findTableDependents` is the one lookup of what uses a logical table: apps, modules and workflows through saved, non-stub versions of the workspace (drafts and superseded versions included: `apps.current_version_id` is only the *released* version), and other tables through inbound foreign keys. Everything resolves to the logical table (`internal_tables.id`), so environment twins never show: queries hold the logical id, and a foreign key held by several twins collapses to one consumer. The `refs` CTE (`dependents.queries.ts`) is shared by `GET .../table/:tableId/dependents` and the `used_in_count` on `GET .../tables`, so they cannot disagree. A visual-builder query is exact (any `operation` except `sql_execution`: the editor keeps the previous visual options on a query switched to SQL mode, and only the SQL text runs, so those options are never read): `options.table_id`, and for `join_tables` the `join_table.from.name`, `joins[].table`, `conditionsList` left/right fields (per join and top level) and `aggregates` (a map, or a list on old rows), read with `jsonb_path_query`. A raw SQL query (`operation = 'sql_execution'`) is `may_use` when its `sql_execution.sqlQuery`, with `{{ }}` bindings replaced by `0`, holds the table name as a whole identifier, any case, anywhere (a string literal or comment included: false positives are accepted). A name built inside a binding, or a table renamed after the query was written, is a missed dependent (accepted). An app is `may_use` only when every one of its uses is raw SQL. Every read of `data_queries.options` goes through `readableJson`; the prefilter reads the text form only. Queries count only on a `tooljetdb` data source of the workspace (a NULL `organization_id`, legacy, still counts). Foreign keys are read only where both the referenced and the referencing relation live in the workspace tenant schema; they are exact, one `table` item per referencing table with a `detail` line; a self-reference and a dropped table never count, and only the table's default-branch relations are read (a drop removes those). Scope is the caller's branch (default when absent) or `scope=all`; the list count (`used_in_count`, `used_in`, `sort=used_in_*`) counts every branch unless `branch_id` is given, because a drop is workspace-wide. The list runs the usage scan, and adds `used_in_count`, only when asked: `include=used_in` (the only value allowed, else 400), a `used_in` filter or a `used_in_*` sort; a plain list omits the field and scans nothing. Stubs are counted in `summary.unhydrated`, never listed. The response follows the dependents response contract (`dto/dependents.dto.ts`, controller-level serializer) with `summary { total, exact, may_use, unhydrated }` and a `may_use` flag and `detail` on each item; `has_access` is always true for a `table` item. For app, module and workflow items it uses deferred folder membership, joining `folder_apps` on `app_use.use_branch_id`. With pagination, `findTableDependents` transfers distinct inbound foreign-key identities from the tenant connection to the main database, where the combined consumers are counted and paged by name then id; it reads constraint column details only for tables on that page. Totals include every filtered consumer even when the page is empty. The full lookup remains available to the drop guard to preserve refusal ordering.
- **Drop guard** (`delete-guard.ts`, `assertTableNotInUse`). `dropTable` calls it right after the table resolves and strictly before `adjudicatePending`/`record` and any physical drop, so a refused drop records no migration and touches no environment. It reads `findTableDependents` at `scope=all` (every branch and environment, one logical table), so it refuses exactly when `GET .../table/:tableId/dependents?scope=all` lists something: a visual query on any branch or version (drafts and superseded versions included), a raw SQL query that names the table (`may_use`, no override), or a table holding a foreign key into it from any environment. Stubs and other workspaces never block. Refusal is a 400 `Cannot delete this table.\nUsed by:\n<names>\nand N more`: up to five names, exact apps/modules/workflows first, then foreign key tables (`(foreign key)`), then raw SQL ones (`(may use)`), by name inside each group; `N` comes from `summary.total`, never the length of the list; a null name reads `Unnamed app`. A failed lookup is not caught, so the drop is refused with that error (500), never let through. The 404 for an unknown table and the 403 for a missing ability come first and are unchanged.
- SQL mode allows `DROP TABLE` alongside its existing command allowlist. SQL mode and raw SQL migration authoring run the same drop guard on each logical table resolved to a targeted relation in the requested environment, before executing the SQL or recording a migration. `helpers/sql-drop-targets.ts` scans standalone statements after stripping comments and string literals, including quoted/schema-qualified identifiers, `IF EXISTS`, and comma-separated targets. Dynamic SQL (`EXECUTE`, `DO` blocks) is an accepted false negative. A successful SQL drop removes the targeted physical relation only; use structured `drop_table` to remove the logical table and all its environment relations.
- Promote and rollout replay of a recorded raw SQL migration run the same guard against the target environment's relations before executing, because a table can gain users after its drop was recorded. A `DROP TABLE` statement's own targets in saved SQL are not a use of the table; any other mention still is. `DROP OWNED` and `DROP TABLE ... CASCADE` drop tables they do not name. The guard refuses `DROP OWNED` everywhere; `CASCADE` is refused only when a migration is written, so one already recorded still replays.
- Accepted gaps in the guard: a table name built inside a `{{ }}` binding of a raw SQL query; a raw SQL query written against a table's old name after a rename (a visual query follows the id, so it still blocks); a table id hardcoded in a RunJS query. Edit-table and edit-column have no guard.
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
  table (including one promoted into before B2 ran - indistinguishable), never a post-rollout table's, and runs before B's `down()`. `materializeTwin` is the one place a twin is built -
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
  are both NULL until `.confirm()` fills them together; `.discard()` deletes both rows.
  `.adjudicatePending()` is the crash-recovery sweep (ignores anything younger than 1 minute, so an
  in-flight sibling request's own pending row isn't discarded as crashed).
- FK identity is structural, never the constraint name (Postgres names constraints per-relation).
  `create/update/deleteForeignKey` convert to an `FkSpec` in `normalize`, re-resolve it to whatever
  constraint matches on the target relation in `apply` (`resolveFkConstraintName`, backed by
  `fetchForeignKeys`) — never trust a captured name. No FK sibling in the same (environment, branch) fails closed.
- `perform()`'s recorder wiring is uniform except `create_table`, which records inside its own
  still-open transaction (no table id exists to record against beforehand) and needs no `discard()`.
  FK ops thread `migration` explicitly to `apply*` instead of sharing the other six's try/catch.
- **`applyMigrations(migrationIds, targetRelation, connectionManagers?)` replays a chain into a
  different relation, reusing the same nine `apply*` methods.** One application row per migration,
  committed/confirmed per migration in order — resumable, never skips already-confirmed rows. Dispatch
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
- A physical table is owned by `user_<organizationId>`, never the TJDB admin —
  `transferTableOwnershipToTenant` runs after every physical `CREATE TABLE` (`applyCreateTable`,
  migration B's `LIKE`-clone, `replayBaselineMigration`); Postgres requires ownership, not a grant, to
  run DDL as the tenant role. On managed Postgres the admin is not a superuser, and a non-superuser
  can only hand an object to a role with CREATE on its schema: the helper grants CREATE for the one
  `ALTER ... OWNER TO` and revokes it in the same transaction. CI runs as a superuser, which skips the
  check; `tenant-ownership-transfer.spec.ts` reproduces it with `SET ROLE`.
- `recordRawSql` writes `resultingSchema` and `appliedAt` together (no pending window) — there's no
  shape-based predicate `adjudicatePending` could apply to arbitrary SQL.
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
  twin left with no applications reads as "nothing applied" to promote.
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

## Related modules

- `app-environments` — owns environment/branch resolution; the relation resolver defers to it rather
  than re-implementing priority-1 pinning or licence checks.
- `git-sync` — `co_relation_id` is git-sync's identity, not this module's; do not repurpose it as an
  environment or relation discriminator. It is unique per workspace among live tables only
  (partial index `organization_id_co_relation_id_unique`): a dropped (soft-deleted) table keeps it,
  and re-importing or pulling that table reuses it.
- A foreign key's parent is identified by the migration's own `resulting_schema`, never by `request.foreign_keys[].referenced_table_name`. That name is the parent's name when the key was created: a rename makes it stale and a new table can take it. Replay (`fkSpecsFromRecordedMigration`) and the promote listing (`referencedTablesOf` / `findUnpromotedReferences`) both resolve relation id -> `co_relation_id`. A dropped parent fails replay with a 400 naming it; the listing leaves it out. Live requests still name tables by current display name.
- `applyMigrations` seeds `priorSchema` from the confirmed migration ahead of the first missing one (`schemaBeforeFirstMigration`), so an incremental promote replays `drop_column`, `edit_column` and foreign-key updates with the right "before".
