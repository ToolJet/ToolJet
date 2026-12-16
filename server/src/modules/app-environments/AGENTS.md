# app-environments module

Owns `AppEnvironment` (development → staging → production, priority-ordered, per Workspace) and the endpoints the App Builder uses to initialise its environment/version state. Version lifecycle lives in the versions module; this module only reads versions to answer "which version is the editor on for this environment".

## Domain terms

- **Environment** — `AppEnvironment` (`app_environments`), one set per Workspace (`organizationId`). `priority` 1 = development; `isDefault` = production. Multi-environment is EE-licensed (`LICENSE_FIELD.MULTI_ENVIRONMENT`).
- **Editor environment/version** — the pair the App Builder is currently showing; computed by `init` and the `post-action` endpoints.

## Key files

| File | Role |
|---|---|
| `controller.ts` | `GET init`, `GET /`, `GET :id/versions`, `POST post-action/:action`, `GET/PUT setup`, `GET :id`, `GET default` |
| `service.ts` | `init`, `processActions` (`version_deleted`, `environment_changed`), `getAll`, `getVersionsByEnvironment` |
| `util.service.ts` | `assertOwnedByOrganization`, `getAll`, `get` (memoised per request), `getSelectedVersion`, `init`, effective-setup resolver (below) |
| `ability/` | Feature-level CASL only (role → feature key). No per-resource ownership. |
| `guards/public_app_environment.guard.ts` | Lets public-app viewers call `GET :id` / `GET default` without a session |

## Edition split

- EE override: `server/ee/app-environments/` — controller/service/util extend CE. EE `init` adds the per-environment access fallback; a builder with no access to any enabled environment gets 403 `restricted-preview` from `init` with `editor=true` and from `validate-private-app-access` (the released-app viewer calls `init` without `editor` and keeps working); EE `processActions` adds environment access checks.
- `getVersionsByEnvironment` is inherited by EE unchanged.

## Invariants & gotchas

- **Every client-supplied app / version / environment id must be verified against `user.organizationId` in the service before it is used.** The ability guard does not do this. Use `assertOwnedByOrganization` (throws 404, not 403, so foreign ids aren't confirmed to exist). `init` does it in the query itself (`where: { id, app: { organizationId } }`).
- Do not put the ownership check in `util.getAll`: it has many internal callers (data-sources, versions, org-constants, import/export) that pass trusted ids.
- TypeORM drops `undefined` from `where`. An omitted `app_id` / id param therefore widens the query to every workspace instead of failing — `getVersionsByEnvironment` rejects a missing `app_id` with 400 for this reason. Check for absent params, not just foreign ones.
- Missing rows must surface as `NotFoundException`. `EntityNotFoundError` (from `findOneOrFail`) is not an `HttpException`, so `AllExceptionsFilter` turns it into a 500.
- The frontend reads `response.editorVersion.app.id` from EE `init`; keep the `app` relation loaded.
- Partial `App` reads must retain `organizationId`: `AppsSubscriber.afterLoad` uses it to resolve workspace git configuration, including when calculating environment button visibility.
- `GET :id` / `GET default` are already workspace-scoped through `get(organizationId, …)`.
- `getVersionsByEnvironment` selects an explicit column list. The builder header's git status tag
  reads `hasUncommittedChanges` and `syncedCommitSha`/`_message`/`syncedAt` from it, so dropping one
  of those columns silently empties the tag rather than failing.

## Effective-setup resolver

`AppEnvironmentUtilService.getEffectiveSetup(orgId)` is the single source of truth for which envs
are usable, independent of the raw stored `enabled` column: `getEffectiveSetup`, `isEnabled`,
`canEdit`, `getEditableEnv`, `getFirstEnabledEnv`, `getNextEnabledEnv`, `canRelease`. Unlicensed
workspaces (CE, free, expired) collapse to Production as the one enabled+editable env via the private
`#unlicensedSetup` (`canRelease` is unconditionally `true` for them — release isn't gated on licence).
`get(org, null, …)` (no id, priorityCheck or unlicensed) and `resolveEnvironmentId` (no id) return the
editable env, 400 when none (reads and runs pass `forRead` or use `getFirstEnabledEnv`, so they work with editing off; never use either for a write); `resolveEnvironmentId` 403s a disabled env. Licensed workspaces use the stored `enabled` per row and the workspace `environmentEditingEnabled` flag. Memoised
per request (`tj_appenv_memo`, keyed with licence state) — call it freely, it only queries once
per request. `getAll` returns all 3 rows (including disabled ones, for locked tabs) with effective
`enabled` and `allowEdit` overlaid from `getEffectiveSetup`.
`calculateButtonVisibility` shows promote only with a next enabled env and release only when `canRelease`.
The editing-version pick (`AppsSubscriber.afterLoad`, dashboard `hydrateEditingVersionInBulk`) prefers a version in an enabled env.
Git pulls land versions in `getFirstEnabledEnv` (`platform-git-sync/pull.service.ts` `getLandingEnvironment`, app-git `importAndAttachVersion`); data source options on pull are written to enabled envs only (`workspace-git-sync-adapter.deserializeDataSources`).

## Setup API

`GET/PUT /app-environments/setup` (`dto/update-setup.dto.ts`): stored + effective setup + licence flag; PUT body keyed by priority.
Super admin, or workspace admin on cloud. PUT needs `MULTI_ENVIRONMENT` (451), is PAT-denied, audits `ENVIRONMENT_UPDATE`.
Self-hosted PUT writes every workspace (env rows by priority + `organizations.environment_editing_enabled`); cloud only its own.
UI: `frontend/ee/modules/InstanceSettings/pages/ManageEnvironmentsPage` (Settings → Environments; cloud: workspace settings).
Real PUT is EE (`ee/app-environments/service.ts`); CE throws 501. Declared above `GET /:id`. After writing, `clearMemo()` so the
response sees the saved setup. New workspaces: `seedOrgEnvironmentsAndDefaultBranch` copies the oldest workspace on licensed
self-hosted, else Production only.
Each env the PUT turns on (per workspace, from the stored rows) gets its ToolJet database tables copied in
(`tjdb-env-seed-queue.service.ts`): one BullMQ job per (workspace, env), jobId `tjdb-env-seed:<org>:<env>`, processor
only on `WORKER=true`; with no worker the copy runs inside the PUT's transaction. Response `tjdb_copy_jobs_enqueued`. Builders get the editable env (not Development) on editable apps (`ee/ability/app-permissions.util.ts`).

Enterprise `init` can also save drafts on editor load; see the enterprise module guide.

## Related modules

- `versions` — owns `AppVersion`; `currentEnvironmentId` links a version to an environment.
- `data-sources`, `organization-constants` — call `AppEnvironmentUtilService.getAll` with trusted org ids.
