# git-sync module

Workspace-level Git connection for Git Sync (EE feature): configure, test, finalize, and delete a
workspace's git provider (GitHub SSH / GitHub HTTPS / GitLab), plus the serialization machinery that
turns an app into a distributed file tree in the repo and back. App push/pull endpoints live in
`app-git`; branch lifecycle lives in `workspace-branches`. CE ships stubs/empty shells; all real
logic is in `server/ee/git-sync/`.

## Domain terms

- **Organization git**: per-workspace connection config — `OrganizationGitSync` entity
  (`src/entities/organization_git_sync.entity.ts`, has `autoCommit`, `isBranchingEnabled`,
  `useEnvConfig`) with one-to-one provider rows in `src/entities/gitsync_entities/`
  (`OrganizationGitSsh`, `OrganizationGitHttps`, `OrganizationGitLab`).
- **Provider / source-control strategy**: `SSHGitSyncService` | `HTTPSGitSyncService` |
  `GitLabGitSyncService`. Chosen per org by `SourceControlProviderService.getSourceControlService()`:
  explicit `gitType` arg > `useEnvConfig`+`envGitProvider` > first enabled provider row > SSH default.
- **Finalize**: two-step setup — save provider config (`POST /git-sync/configs`), then
  `PUT /git-sync/finalize/:id` after connection test marks it usable.
- **git id / co_relation_id**: portable stable id written into repo files in place of DB UUIDs;
  persisted back into entity tables' `co_relation_id` column
  (`GitSyncAdapter.updateEntityGitId` raw-updates `UPDATE <table> SET co_relation_id ...`).
- **Distributed structure**: app serialized one-folder-per-entity-type (components, pages, queries,
  layouts, versions, tooljet_database...) — see `ENTITY_TABLE_MAP` in `ee/git-sync/git-sync-adapter.ts`.

## Key files

| File (relative to module dir) | CE (`src/modules/git-sync/`) | EE (`ee/git-sync/`) |
|---|---|---|
| `service.ts` | stub, throws | real: strategy dispatch, license check, cache eviction on disconnect |
| `controller.ts` | CRUD + status routes | adds `POST configs`, `POST test-connection` |
| `base-git.service.ts` | abstract stub (`BaseGitSyncService`) | version lookup helpers shared by providers |
| `base-git-util.service.ts` | stub | `findOrgGitByOrganizationId`, `readAppFromDistributedStructure`, `findMatchingVersion`, `deleteMatchingVersionIfExists` |
| `source-control-provider.ts` | base class | provider-selection logic |
| `providers/{github-ssh,github-https,gitlab}/service.ts` | stubs | per-provider config CRUD + `testConnection` (simple-git; SSH keygen ed25519/rsa for github-ssh) |
| `git-sync-adapter.ts` | empty class | 800-line app<->files serializer: git-id generation, UUID->git-id rewrite (incl. UUIDs embedded in strings), entity cleanup |
| `workspace-git-sync-adapter.ts` | empty class | workspace resources: serialize/deserialize, `reconcileDummyDataSources`, `ensureMarketplacePluginsInstalled` |
| `remote-branch-cache.service.ts` | empty | Redis cache of remote branch list per org (TTL `GIT_REMOTE_BRANCHES_CACHE_TTL_SECONDS`, default 300s) |
| `git-object-cache.service.ts` | empty | local git object cache dir + Redis pub/sub eviction channel; disable via `DISABLE_GIT_OBJECT_CACHE=true` |
| `repository.ts` (CE only) | `OrganizationGitSyncRepository` | — |
| `constants/index.ts`, `constants/feature.ts` | `FEATURE_KEY` enum + license map | — |
| `error-constants/` (CE), `error-handler/` (EE) | `GitErrorMessages` strings | maps raw git/ssh errors to user messages |

## Edition split — license gating

- `GitSyncModule.register()` (`module.ts`) resolves providers via `getProviders(configs, 'git-sync', ...)`
  — `TOOLJET_EDITION` routes to CE stubs or `ee/git-sync` implementations.
- `constants/feature.ts`: all mutating features gated on `LICENSE_FIELD.GIT_SYNC`; the two GET
  features (`GET_ORGANIZATION_GIT`, `GET_ORGANIZATION_GIT_STATUS`) are ungated.
- EE `service.ts` also injects `LicenseTermsService` for runtime checks.

## Invariants & gotchas

- Hydration swaps are serialised per app and resolved branch by `pg_advisory_xact_lock` using `HYDRATION_LOCK_NAMESPACE` in `hydration-lock.ts`. Force reimports and tag pulls skip the post-lock tree SHA recheck. The advisory lock wait uses a 45s `lock_timeout` and returns HTTP 409 on timeout.
- `co_relation_id` is the cross-branch/cross-instance identity for app entities; adapter
  auto-generates missing git-ids on push and rewrites *all* UUID references (including UUIDs embedded
  inside strings) via `replaceEmbeddedUUIDsInAllStrings`. Breaking this mapping orphans entities on pull.
- **One `apps` row per `co_relation_id`**, per organization and type. Every pull lookup keys on it and
  keeps only the first match, so duplicates trip the `enforce_app_versions_*` name/slug triggers and the
  pull fails on every run. `idx_apps_co_relation_id` is non-unique and `CREATE TRIGGER` never validates
  existing rows, so duplicates accumulated silently until migrations/data/1793400000000 detached them and
  added `idx_apps_org_type_co_relation_id_unique`. `logConflictingRows`
  (`ee/platform-git-sync/pull.service.ts`) logs the colliding rows as versioned JSON; paste that line into
  `check-pull-error.html` at the repo root to get the app, the rule and the repair SQL.
- **A temp-app import must never reuse the identity of the app it is importing into.** Both import lanes
  build a throwaway app, drain its versions onto the real app and delete it: `hydrateStubApp`
  (`ee/platform-git-sync/pull.service.ts`, via `withTempAppIdentity`) and `importAndAttachVersion`
  (`ee/app-git/shared/app-git-operations.util.ts`). They run with `isGitApp=true`, which tells
  `createImportedAppForUser` to preserve `appV2.co_relation_id` verbatim instead of minting a fresh one —
  so the temp row would be a second `apps` row holding the target's identity, which the unique index above
  rejects. Nulling the field is not enough: the fallback is `co_relation_id ?? id`, and `id` is the
  identity an export without a `co_relation_id` was given. Override it with a fresh UUID.
- Only one provider strategy is active per org; `deleteConfig` must still succeed when config rows
  are already gone (error swallowed) and evicts both branch and git-object caches for the repo.
- Both caches fail open: Redis down -> `remote-branch-cache` returns null (refetch), cache set errors
  swallowed. Multi-node eviction relies on Redis pub/sub channel `tj:git-cache:evict`.
- Version rename/match on pull: `findMatchingVersion(appId, gitVersionName)` +
  `deleteMatchingVersionIfExists` in EE `base-git-util.service.ts` — pulls replace the matching version.
- SSH keys are written to temp files per operation and cleaned up (`writeSSHKeyToFile`/`cleanupSSHKeys`).
- **Slug-uniqueness triggers must exclude BOTH `av.app_id <> NEW.app_id` AND `av.id <> NEW.id`.**
  `enforce_app_versions_default_branch_slug_unique` fires on `UPDATE OF slug, branch_id, app_id`.
  Hydration re-parents a version row between apps (`UPDATE app_versions SET app_id = ...` in
  `ee/platform-git-sync/pull.service.ts`), and in a BEFORE UPDATE the row still carries its OLD
  `app_id` — so `app_id`-scoping alone makes the row collide with itself. The two predicates solve
  different problems: `app_id` exempts sibling rows of the same workflow (which intentionally share
  one slug), `id` exempts the row being updated. Dropping either one breaks a real flow. The
  workflow branch shipped without `av.id` (1782500000000) and broke hydration for every
  git-pulled workflow; fixed by 1793250001000.
- **The slug triggers are branch-BLIND; the name trigger is branch-scoped and asymmetric.**
  `enforce_app_versions_{default_branch_,}slug_unique` return early when the row being written has
  a NULL `branch_id`, but their `EXISTS` carries **no branch filter at all** — a slug on any
  branch, or on a branch-less row, collides with a write on the default branch.
  `resolveNonCollidingSlug` (`ee/platform-git-sync/pull.service.ts`) does NOT mirror that despite
  its docstring: it joins `is_default = true`, so its pre-flight misses cross-branch collisions.
  `applyVersionMetadataWithSlug` then retries with a UUID slug, `propagate_app_version_metadata`
  carries that into the app's feature-branch row, and the NAME trigger raises there — a
  non-slug error that `isSlugUniqueViolation` rethrows, failing the pull. So anything that takes
  an app off a slug must clear it on **every** branch.
  `enforce_app_versions_app_name_branch_unique` is the opposite: scoped to `NEW.branch_id`, and it
  exempts the app's own rows only on the DEFAULT branch (`av.app_id <> NEW.app_id`). On a feature
  branch two rows of one app — a stub and a non-stub, which `fetchLatestVersionsForBranch` relies
  on coexisting — cannot share a name. migrations/data/1793400000000 handles both: the default
  branch takes one name for every row, then each remaining row is written individually, one per
  branch keeping the plain name and the rest taking it plus their own version id.
- **A NULL `app_versions.status` counts as a DRAFT to every version trigger.** The column is
  nullable with no default (legacy rows), and the guards are written
  `IF status <> 'DRAFT' THEN RETURN NEW` — PL/pgSQL does not take a branch on a NULL condition, so
  the trigger body runs. SQL predicates that mirror those guards must use `IS NOT TRUE`, never
  `NOT (status = 'DRAFT' AND ...)`, or the row falls out of both sides of the split.
- **Redact secrets AFTER `ctx.isEnabled()`, never before.** For `useEnvConfig` orgs that call reaches
  `GitSyncConfigsUtilService.getDetails`, which replaces `orgGit.gitHttps` wholesale — reinstating
  `githubPrivateKey` if it was stripped earlier. `getDetails` now shallow-clones its argument, but
  the ordering in `findAppGitConfigs` is still the guard that matters.
- **Pass `{ manager }` to `getDetails` when you already hold a connection.** Without it, `getDetails`
  opens its own transaction (and `ensureResolved` its own lookup) — a second pooled connection per
  call. Called per row (e.g. `AppsSubscriber.afterLoad`), that exhausts the pool. The rare
  missing-default-branch fallback still writes in its own transaction, never on the caller's manager.
- **The app-git import lane creates referenced workflow rows, and gates them.** `createGitApp` (and the two tag-import helpers) pre-create + hydrate embedded **workflows** as well as modules, via `pullAndHydrateWorkflowRefs` → `hydrateReferencedWorkflowStubs`. Creating them requires `workflowCreate` (`assertWorkflowCreatePermission`), asserted **before** hydration — after it, the check would always see zero missing. Workflows reached through a module are handled by `hydrateStubApp` step 6b during that module's hydration, so this lane must not walk into modules.
- **Apps open at the workspace pull commit, not HEAD.** The workspace pull worker records the cloned
  commit as `organization_git_sync_branches.workspace_pull_commit_sha` (X); `executeCreateBranch`
  records it too, from its own clone, so a new branch knows X before it is ever pulled. `AppsService.getOne`
  runs its hydration inside `runPinnedToWorkspacePull`, an `AsyncLocalStorage` pin
  (`pinnedHydrationCommit`) that `hydrateStubApp` and every module/workflow cascade inherit; tag
  hydrations ignore it, and pull inside an app never sets it (it pulls HEAD). A real draft is pulled
  at X only when `isDraftBehindWorkspacePull` says so: compared by `app_versions.synced_commit_sha`
  and mirror ancestry, never by time; drafts edited since the pull, or whose ancestry is unknown, are
  kept. So is a draft with a null `synced_commit_sha` (last synced before the upgrade that added it,
  or copied from a saved version): its edits may be untracked, so it is never pulled on open until a
  push or explicit pull records its commit. When a kept draft is known to be behind X, the open response carries `workspace_pull_skipped`
  (the builder's AppBehindWorkspacePullModal). Push, pull and hydration write `synced_commit_sha`/`_message`/`synced_at`; the export
  blacklist keeps them out of git. A push (workspace push of data sources or deletions, or a
  single-app push from the builder) becomes X, and the branch's `last_synced_commit`, only when its
  commit's parent is X (`advanceWorkspacePullCommitAfterPush`, one conditional UPDATE): otherwise it
  includes commits this workspace never pulled, so both stay put and the next pull, not skipped by
  the HEAD check, brings them in. A workspace push then stamps the pushed data sources' `git_tree_sha`.
  A workspace push onto another branch (data source Sync from the default branch) moves the target
  branch's X, not the source's. A new branch is listed before its create job finishes and records X
  last, so the Sync modal waits for X before pushing (`isCreatedBranchReady`). Re-applying data sources from git never overwrites one flagged
  `has_uncommitted_changes`. A workspace push with nothing to commit (an edit to an encrypted value
  only, which git never stores) still clears the flag on the data sources it wrote. A workspace
  pull or a pull inside an app is blocked (409 `UNCOMMITTED_CHANGES`) while what it would overwrite
  has uncommitted changes. A saved version (tag) pull is not: it only adds the version, and skips
  the HEAD update of any app, module or workflow draft that has them. The draft "Save version"
  creates (`handleDefaultBranchPublish`) copies the saved version's commit, tree SHA and flag, so an
  open after a later pull compares it like any other draft.
  The builder header's git status tag shows that version's `synced_commit_*`; the dashboard's shows
  the branch's `workspace_pull_commit_*`, and its "Uncommitted changes" state comes from
  `GET /workspace-branches/:id/uncommitted-status` (one answer per branch, same on every page) (`frontend/src/_ui/GitCommitStatusTag`).
  That response also returns X (`workspacePullCommit`), so the tag follows a push or pull on the next
  status refresh (every page change, and after a push) without a branch refetch. A null SHA has
  nothing to show, so the tag's dropdown does not open. No tag at all while the status is unknown:
  a synced version with no recorded commit (`isGitStatusUnknown`), or a branch with no pull commit.
- Pull / create-branch clone the default `organization_git_sync_branches` row's `branch_name`, not the
  configured branch. Env config keeps it in sync via `reconcileDefaultBranchName` (`ee/git-sync/default-branch.util.ts`)
  on restart hydration and on toggle; renames must also invalidate `RemoteBranchCacheService`.
- Environment config is switched on again at every server restart for each workspace that maps one, so a dev-server restart changes which provider is active. In env mode the stored provider's `is_enabled` is not authoritative; the in-memory provider state is. Restart between steps of a manual git-sync test, and turn the env toggle off before testing UI-config flows such as deleting a stored config.
- Testing: don't extend the monolithic git-sync lifecycle `it()` block in the e2e suite — write standalone specs instead (see `server/docs/testing.md`, Determinism).
- **Workspace pull reports where its time went.** `POST /workspace-branches/pull` returns `diagnostics`
  (stage `request`; also on the 409/400 error body of a blocked or failed pull) and the `git-pull-branch` job puts the same shape (stage `job`) in its notification
  `metadata.diagnostics`; both also log `[pull-diagnostics] {json}`. Type: `PullDiagnostics`
  (`workspace-branches/types`). Collected through an AsyncLocalStorage in
  `ee/platform-git-sync/pull-diagnostics.util.ts`, so deep code records with `phase()` /
  `recordCategorySkip()` and stays a no-op outside a pull. Phase prefixes are listed on
  `PullDiagnostics.phases`. `pod` is a hashed hostname — the git mirror cache is per-pod disk. Webhook
  auto-sync pulls call `pullWorkspace` too, so they log `stage: "request"` with no HTTP request behind it.

## Related modules

- `app-git` (`src/modules/app-git/` + `ee/app-git/`): app-level push/pull/rename/branches/tags —
  `gitPushApp`, `pullGitAppChanges`, `createGitApp`, `createBranch`, `renameAppOrVersion`.
- `workspace-branches` (`src/modules/workspace-branches/` + `ee/workspace-branches/`): branch rows
  (`src/entities/workspace_branch.entity.ts`, meta-hash columns for drift detection), deletion-commit listener.
- `import-export-resources`: `GitSyncAdapter` delegates actual app export/import to
  `ImportExportResourcesService` (`ee/import-export-resources/service.ts`).
- `apps` / `versions`: imported by `module.ts`; version entities are what get pushed/pulled.
- `tooljet-db`, `plugins`: workspace serialization covers internal tables and marketplace plugin installs.

### Provider activation and branch visibility

- Provider config saves and stored-provider activation reconcile the configured base through `reconcileDefaultBranchName` to keep the workspace default ID. If reconciliation would overwrite unsynced work, the stored-provider transaction fails.
- The workspace Switch branch lists and PR actions use the active remote branch inventory. Database-only rows can retain workspace work across connection changes and stay out of the remote picker.
- Remote branch cache entries are scoped by provider, repository, and workspace default branch identity. Provider status and config writes invalidate the workspace cache.

### Repository switch guard

- A repository switch is refused while a non-default branch holds its own unsynced app or data source work, because that work cannot be tied to the new repository. Unsynced work on the default branch alone does not block, and content a branch inherited or pulled does not count. A data source version counts only when it was created on the branch and never pushed, or edited since its last push; a pushed one does not, and neither does one deleted on the branch (no push clears a deleted version's dirty flag, so counting it would block the switch for good).
- Every entry point that can change the connected repository runs the check: saving a provider config (UI and external API), enabling a stored provider, turning environment config on, deleting a provider config, and turning a provider off (including turning its environment config off) while another provider has a saved config (turning it back on would count as a switch, so refusing the turn-off keeps the workspace from being locked out). Deleting skips the check only when another provider stays enabled. Any new way to save, enable or remove a provider config must call it too.
- A save of a disabled provider counts as a switch while another provider is enabled, because the save enables it, even when the repository URL is unchanged.
- Known limits: a repository change made through environment variables and a server restart is not checked, and a branch with the same name in both repositories is matched by name.

