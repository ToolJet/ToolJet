# external-apis module

The ToolJet API (`/api/ext/*`, `/api/v2/ext/*`): instance-level user, workspace, group, app and ToolJet Database operations for scripts and integrations. Community answers 403/404; the implementation is in `server/ee/external-apis/`.

## Key files

| File | Role |
|---|---|
| `constants/feature.ts` | Feature keys; an audit row's action defaults to the route's feature key |
| `helpers/audit-actor.ts` | `tj-on-behalf-of` parsing and `applyExternalApiActor` (CE, pure) |
| `ee/auth/guards/external-api-security.guard.ts` | Shared secret check; resolves `tj-on-behalf-of` onto `request.tj_external_api_actor` |
| `ee/external-apis/read-audit.ts` | `@AuditExternalApiRead(scope)` + interceptor for read audits |
| `ee/external-apis/{service,util.service}.ts` | Route logic and write audits |

## Audit invariants

- Requests authenticate with one shared secret, so services act as a workspace admin (`getAdminUserForOrg`: oldest active admin, deterministic) and audit rows use that admin as `user_id`.
- `tj-on-behalf-of: <user id|email>` is asserted by the secret holder. It changes only audit attribution (`user_id` = that user, `metadata.externalApi.onBehalfOf`, `fallbackActorId` = the admin), never authorization or the acting user. Unknown user → 400.
- Every ext audit row gets `metadata.externalApi.authMethod`. Rows set through `RequestContext.setLocals` get the actor in `ResponseInterceptor`; the one direct `auditLogEntry` emit (create user, one row per workspace) calls `applyExternalApiActor` itself. A new direct emit must do the same.
- Write audits: create user, update user, update user role (also when unchanged, `metadata.changed`), user metadata (v1 PUT and v2 PATCH), PATCH user workspace (status and custom group changes only, no row for a no-op), group create/update/delete.
- Read audits are opt-in per handler via `@AuditExternalApiRead` and only when `EXTERNAL_API_AUDIT_READS=true`. They store path params and query keys, never request or response bodies. A read with no resolvable workspace writes no row.
- External API actions are not in the audit page's Actions filter (no `auditLogsKey`); filter by user and date.

## Related modules

- `audit-logs`, `app/interceptors/response.interceptor.ts`: where rows are written.
- `personal-access-tokens`: PATs are not accepted on these routes (`PAT_UNASSIGNED_MODULES`).
