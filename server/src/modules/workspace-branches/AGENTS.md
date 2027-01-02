# workspace-branches module

Owns git-branch operations for a workspace: list/create/switch/delete branches, push/pull the workspace repo, conflict resolution, remote-branch/PR listing, and per-app/module pull+tag flows. CE ships interface + stubs only — git sync is EE-licensed.

## Domain terms

- **Branch** — `WorkspaceBranch` entity; a git branch tracked for the org's workspace repo. One is the default branch (`isDefault`).
- **Org lease** — a per-organization Redis lock (`tj:git-sync:lease:<orgId>`) serializing git operations across web + worker pods, since the repo clone is per-org, not per-request. It lasts one minute and its job renews it, so after a crash the workspace's next git job waits at most that long.

## Key files

| File | Role |
|---|---|
| `module.ts` | `WorkspaceBranchModule extends SubModule`; on EE/Cloud registers the `git-sync-queue` BullMQ queue, `GitSyncQueueProcessor` only when `WORKER=true` |
| `service.ts` | CE `WorkspaceBranchService`: every method throws `NotFoundException` (no-op stub) |
| `controller.ts` | `/workspace-branches` — list, create, `:id/activate` (switch), delete, push, pull, resolve-conflicts, pull-app, pull-module, ensure-draft, remote, pull-requests, entity-tags |
| `constants/index.ts` | `FEATURE_KEY` enum; `GIT_SYNC_QUEUE`/`GIT_SYNC_JOBS` |
| `dto/index.ts` | `CreateBranchDto`; `CreateBranchResponseDto` (api-design response contract) |

## Edition split

- `server/ee/workspace-branches/service.ts` (`WorkspaceBranchService extends WorkspaceBranchServiceBase`) implements everything: `createBranch`, `executeCreateBranch` (worker body), `deleteWorkspaceBranch`, `pushWorkspace`, `pullWorkspace`, `pullApp`/`pullModule`, `resolveConflicts`, remote-branch listing, PR listing.
- `server/ee/workspace-branches/git-sync-queue.service.ts` / `git-sync-queue.processor.ts`: BullMQ job add/dispatch for create/pull/delete-branch and push-app-deletion; git jobs are serialized per organization.

## Create branch — always queued

`POST /workspace-branches` validates (source branch, duplicate name, reserved/git-invalid name, remote existence check for the import confirmation) in the request, then enqueues the create and returns `CreateBranchResponseDto` `{ enqueued: true, isImport }`. The branch has no id until the job runs; the completion notification carries `metadata.branchId` so the frontend can switch onto it. Naming conflicts in the content are checked only by the worker (no clone in the request) and reach the user as a failure notification whose metadata carries `conflictGroups` (the create modal, if still open, lists them in the conflict dialog); the worker does not retry them. Accepts an optional `Idempotency-Key` header (`server/src/modules/idempotency/AGENTS.md`).

## Invariants & gotchas

- `POST /workspace-branches` accepts an optional `Idempotency-Key` header (`server/src/modules/idempotency/AGENTS.md`), scoped per user — a retried request with the same key replays the first response instead of creating a second branch/job.
- CE stubs throw `NotFoundException` (404) for every method, not 501/403 per api-design rule 4 — pre-existing, tracked as follow-up, not changed here (`ce-service.spec.ts` asserts 404 for all methods).
- `pull-app` and `pull-module` also bring the ToolJet Database tables the resource needs and answer `tableReport` (tables left as they are: `name`, `coRelationId`, `reason`, `message`) and `broughtTables`; the per-app git routes and the external API answers that return an app carry the same.
- A pull drops a live ToolJet Database table only by a drop line the user approved. `POST /pull` answers 409 with `{"tableDrops": [...]}` in `message`; the client repeats the request with those `dropId`s in `approvedTableDrops`, which the job payload carries. The job checks every planned drop itself, because git can move in between. No approval means no drop: webhook and auto-sync pulls never drop.
- Known limit: reverting a drop in git doesn't last. The workspace that dropped the table still has the drop line in its history, so its next table push writes it to git again and every other workspace is asked again.
- An auto-sync pull brings tables too, but leaves raw SQL and drops for a person's pull. Such a table, and one that fails, doesn't stop the apps: admins and builders get one notification per set of changes, the audit entry is `partial`, and the commit isn't recorded.
- `last_synced_commit` means "nothing left to pull": a pull that left tables behind doesn't set it, and a push moves it only from the commit it was built on. Otherwise the next pull is skipped as up to date and never asks about a dropped table.
- Deterministic BullMQ `jobId` per job type dedupes double submits; `removeOnComplete`/`removeOnFail` frees the id for the next real request.
- `GET /workspace-branches/:id/uncommitted-status` is the dashboard git status tag's only source: one answer for the whole branch (apps/modules/workflows as the app list stamps them, data sources as the pull guard counts them), so every dashboard page shows the same tag. Not filtered by the viewer's app permissions.

## Related modules

- `versions` — same background pattern for `POST /apps/:id/versions`; shares the `idempotency` interceptor.
- `idempotency` — `IdempotencyInterceptor` applied to the create endpoint.
- `notifications` — queued-job started/completed/failed notifications from the processor.
