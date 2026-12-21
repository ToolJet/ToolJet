# audit-logs module

Records who did what to which resource. Two systems live here while routes migrate:
- **Legacy audit logs** (`audit_logs` table): services call `RequestContext.setLocals(AUDIT_LOGS_REQUEST_CONTEXT_KEY, …)` and `ResponseInterceptor` writes one row per request. They feed the dashboard Audit Logs page.
- **Audit events** (`events/`, `audit_events` table): a declarative engine. Its first adopter is the External API v2 Workspaces routes.

## Which to use

- New write routes use **audit events**: declare an `audit` spec on the feature (or `{ skip: reason }`) and set `skipAuditLogs: true`. `findAuditSpecProblems` fails a spec without it, since the route would write both tables.
- `AUDIT_LOGS_REQUEST_CONTEXT_KEY` and `auditLogEntry` are for existing routes only. Moving those routes, and the Audit Logs page, to `audit_events` is decided separately.

## Domain terms

- **Audit event**: one immutable record: `action` (`<resource>.<verb>`), `outcome` (`success` | `denied`), `actor`, `target`, `workspace_id`, `changes`, `request_id`.
- **Actor**: who called. `pat` (token owner plus token), `user` (session), or `api_key` (External API shared secret, no user).
- **Route spec**: `FeatureConfig.audit` on a feature: `{ action, target: { type, id } }` or `{ skip: reason }`.
- **Subject adapter**: one class per subject that loads a before snapshot and reads the after state from the response, or reloads it by id (`after: 'reload'`) for routes that answer with an empty body. Registered under its `key`, else its `targetType`; a spec picks it with `subject` (Workspace Users v2 uses `subject: 'workspace_user'` with target type `user`).
- **Bulk spec**: `bulk: { items: 'response.x', before?: 'body.x', maxItems? }` writes one event per response item (`bulk: true`), matched to the before snapshot of the request item with the same `id`. Creates need no `before`. The before snapshot runs before validation, so `before` needs `maxItems` (the route's array limit): a longer body gets no snapshot and identical ids are loaded once. Workspace Users v2 bulk create and bulk PATCH use it.

## Key files

| File | Role |
|---|---|
| `events/catalog.ts` | Merges every module's actions (`<module>/constants/audit-actions.ts`); target types are derived. A spec may only name an action listed here |
| `events/types.ts` | Event, actor, spec and request shapes |
| `events/diff-engine.ts` | Pure `{from,to}` diff. Create: all from null. Update: changed fields only; no change → null → no event |
| `events/interceptor.ts` | Global `APP_INTERCEPTOR` (`app/module.ts`). Before handler: snapshot. After it resolves: diff and persist |
| `events/module.ts` | Global module; loads the edition's `events/engine.service` |
| `events/request-utils.ts` | Reads the route spec, builds the actor |
| `events/coverage.ts` | `findAuditSpecProblems`, used by the unit test that guards Workspaces v2 coverage |
| `ee/audit-logs/events/engine.service.ts` | Real engine, adapters list, DB sink binding |
| `ee/audit-logs/events/adapters/*.adapter.ts` | One per subject: `workspace`, `user` (password as a fingerprint of the stored hash, `sensitive`), `workspace_user` (target type `user`: a membership in `tj_workspace`; `userDetails` as a fingerprint of the decrypted metadata, `sensitive`), `app` (`app.adapter.ts`: one `AppAuditAdapter` class per app type, registered with `appAuditAdapterProvider(token, { targetType, appType, fields })`; reuses `tj_app`, workspace = the app's; registered for `app`, `module` and `workflow`), folders (`folder.adapter.ts`: one `FolderAuditAdapter` class registered with `folderAuditAdapterProvider(token, { targetType, folderType })` for `app_folder`, `module_folder` and `workflow_folder`; field `name`, display = name; reuses `tj_folder`, workspace = the folder's), versions (`version.adapter.ts`: one `VersionAuditAdapter` registered with `versionAuditAdapterProvider(token, { targetType, appType, parentType })` for `app_version`, `module_version` and `workflow_version`; fields `name`, `description`, `status`, `environment_id`, `parent_version_id`, `published_at`, `released_at`; display = name; `parent` = the app, module or workflow from `tj_app`; `metadata()` adds `previous_released_version` (`{ id, name }` or null, captured before the handler) to `*_version.released`), groups (`group.adapter.ts`: `group` with `name`, one `permissions.<flag>` field per workspace flag and `granularPermissions` whole; `group_member` (target type `group`) records `member` `{ id, email }`, one event per added user on bulk), `constant` (`constant.adapter.ts`: `name`, `type` and `values.<environment name>` via `fieldsFor`, `sensitive` for a Secret; snapshots fingerprint decrypted secret values, so updates reload) |
| `ee/audit-logs/events/sinks/db.sink.ts` | One multi-row `INSERT … ON CONFLICT DO NOTHING` |
| `migrations/1793098882000-CreateAuditEvents.ts` | Table, indexes, append-only trigger |

## Edition split

- CE binds a no-op engine, so the interceptor returns immediately. EE binds the real engine.
- Events are written only when the workspace's licence has `auditLogs` (`LICENSE_FIELD.AUDIT_LOGS`).

## Invariants & gotchas

- Audit work never changes a response. Every engine error is logged and swallowed. A handler error writes no event.
- **Delivery:** the event is written by one INSERT in the request, after the handler and before the response, so a reload or diff never sees a later call's changes. There is no queue: one Redis per pod (the bundled image's default) would lose queued events.
- `audit_events` is append-only: a trigger blocks UPDATE, and blocks DELETE unless `SET LOCAL tooljet.audit_retention = 'on'`. TRUNCATE is allowed because test resets truncate every table.
- Denied events come only from `AbilityGuard.recordDenied` at the two permission-failure sites. Plan (451), ban and business-rule 403s are not denials.
- Snapshots must be audit-safe: mask secrets in the adapter (`sensitive` fields become `{ changed: true }`).
- An adapter whose fields depend on the resource (one per environment, sensitive by type) implements `fieldsFor(before, after)`; the engine diffs with it instead of `fields`.
- A bulk spec with `captureBefore: false` (adds that have no prior state, e.g. `group.member_added`) needs no `bulk.before`; every other non-create bulk spec does.
- Adding a resource means: the module's own `constants/audit-actions.ts` (spread into `AUDIT_CATALOG`), an adapter, specs on its features, and the feature keys added to a coverage test. Adapters are one list in `AUDIT_ENGINE_PROVIDERS` today (with the repositories they read through); moving them to per-module registration, as the catalog did, is still open.

## Related modules

- `organizations`, `setup-organization`: own the Workspaces v2 routes; audit specs live in `organizations/constants/feature.ts`.
- `apps`, `import-export-resources`: own the Apps v2 routes and their specs (`app.created|imported|updated|deleted`); `app.*` events carry the app's workspace for PAT and shared secret alike.
- `modules`: owns the Modules v2 routes and their specs (`module.created|imported|updated|deleted`), same workspace rule as apps.
- `versions`: owns the Versions v2 routes, their specs and `VERSION_AUDIT_ACTIONS` (`app_version|module_version|workflow_version.created|saved|promoted|released|updated|deleted`); the release specs sit in `apps`. Save, promote and release use `after: 'reload'`; events carry the parent's workspace. The version a release replaces gets no event of its own.
- `folders`: owns the Folders v2 routes, their specs and `FOLDER_AUDIT_ACTIONS` (`app_folder|module_folder|workflow_folder.created|updated|deleted`); events carry the folder's workspace. Deleting a folder writes one `*_folder.deleted` event; the resources it held get none.
- `workflows`: owns `WORKFLOW_AUDIT_ACTIONS` (`workflow.created|imported|updated|deleted`) and the create spec; the other Workflows v2 specs sit in `apps` and `import-export-resources`. Same workspace rule as apps.
- `users`, `organization-users`: own the Users v2 and Workspace Users v2 routes and their specs. `user.*` events carry no workspace of their own, so `workspace_id` is the caller's PAT workspace, or null for the shared secret. `workspace_user.*` events take the path workspace from the adapter (`LoadedSubject.workspaceId`), for PAT and shared secret alike.
- `group-permissions`: owns the Workspace Groups v2 routes, their specs and `GROUP_AUDIT_ACTIONS` (`group.created|updated|deleted|member_added|member_removed`); events carry the group's workspace. Deleting a group writes only `group.deleted`.
- `organization-constants`: owns the Workspace Constants v2 routes, their specs and `CONSTANT_AUDIT_ACTIONS` (`constant.created|updated|deleted`); environment-variable constants are read-only, so they have no events.
- `external-apis`: `ExternalApiAuthGuard` sets `tj_auth` and `tj_workspace`, which the engine reads.
- `request-context`: sets `tj_request_id` and the `X-Request-Id` response header.
- `app` (`guards/ability.guard.ts`): calls the engine for denied events.
