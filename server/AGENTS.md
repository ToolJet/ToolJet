# ToolJet Server — Agent Context

Backend conventions for the NestJS server. Repo-wide architecture: `../AGENTS.md`. Domain glossary: `../UBIQUITOUS_LANGUAGE.md`.

## Module structure

Modules extend `SubModule` (`src/modules/app/sub-module.ts`) with a dynamic `register()` pattern:

```
modules/{feature}/
├── module.ts          # extends SubModule, static async register()
├── controller.ts      # or controllers/{name}.controller.ts
├── service.ts         # or {name}.util.service.ts
├── repository.ts      # extends Repository<Entity>
├── dto/               # request/response DTOs
├── ability/           # CASL guards per resource
│   └── {resource}/guard.ts   # extends AbilityGuard
└── constants.ts
```

`getImportPath()` (`src/modules/app/constants/index.ts`) routes module resolution to `src/modules/` (CE) or `ee/` (EE/Cloud) based on `TOOLJET_EDITION`.

## Edition separation (CE/EE/Cloud)

- `server/src/` = Community Edition core. `server/ee/` = Enterprise overrides (git submodule, mirrors CE module structure).
- EE services extend CE services and call `super()`. Never import EE code from CE.
- Cloud is a config change on EE, not a third code tree: `TOOLJET_EDITION=cloud` loads the same `ee/` code (`getImportPath()` maps both EE and Cloud to `ee/`). Cloud-only behavior via runtime checks (`getTooljetEdition()` in `src/helpers/utils.helper.ts`), `CloudFeatureGuard`, and conditional module registration (e.g. `SessionTransferModule` is Cloud-only).

## Conventions

### Design principles

- Strong typing always. Never `any` — use precise types, or cast through `unknown` where unavoidable (test private access, caught errors).
- *A Philosophy of Software Design*, pragmatically: deep modules (simple interface hiding a rich implementation, no shallow pass-through layers); design it twice (sketch a second approach before committing to the first); define errors out of existence (make edge cases structurally impossible over exception plumbing); pull complexity downward (absorb it in the module, don't push it onto callers); separate general-purpose from special-purpose code; comment only the non-obvious — design decisions and invariants code can't express.
- *Grokking Simplicity*, pragmatically: separate calculations (pure functions) from actions (effects); stratified design — module-level pure helpers above the class, domain-named types; push effects to the edges.
- Prefer simplicity and readability over cleverness. Optimize for the next reader.

### Entities (TypeORM)

- `@Entity({ name: 'table_name' })` with `@PrimaryGeneratedColumn('uuid')`.
- Columns: snake_case in DB (`@Column({ name: 'organization_id' })`), camelCase in code.
- Timestamps: `@CreateDateColumn()`, `@UpdateDateColumn()`.
- Complex objects: `enum`, `jsonb`, `simple-json`, `json`.
- Note: the `Organization` entity is the **Workspace** domain concept (legacy name).

### Repositories

- `@Injectable()` class extending `Repository<Entity>`, `DataSource` injected; named `{Entity}Repository`, one per module.
- Custom typed query methods (e.g. `getQueriesByVersionId()`, `getOneById()`).
- Wrap mutations in `dbTransactionWrap()`. A read does not need its own transaction: pass `manager || this.manager` (repositories) or `manager || getConnectionInstance().manager` (services), so it joins the caller's transaction and opens none otherwise. Without a manager, `dbTransactionWrap()` adds a `START TRANSACTION` and a `COMMIT` round trip.
- `findOne()` with a joined to-many relation runs two queries. On a unique key, use `find()` and take the first row. `User.organizationUsers` is eager, so this applies to every `User` lookup.

### Controllers

- `@Controller()` + `@InitModule(MODULES.X)` + `@InitFeature(FEATURE_KEY.X)`.
- Guards: `@UseGuards(JwtAuthGuard, ValidAppGuard, FeatureAbilityGuard)`. A subclass controller also runs its parent's class-level guards. `JwtAuthGuard` authenticates a request once; other guards run again.
- DTOs from `@modules/{module}/dto/`; custom param decorators like `@App() app: AppEntity`.

### Services

- `@Injectable()`, constructor DI of repositories/services/`ConfigService`/`EntityManager`.
- Naming: `{Feature}Service` or `{Feature}UtilService`.
- Errors: throw `BadRequestException`, `UnauthorizedException`, etc. from `@nestjs/common`.

### Authorization (CASL)

- Guards extend `AbilityGuard` (`src/modules/app/guards/ability.guard.ts`); override `getAbilityFactory()`, `getSubjectType()`, `getResource()`, `forwardAbility()`.
- Resource mapping returns `ResourceDetails` with `resourceType: MODULES.MODULE_NAME`.

### Migrations

How migrations **run** (phases, locks, upgrade gate, async mode, env vars, runbook): `docs/MIGRATION_FLOW.md`. Read it before you change `src/migration-helpers/`, `src/modules/app/middlewares/migration-gate.middleware.ts`, `src/modules/app/migration-runs/` or the `db:setup` step of an entrypoint, and update it in the same PR. This section has the rules for *writing* a migration. `test/modules/migrations/unit/migration-lint.spec.ts` checks most of them (`src/migration-helpers/migration-lint.ts`). CI also runs each new migration on a copy of the snapshot and fails on a table lock its phase may not take (`npm run db:probe-locks`, `src/migration-helpers/lock-probe.ts`).

Async mode applies schema migrations at boot, data migrations later while old and new code serve, and cleanup migrations after writes reopen. Released code must keep working on the new schema. So each migration goes in one folder, named `{timestamp}-{DescriptiveName}.ts` with a current timestamp:

- **Schema** (`migrations/schema/`): only adds. Tables, nullable columns or columns with a default, enum values, constraints and indexes on tables it creates. No row changes. `MigrationInterface` with `up`/`down`, the QueryRunner API, CASCADE on delete for FKs. The lint flags every constraint and unique index added in its own statement, because it cannot tell a new table from an existing one. For a new table, add `// migration-lint: allow-destructive <reason>` (constraints inside `CREATE TABLE` are fine). Exception: seed rows new code reads before the data phase runs (a setting whose missing row means something else for existing installs) go in schema, with the same marker and `INSERT ... ON CONFLICT DO NOTHING`.
- **Data** (`migrations/data/`): changes rows. Never put data changes in schema migrations. Put index builds on small tables, triggers and foreign keys `NOT VALID` in `beforeCommit()` (`DataMigration`, `src/migration-helpers/migration-mode.ts`), not `up()`. Never drop, rename, set NOT NULL, add a CHECK (ACCESS EXCLUSIVE even `NOT VALID`) or lock a table: those go to cleanup. Phase rules apply to migrations newer than `PHASE_RULES_FROM` (`migration-lint.ts`). The gate lets some writes through during the data phase (sign-in, sessions, OAuth and SSO, query runs, workflow runs: `ASYNC_MODE_WRITE_ALLOWLIST`). A row the data phase updates stays locked until commit, so avoid updating `users`, sessions or workflow execution rows, or keep that update in `beforeCommit()` so the lock is short.
- **Cleanup** (`migrations/cleanup/`): drops and tightenings of what no released code uses. Declare `transaction = false`. Change tables only through `withShortLock` / `setNotNull` / `createIndexConcurrently` (`src/migration-helpers/with-short-lock.ts`). Work that grows with a big table (an index on it, `VALIDATE`, a backfill the new code can do without) belongs here, not in data: build indexes with `createIndexConcurrently`, update rows in batches of ids, one `withShortLock` step each. Use `IF EXISTS` on every drop, so a rerun after a partial run succeeds. Remove the column or table from its entity first: `synchronize` is off, so a dropped column an entity still maps fails at the first query, not at boot. Declare `requires = '<MigrationName><timestamp>'`: a migration of the release that stopped using what this removes. If that release ships no migration, add an empty marker to `migrations/schema/` in it (an `up()` that does nothing, a `down()` comment) and name that.

A removal spans releases, so the image you would roll back to still runs:

| Change | Release N | N+1 | N+2 |
|---|---|---|---|
| Drop a column or table | code stops using it | cleanup drops it, `requires` a migration of N | |
| Rename or type change | schema adds the new column; code writes both, reads old; data copies | code reads and writes new only | cleanup drops the old |
| NOT NULL or a new rule | code always writes it; data fills old rows | cleanup: `setNotNull` | |

Locks while writes are paused. The data phase length is the write outage: measure it on the snapshot (CI `Migration timing` job) and put the number in the PR. Allowlisted flows must not wait on a lock; they fail after 5 s (`ASYNC_MODE_LOCK_TIMEOUT_MS`):

| Flow | Writes |
|---|---|
| Sign-in, session | `users`, `user_sessions`, `organization_users` |
| SSO, OAuth | `users`, `user_sessions`, `sso_*`, data source OAuth tokens |
| Query run | `audit_logs`, data source OAuth tokens on refresh |
| Workflow run, webhook | `workflow_executions`, `workflow_execution_nodes`, `workflow_execution_edges` |

- `ADD CONSTRAINT ... REFERENCES users|organizations|apps` locks the referenced table (SHARE ROW EXCLUSIVE) until commit. Add the key `NOT VALID` in `beforeCommit()`; `VALIDATE` it in cleanup.
- An index build without `CONCURRENTLY`, or a trigger create or replace, blocks writes to its table. Small table: `beforeCommit()`. Big table index: cleanup, `createIndexConcurrently`.
- Tables that grow with the customer: `audit_logs`, `app_history`, `workflow_executions*`, `user_sessions`, `components`, `layouts`, `event_handlers`, `data_queries`. Narrow by an indexed column, work in bounded batches, skip rows already done.
- Released apps read `apps`, `app_versions`, `pages`, `components`, `layouts`, `event_handlers`, `data_queries`, `data_sources`, `data_source_options`: no ACCESS EXCLUSIVE on them outside a cleanup `withShortLock` step.

Other rules:

- **`down()`** is never empty. A comment that says why it cannot be reversed is enough. It is for development and support-led recovery and never runs automatically. Rollback is: deploy the previous image; last resort, restore the pre-upgrade backup.
- **App definition shape.** Component JSON and other app definitions gain keys in data and lose them only in cleanup, one upgrade later; a key's format never changes in place. A key move declares its moves once and uses `src/migration-helpers/component-key-moves.ts`: the copy, a trigger that keeps both places equal until the cleanup, and the cleanup itself. Recipe and templates: `docs/APP_DEFINITION_MIGRATIONS.md`. The lint rejects a data migration that removes JSON keys (`- 'key'`, `#-`, `delete`, `unset()`, `omit()`).
- **Old migrations.** Migrations at or before `MIGRATION_AUTHORING_RULES_CUTOFF` (`migration-mode.ts`) skip the lint and are frozen in `test/modules/migrations/unit/pre-cutoff-migrations.json`: the spec fails when one is added, removed or renamed, because a back-dated migration skips the checks. Never edit an old migration in a way that changes what a 3.21.58 database sees after the schema phase.
- **Log progress in data migrations:** `{MIGRATION_NAME}: [START] {action}: {total}`, `[PROGRESS] {i}/{total} ({%}%)`, `[SUCCESS] {action} finished.` The migrations page reads the `[PROGRESS] i/total` lines. No silent bulk updates. Example: `migrations/data/1783372800000-MoveNavigationLayoutStylesToStyles.ts`; for an App Builder key move, `copyMovedKeys()` logs them (`docs/APP_DEFINITION_MIGRATIONS.md`).
- **One bad row fails the run.** The data phase is all or nothing; a throw leaves the instance read-only until a new image ships. `json` columns (`components.properties`, `data_queries.options`, `app_versions.global_settings`) can hold escaped NULs (`\u0000`) and half an emoji (a lone surrogate like `\ud83d`). PostgreSQL JSON operators and `::jsonb` fail on them even when reading an unrelated key. In a migration, narrow candidates by ordinary columns, read `properties::text` in bounded batches, and parse in JavaScript without altering stored content; skip and log rows you cannot convert, and check for nulls (see `1792470000000-BackfillCodeModeBuildMode.ts`). Outside migrations, `readableJson()` (`src/helpers/readable-json.helper.ts`) reads them in SQL safely.
- **Enum `ADD VALUE`.** Write each as literal `ALTER TYPE ... ADD VALUE IF NOT EXISTS '<value>'` SQL, so the runner's scanner finds it and commits it before the value is used (`55P04`; MIGRATION_FLOW.md, Phases and transactions).
- **`SET LOCAL` lasts for the whole transaction**, and many migrations share one. So `SET LOCAL lock_timeout` (or `statement_timeout`) applies to every later migration. Read the old value with `SHOW lock_timeout` and restore it at the end with `SELECT set_config('lock_timeout', $1, true)`. Do not copy `1781868342325-AddModuleToAppTypeEnum.ts`, `1781869753341-AddModuleToResourceTypeEnum.ts` or `1782196835449-AddModuleCreateDeleteToGroupPermissions.ts`: they do not restore it.
- **Single-transaction runs** (blocking mode, local `db:migrate`) hold schema locks until the whole run commits. Keep data migrations short.
- Prefer runtime interpretation of existing values to new sentinel columns and migrations. Reuse existing columns and tables. Do not add parallel structures.
- **Released-app viewer cache:** a new table or column that changes what a released app shows, and can change without a new release (permissions, settings, themes), needs a trigger that moves the app's viewer-cache stamp. Checklist: the Released-app viewer cache section of `src/modules/apps/AGENTS.md`.

### Widget config (CRITICAL)

Widget configs live in the shared `packages/widget-definitions` package and are imported by both server (`src/modules/apps/services/widget-config/index.js`) and frontend. If a config change moves, renames, or removes a key, write the data and cleanup migrations in `docs/APP_DEFINITION_MIGRATIONS.md`.

### Security

- Parameterized queries only. Never concatenate user input into SQL.

### Language

- Never abbreviate `data_source` as `ds`.
- Use glossary terms (`../UBIQUITOUS_LANGUAGE.md`): Workspace not Organization, Component not Widget, Builder/End User not Editor/Viewer.

### Linting & hooks

- Always lint before committing: `cd server && npm run lint`. CI runs the same per folder (`lint-for-server`/`-frontend`/`-plugins` jobs in `.github/workflows/ci.yml`) and a lint failure blocks the PR — catching it locally is strictly cheaper.
- Git hooks live in the repo (husky, root `package.json`; activated by root `npm install`). Pre-commit lint-staged covers frontend files only — backend lint is NOT run by the hook, run it yourself. Some branch lines also ship a pre-push hook running affected server tests.
- Hook not installed (fresh clone, `.git/hooks` missing husky)? Run root `npm install` to set it up, or flag it to the user.
- **Never commit or push with `--no-verify` unless the user explicitly asks.** Hooks failing means fix the failure, not bypass it — a bypass only defers the same failure to CI.

## Testing (Jest)

> Tests are documentation first. Describe blocks = table of contents; `it()` = plain English; assertions = response shape. Write failing tests before implementation.

Full reference: `docs/testing.md` — part 1 is judgment (behavior matrix across edition × plan × role × feature gate × tenant scope × resource state, pruning rules, unit vs e2e placement, what to skip, when to delete a test), part 2 is mechanics (run commands, directory layout, isolation model, describe templates, helper layers, `@group`). This section summarises both; read the doc when the summary runs out.

1. What could actually break here?
2. Needs real DB/HTTP round trip to be meaningful? → e2e. Else → unit.
3. Already pinned by a lower-level unit test? → don't re-assert at e2e.
4. Trivial / framework-guaranteed? → skip.
5. Which matrix cells does this cover — and which are deliberately skipped because they short-circuit or don't interact?

- Location: `test/modules/` mirrors `src/modules/`; each module gets `e2e/` and optional `unit/`.
- Placement: a spec lives where the code it needs lives. `test/` runs as CE and must pass without the private submodules. Specs that import EE code or need an `ee`/`cloud` app go in `ee/test/` (same layout). Mixed specs get split. `scripts/check-ee-leak.sh` enforces this on pre-push and in CI.
- Isolation: one-time TRUNCATE in global setup, then **suite-level transaction per spec file with per-test SAVEPOINTs** (no per-test TRUNCATE). A no-op QueryRunner proxy routes service "transactions" through the suite TX; `withRealTransactions(fn)` opts out for tests verifying real rollback.
- Seed data in `beforeAll` (persists across tests in the suite); per-test mocks/config in `beforeEach`; `jest.resetAllMocks()` in `afterEach`; `closeTestApp(app)` in `afterAll` (60s timeout).
- Describe naming: `Controller` → (only when the plan varies) `on the <plan> plan` → `POST /api/x | Intent` → `it('should ... with ...')`. Reads top-to-bottom as a sentence.
- The tree picks the edition: shared behavior is tested once in `test/` with a bare `initTestApp()` (CE). Behavior that differs gets a case in each tree: the CE outcome (403/404/451) in `test/`, the EE/Cloud outcome in the same-named `ee/test/` file; plan variance is one describe per plan in `ee/test/`.
- Assert shape with `toMatchObject()` + `expect.any()`, not per-field assertions. Test failure paths (401/403/404) too.
- Helpers are stratified (import from `'test-helper'` barrel, never direct files): setup (bootstrap) / seed (factories) / api (HTTP) / utils (TypeORM) / domain files. New domain helpers → new file, added to barrel. Use seed helpers, not inline entity construction.
- Tag suites with `/** @group platform|workflows|database|marketplace */` before the outermost describe.
- `run-ci` coverage gate: changed server lines ≥ 80% covered, no 0% new files, overall coverage not below base branch (`../scripts/coverage-gate.sh`). Details: the Coverage section of `docs/testing.md`.
- Run: `npm test`, `npm run test:e2e` (`--testPathPatterns`, `-t`, `--group=` filters). `DEBUG_TESTS=true` restores console output.
- Test DB: a stale schema fails with `column ... does not exist`. Use `tools/tj/bin/tj db migrate --test`. `NODE_ENV=test npm run db:migrate` is a silent no-op, and the root `.env` overrides shell vars. In a `tj wt add` worktree the test DB is isolated per branch.

## Module context files

Per-module context lives in `src/modules/<module>/AGENTS.md`. Existing: app, app-usage-analytics, apps, auth, custom-domains, data-queries, data-query-folders, data-sources, folder-data-sources, git-sync, group-permissions, licensing, personal-access-tokens, scim, ssrf, templates, tooljet-db, versions, workflows.

**Maintenance rule:** meaningfully changing a module (new service, changed invariant, renamed concept, discovered gotcha) means updating its `AGENTS.md` in the same PR. No file yet? Create one from `docs/agents-module-template.md`. Keep them ≤80 lines — pointers and invariants, not prose dumps.
