# external-apis module

The ToolJet API (`/api/ext/*`, `/api/v2/ext/*`): instance-level user, workspace, group, app and ToolJet Database operations for scripts and integrations. Community answers 403/404; the implementation is in `server/ee/external-apis/`.

## Key files

| File | Role |
|---|---|
| `constants/feature.ts` | Feature keys; an audit row's action defaults to the route's feature key. A read route opts into read audits by setting `auditLogsKey` to its own feature key |
| `helpers/audit-actor.ts` | `tj-on-behalf-of` parsing and `applyExternalApiActor` (CE, pure) |
| `ee/auth/guards/external-api-security.guard.ts` | Shared secret check; resolves `tj-on-behalf-of` onto `request.tj_external_api_actor` |
| `ee/external-apis/interceptors/read-audit.interceptor.ts` | Writes read audits for features that set `auditLogsKey` |
| `ee/external-apis/{service,util.service}.ts` | Route logic and write audits |

## Audit invariants

- Requests authenticate with one shared secret, so services act as a workspace admin (`getAdminUserForOrg`: the oldest admin active in that workspace, else the oldest invited one, else the oldest one archived in that workspace; never an archived account. SSO group sync and the app and git-sync routes share this lookup) and audit rows use that admin as `user_id`.
- `tj-on-behalf-of: <user id|email>` is asserted by the secret holder. It changes only audit attribution (`user_id` = that user, `metadata.externalApi.onBehalfOf`, `fallbackActorId` = the admin), never authorization or the acting user. Unknown user → 400.
- Every ext audit row gets `metadata.externalApi.authMethod`. `ResponseInterceptor` applies the actor to the row set with `RequestContext.setLocals` and to entries queued with `RequestContext.appendLocals(AUDIT_LOGS_QUEUED_ENTRIES_KEY, …)`.
- A service that writes several rows in one request (create user: one per workspace) queues them; the interceptor emits them only on a 2xx response, so a rolled-back request leaves no rows. Never emit `auditLogEntry` directly inside a transaction.
- Write audits: create user, update user, update user role (also when unchanged, `metadata.changed`), user metadata (v1 PUT and v2 PATCH), PATCH user workspace (status and custom group changes only, no row for a no-op), group create/update/delete.
- In this module `auditLogsKey` means "audited read": the interceptor audits any feature that sets it, so a write must not set it (writes audit from the service). The read's action is its feature key (`GET_USER`, `LIST_GROUPS`, …).
- Read audits are written only when `EXTERNAL_API_AUDIT_READS=true`, and the controller must use `ExternalApiReadAuditInterceptor`. They store path params, never request or response bodies; the request URL (with its query string) is in `metadata.route` like every audit row.
- A read row's workspace comes from the path: `:workspaceId`, else `:workspaceIdentifier`, else the `:id` user's audit workspace, else the on-behalf-of user's. The audit workspace is `findAuditWorkspaceId`: default workspace, else oldest active membership, else oldest membership. No workspace, no row.
- The audit page has no labels for External API actions, so they are not in its Actions filter; filter by user and date.

## Related modules

- `audit-logs`, `app/interceptors/response.interceptor.ts`: where rows are written.
- `personal-access-tokens`: PATs are not accepted on these routes (`PAT_UNASSIGNED_MODULES`).
