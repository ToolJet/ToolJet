# apps module

Owns the App aggregate: CRUD, lifecycle (create → edit Versions → Release), dashboard
listing, slug/name resolution, import/export, and the server-side widget (Component)
config catalog. An App has a `type` (`APP_TYPES` in `constants/index.ts`):
`FRONT_END` ('front-end'), `WORKFLOW` ('workflow'), `MODULE` ('module' — reusable
app building block embeddable in other apps). Version content (pages, components,
events) is edited per Version; Release marks a version as the one served to End Users.
Workspace is the user-facing term for the `Organization` entity (legacy name).

## Domain terms

- **Module (app type)** — reusable app embedded via moduleContainer/moduleViewer components; not a NestJS module.
- **App metadata on versions** — for non-workflow apps, `appName`/`slug`/`icon`/`isPublic` live on `app_versions` rows (branch-aware); workflows keep `slug` on `apps` (see `subscribers/apps.subscriber.ts`). `workflowEnabled` is the fifth version-level column and applies to workflows only.
- **Slug namespaces are per `apps.type`** — an app and a module may share a slug; the same-type collision check in `AppsUtilService.update` joins `apps` on type.
- **Clone and import rename app-level data sources** — `AppImportExportService.import` (cloning only) dedupes each non-default data source name via `generateUniqueName`, else the copy violates `idx_unique_active_name_branch`. A later clone of the same app re-binds to the first copy (matched by `co_relation_id`); global data sources are reused, not copied. Non-git imports number a new global copy the same way, but only when no global source is reusable (id, `co_relation_id`, or name+kind); git imports create `_dummy` rows instead.
- **Editing version hydration** — TypeORM `afterLoad` hydrates `app.editingVersion` per entity; list endpoints opt out via `skipAppEditingVersionHydration` (AsyncLocalStorage in `subscribers/hydration-context.ts`) and bulk-hydrate instead. TypeORM runs the hook for every loaded App in parallel while the loading query still holds its connection, so `afterLoad` must read only through `event.manager` (passed to `getDetails` as `{ manager }`) — a fresh pooled connection per App starves the pool. Never hydrate `App` rows just to count or read columns: use `manager.count`, `getRawMany` with named columns, load `AppBase` (the subscriber skips non-`App` instances), or opt out (`retrieveAppDataUsingSlug`, `getAppAuthenticationConfig`, `getAllGranularPermissions`). A query joining `av.app` yields one App per version row.

## Key files

| File | Role |
|---|---|
| `module.ts` | `AppsModule extends SubModule`; `getProviders(configs, 'apps', [...])` resolves CE vs EE classes |
| `controller.ts` | `@Controller('apps')`: create/get/update/delete, `:id/release`, `slugs/:slug`, `:id/icons`, `:id/tables`, `/addable`, public/private access validation |
| `controllers/workflow.controller.ts` | `GET apps/:id/workflows` |
| `service.ts` | `AppsService`: create/update/delete/release, `getAllApps` (dashboard, bulk hydration), `getOne`/`getBySlug`, app-access validation |
| `util.service.ts` | `AppsUtilService`: create internals, name/slug uniqueness handling, `fetchModules`, module in-use/released checks, `overlayAppMetadata` |
| `repository.ts` | `AppsRepository`: `findBySlug`, `findByAppName`, `findByIdOrSlug`, `findAllOrganizationApps`, `findAllOrganizationModules` |
| `services/` | `page.service` + `page.util.service` (PageHelperService), `component.service`, `event.service`, `workflow.service`, `app-import-export.service` |
| `services/widget-config/` | `index.js` aggregates the per-widget configs from `@tooljet/widget-definitions` (`packages/widget-definitions`) into `componentTypes` |
| `subscribers/apps.subscriber.ts` | Workflow slug placeholder on insert; bumps `apps.updated_at` when a version row updates (inserts deliberately don't bump) |
| `ability/` + `guards/` | CASL `FeatureAbilityFactory` (`app.ability.ts`, `workflow.ability.ts`); `ValidAppGuard`, `ValidSlugGuard`, app-auth/public/private guards |

## Edition split

- EE override: `server/ee/apps/` — every class extends its CE base (`AppsService`, `AppsUtilService`, `AppsController`, `WorkflowController`, all 5 guards, and services: component, event, page, page.util, workflow, app-import-export).
- EE `service.ts` adds git-sync integration: stub-app hydration from git on first open, Redis `git-deletion-lock` + `app.deletion.push-to-git` event on feature-branch delete, license checks (`LICENSE_FIELD`).

## Invariants & gotchas

- **Widget config (CRITICAL)**: configs are shared with the frontend via `packages/widget-definitions` — one copy, edited once. A config change that moves/renames/removes a key needs a data migration for existing component rows.
- App name/slug uniqueness is enforced at the DB level by partial unique indexes on `app_versions` (`app_versions_app_name_branch_id_unique`, `app_versions_slug_branch_id_unique`, `app_versions_slug_default_branch_unique`) plus the `enforce_app_versions_app_name_branch_unique` trigger; `util.service.ts` wraps inserts to surface friendly errors ("This slug is already taken."). Don't add app-level uniqueness checks that race with these.
- New non-workflow apps get `slug = app.id` as placeholder on the version row; user renames later. Workflow slug placeholder is set by the subscriber on `apps` itself. `apps.slug` stays NULL for non-workflows (multiple NULLs allowed on the unique column).
- Deleting a MODULE-type app must pass `checkModuleInUseByApps` (called from the EE delete path); releasing a version must pass `checkWorkflowsReleasedInApp` (a pinned nested workflow must be released at that version; unpinned passes) and `checkModulesReleasedInApp` — every module consumed by that version must resolve to the module's released version.
- **Module in-use checks are branch-scoped, and read `app_versions.app_name` — never `apps.name`.** A ModuleViewer stores `moduleAppId.value` = the module's `co_relation_id`, the git-stable identity shared across branches **and git-cloned workspaces** (`module-ref.util.ts`). The module delete removes only the current branch's version, so the guard must look only at consumers on that same `branchId` (which also pins the workspace, since a branch belongs to one) — matching by `co_relation_id` alone swept every branch and every cloned workspace. Just as important, the consuming app's display name lives on `app_versions.app_name` (branch-scoped); the legacy `apps.name` column is NULL for apps created/pulled after the name migration, so reading it and dropping empties (`.filter(Boolean)`) silently skipped newer consumers and printed stale names for renamed older ones — making the block depend on a consumer's age, not on what it uses. `checkModuleInUseByApps` (`util.service.ts`, takes `branchId` from the EE delete) and the pull-path twin `findModulesInUse` (EE `platform-git-sync/git-conflict-detection.service.ts`) both filter `appVersion.branchId` and select `COALESCE(appVersion.app_name, app.name)` — mirroring the sibling `findDataSourcesInUse`.
- **File/clone imports must materialize referenced-module content on the consumer's branch, never leave a git stub.** In `app-import-export.service.ts` `mapModulesForAppImport`, a `!isGitApp` import that reuses an already-imported module on a non-default branch calls `materializeReusedModuleOnBranch` (a nested `import()` against the existing App via `existingAppId`) so the module gets a real non-stub DRAFT there. An empty `is_stub:true` row would send app-open into `hydrateStubApp` (a git pull) that fails for content never pushed to git — the "module hydration error". The empty-stub path stays only for `isGitApp` imports, where git supplies the content. Dedup itself is correct — one App per identity; the bug was the second consumer's branch lacking real content. `materializeReusedModuleOnBranch` also returns the branch row's `module_reference_id`, and the ModuleViewer pin is remapped to it (`branchPinKey`) rather than to a name/co_relation match — because `resolveModuleRef` only serves a UUID pin from a default-branch PUBLISHED/legacy-unsynced row or the exact row on the consumer's branch, so a pin left aimed at the module's default-branch synced DRAFT resolves to nothing → "Module version not found". `branchPinKey` is null on the default branch, so multi-version pinning there is preserved.
- `overlayAppMetadata` reads five version-level columns, not four — `appName`/`slug`/`icon`/`isPublic`/`workflowEnabled` — so callers keep seeing one flat field per app. The repository picks the branch arm conditionally (`useBranchArm`); adding a sixth column means touching the `COALESCE` set, the overlay, **and** the import whitelist in `app-import-export.service.ts`, which enumerates fields rather than spreading them.
- **Clones must not inherit identity.** `clonePage` copies component/layout rows by spread, so any new identity column has to be reset alongside `id` — `co_relation_id`, `createdAt` and `updatedAt` are cleared so push mints fresh git ids. Sharing a `co_relation_id` makes both rows resolve to the same `components/<co_relation_id>.json` on push (one silently overwrites the other) and lets `module-ref.util.ts` inherit a ModuleViewer pin across unrelated components.
- **An import must never create a second `apps` row holding an identity the workspace already has — on any branch.** `createImportedAppForUser` keeps the source's `co_relation_id` so cross-app references heal, and mints a fresh one when a row here already carries it. That conflict check is workspace-wide and has to stay that way: a branch is an `app_versions.branch_id` on the *same* `apps` row, never a second row, so the holder is invisible to any branch-scoped lookup. Scoping it to the target branch (removed) let an import onto a feature branch mint a duplicate — `idx_apps_org_type_co_relation_id_unique` (data-migrations/1793400000000) rejects that insert as a 422, and before the index existed the pair broke every git pull. Git imports (`isGitApp`) skip the check: pull owns identity there, and gives its temp app a throwaway one.
- **An export names ToolJet DB tables by `co_relation_id` everywhere — the `tooljet_database` entry ids and every table ref in the app's query options.** Import keys its table mapping by the entry id, so a query left on the source's internal id is never remapped and keeps pointing at a table the target does not have. `export()` itself knows nothing of tables: whoever exports them (`ImportExportResourcesService.export`, the EE external-API export) calls `pointTooljetDbQueriesAtCoRelationIds` on the result, which runs import's `replaceTooljetDbTableIds` in reverse on copies of the options (it covers module exports too). An export without `tooljet_database` keeps internal ids, which only resolve in the source workspace. Exports from before that rewrite (v3.21.13-beta onward) carry no link from a query's internal id to its table: `ImportExportResourcesService.import` recovers it with `legacyTableRefsToEntryIds` only from foreign keys or a lone unmatched ref and lone unclaimed table, and logs the rest as unmapped. Git pulls also come through `import()` with `isGitApp`, and skip this: their files are `co_relation_id`-keyed and list tables across every version of an app.
- Wrap multi-step writes in `dbTransactionWrap`; branch-aware reads take an optional `branchId` throughout (repository + services).
- Non-admin/non-builder users are denied MODULE-type resources in `ability/app.ability.ts`.
- **App open never pulls from git.** EE `getOne` hydrates only when the branch has an `is_stub` version; a materialized (non-stub) draft is served straight from the DB, and `hydrateStaleReferencedModules` likewise skips modules that are already materialized. An earlier version re-cloned the repo on every open to compare git's tree SHA against the draft's stored `git_tree_sha` — one clone per app open (plus one per referenced module). Keeping an outdated draft fresh is the pull path's job. Known gap: workspace pull marks a changed non-stub draft `outdated` (leaves `git_tree_sha` stale, see `ee/platform-git-sync/pull.service.ts` `classifyEntry`) but nothing acts on that marker at open time, so such a draft keeps serving its last materialized content until it is re-stubbed or re-imported. Don't reintroduce a git call on the open path to close it — give the pull a cheap DB staleness signal instead.

## Released-app viewer cache

The viewer keeps the released app's `GET apps/slugs/:slug` response in IndexedDB and reuses it while the key matches. `validateReleasedApp` returns the key as `appDataRevision` (`app-data-revision.ts`); the v2 version endpoint uses it in the released version's ETag. The key hashes:

- the app's name/public/maintenance values and released version id;
- the app's change stamp (`app_viewer_cache_stamps`), moved by triggers from migration `AddViewerCacheStamps`: permissions on the released version, the workspace theme (every app in it), a release (the app plus apps embedding it as a module), app/version slugs and first release/unrelease (every app in the workspace, for links);
- the viewer's id and their groups with access (`findUserGroupsWithAppAccess`, read live);
- the server version (covers deploys and their migrations) and the `VIEWER_LICENSE_FIELDS` license terms, both read live.

Not `apps.updated_at` (every draft edit bumps it) and not released version content (frozen).

Stamps are only written by `tj_viewer_cache_stamp`, which locks rows in id order in one statement (migration `AddViewerCacheStamps`). A trigger must collect every app it touches and write them in one call: two writes in one statement deadlock against a concurrent theme change.

**Checklist — anything that changes what a viewer sees in a released app.** A miss here serves a stale app to viewers until the next deploy, and nothing else fails.

| The change | What to do |
|---|---|
| Ships only in a new ToolJet version (code, widget defaults, migrations) | Nothing; the server version is in the key. |
| A new license flag read by `getBySlug` or the version endpoint | Add it to `VIEWER_LICENSE_FIELDS` and to the license-flags test. |
| New data an admin or builder can change without a release (a permission table, a workspace or app setting) | New migration with a trigger that makes one call to `tj_viewer_cache_touch_apps` / `_versions` / `_workspaces`, plus a case in `test/modules/apps/e2e/viewer-cache-stamps.spec.ts`. |
| Something that differs per viewer (like group membership) | Add it to the inputs in `getAppDataRevision`. |
| A new `apps` column the response reads | Add it to the inputs (the app row is already loaded). |

## External API v2 (Apps)

`apps.controller.v2.ts` (CE stub, EE routes in `ee/apps/`) serves `/api/v2/ext/workspaces/:workspaceIdentifier/apps[/:appIdentifier]`, and `app-workflows.controller.v2.ts` (`AppWorkflowsControllerV2`) the Workflows v2 list/get/PATCH/DELETE (`/workflows[/:workflowIdentifier]`, rules in `workflows/AGENTS.md`); import/export sit in `import-export-resources`. Rules are in `external-apis/AGENTS.md`; app-specific ones:
- **Lookup**: `AppsRepository.findByIdentifier(identifier, workspaceId, type)` — id, then default-branch slug (apps only), then name; null for another type. `queryWorkspaceApps` searches slugs for apps only. `ee/apps/guards/v2-app.guard.ts` (`V2AppGuard` + `@V2AppType`) runs it before the permission guard, sets `tj_app`/`tj_resource_id`, and answers 404 when a PAT owner can't view the app (`ability/v2-visibility.ts`, the same permission data the ability factory reuses). Modules and workflows reuse it with `moduleIdentifier`/`workflowIdentifier`.
- **Writes** go through the dashboard's `create`/`update`/`delete` (optional `manager`; delete takes the default branch as the dashboard session does) and `FolderAppsService.create/remove`. `*V2` methods take a `type` where modules/workflows reuse them; `deleteAppV2` deletes a module through `deleteModule` (the dashboard's module delete, EE adds the ModuleViewer reference check). EE `create` with a caller's `manager` leaves the initial history snapshot to `captureInitialHistory` after commit.
- **Release**: `releases.controller.v2.ts` (one controller per type, `POST …/versions/:versionIdentifier/release`) calls `releaseVersionV2` → the dashboard `release()` (EE adds the module gate), which also stamps `app_versions.released_at`. Rules in `versions/AGENTS.md`.
- **Status codes**: `helpers/v2-conflict.ts` turns the dashboard's 400s for a taken name/slug, an in-use resource, or a write git-sync confines to a feature branch or draft into 409. An unknown `folder_id` is 422. A PATCH that sets `folder_id` (or create with one) also needs the dashboard's add-to-folder permission on the target folder, and clearing it the remove-from-folder permission on the current one: `canMutateFolderApp` (`folder-apps/ability/folder-app-permission.ts`, the same CASL rule and owner flags as the dashboard's `folder-apps` routes) for a PAT owner, 403 before any write; the shared secret acts as admin and isn't checked. A PATCH that changes nothing writes nothing.
- **Open questions, resolved as dashboard behaviour**: name/slug collisions 409 (create, PATCH, import); an import keeps the definition's version status and slug-reuse rule (it is not forced to DRAFT and the slug is not regenerated from the name); lists show what the token owner can view, hidden-from-dashboard apps included.

## Related modules

- `versions` — Version rows carry app metadata + content; `VersionRepository` is a provider here.
- `app-environments`, `app-permissions`, `app-history`, `folders`/`folder-apps` — imported by `module.ts` for listing, access, and history.
- `git-sync` — `OrganizationGitSyncRepository` provider; EE lifecycle hooks push/pull app state.
- `workflows` — workflow execution; this module only owns workflow CRUD surface (`workflow.service.ts`).
