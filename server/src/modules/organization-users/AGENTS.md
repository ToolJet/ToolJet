# organization-users module

Owns **workspace memberships** (code entity `OrganizationUser`): invite, bulk upload, role and name
changes, archive and unarchive, per workspace and across all of a user's workspaces. It also hosts
the writes of External API v2 Users (`PATCH /users/:id`, `.../archive`, `.../unarchive`) and all of
External API v2 Workspace Users (`/workspaces/:workspaceIdentifier/users...`).
EE bulk upload: `server/ee/organization-users/AGENTS.md`.

## Key files

| File | Role |
|---|---|
| `controller.ts` | Dashboard routes under `/api/organization-users` |
| `users.controller.v2.ts` | External API v2 Users writes (CE stub, EE routes) |
| `workspace-users.controller.v2.ts` | External API v2 Workspace Users (CE stub, EE routes) |
| `service.ts` | Shared writes (`archiveFromAll`, `unarchiveUser`, `archive`, `unarchive`, `updateOrgUser`, `inviteNewUser`) and the `*V2` methods |
| `util.service.ts` | `inviteNewUser`, `handleGroupsAndRoleChanges`, `updateUserDetails`, `updateUserStatus`, v2 response loading |
| `repository.ts` | `queryUserWorkspaces`, `queryWorkspaceMembers`, `findWorkspaceMember` and dashboard queries |
| `dto/v2.ts` | Workspace Users v2 request/response DTOs and mappers |
| `constants/feature.ts`, `ability/index.ts` | Dashboard and v2 feature config and CASL rules, side by side |
| `constants/audit-actions.ts` | `workspace_user.created`, `.updated`, `.archived`, `.unarchived` |

## Edition split

- EE (`ee/organization-users/`) overrides `archive`, `onArchiveFromAll` (revokes group-admin roles) and
  `inviteNewUser` (password-domain check), and registers the v2 routes. v2 service methods live in the CE base class.
- `ee/organization-users/guards/external-api-workspace-user.guard.ts` resolves `:userIdentifier` into
  `tj_target_user` and `tj_organization_user` (404 when not a member of `tj_workspace`). It is route-level,
  so it runs after the permission guard and a caller who isn't allowed can't probe which emails exist.

## Invariants & gotchas

- **One write path per change.** Users v2 archive calls `archiveFromAll`, unarchive calls
  `unarchiveUser`, a name calls `updateUserDetails`, a password calls `UsersService.updatePassword`.
  Workspace Users v2 create calls `inviteNewUser`, PATCH calls `updateOrgUser`, archive calls `archive`,
  unarchive calls `unarchive`. Each takes an optional actor and `manager`; every v2 write is one transaction.
- **Users v2 PATCH refuses `password` from a PAT** (403 in the ability, `patSetsPassword`); the shared secret may
  set it. A super-admin token must not become a lasting login to another account.
- The actor comes from `actingUser(...)` (PAT owner, or the workspace admin for the shared secret); its
  `organizationId` is the path workspace, which is how the dashboard functions pick the workspace.
- `archiveFromAll` refuses a self-archive (406). v2 answers 409 (`asV2Conflict`), and 409 when the
  user is already archived (archive) or not archived (unarchive).
- **Unarchive restores the user only**: memberships stay archived and are restored one workspace at
  a time, as on the dashboard. A user archived while invited comes back `invited`.
- Legacy audit locals are set only when an actor is passed; v2 features set `skipAuditLogs` and are
  audited through `audit_events` (`user.*`, `workspace_user.*`).
- Users v2 PATCH: `status` takes `active` or `archived` only (400 otherwise); `active` unarchives an
  archived user and is a no-op otherwise; email and id are immutable; a PATCH that changes nothing is
  a 200 with no event. Archive and unarchive return 200 with an empty body.
- Users v2 writes are super-admin only and share `USER_ARCHIVE_ALL` / `USER_UNARCHIVE_ALL`.

### Workspace Users v2

- CASL shares the dashboard keys: `USER_INVITE`, `USER_BULK_UPLOAD`, `USER_UPDATE` (single and bulk PATCH),
  `USER_ARCHIVE`, `USER_UNARCHIVE`, `VIEW_ALL_USERS` (list, get, groups). Admins and super admins only.
- **Create is direct-active.** `password` is required; `inviteNewUser` runs with `{ password, activate: true }`:
  the user and membership are active, no invitation token, no welcome email. The password gets the dashboard's
  policy (`validatePasswordServer`, `PASSWORD_EXPIRY_DAYS`). An email that already belongs to an active user
  reuses that account and ignores `password`; a user still on a pending invite (no password yet) is activated
  with it and the invitation token is cleared. Already a member → 409 (also a concurrent duplicate's
  unique violation, 23505); archived instance user → 422 (unarchive through Users v2 first). All remapped in `asV2CreateError`.
- **Bulk create** (`POST /users/bulk`): JSON `{ users: [...] }` or a multipart CSV in `file`
  (`name,email,password,role,userDetails.<key>`). Each entry is validated and created in its own transaction,
  so the batch is not atomic; 207 `{ created, errors }`. A licence limit (451) stops the batch: that entry and
  every later one are reported `LICENSE_LIMIT_REACHED`, entries created before it stay (and are audited).
  Entry codes: `VALIDATION_ERROR`, `DUPLICATE_EMAIL`, `UNPROCESSABLE_ENTITY`, `LICENSE_LIMIT_REACHED`; non-HTTP errors are logged, `ERROR`.
- **PATCH** takes `role` and/or `userDetails`. An unchanged role is not re-applied (it would
  re-run `editDefaultGroupUserRole`'s side effects). A non-empty `userDetails` replaces the whole metadata object;
  an empty or missing one leaves it alone, and `{}` answers the member unchanged (the PATCH released in 3.20 LTS
  behaved this way). A shared-secret demotion moves the user's apps to the oldest active admin other than the target. Custom
  groups are untouched: `handleGroupsAndRoleChanges` only replaces them when `addGroups` is given (the dashboard
  drawer always sends it). Bulk PATCH: 207 `{ updated, errors }`, one transaction per entry, `id` = user id or email;
  entry codes `INVALID_ENTRY` (no `id`, or neither field), `NOT_IN_WORKSPACE`, `LICENSE_LIMIT_REACHED`. A malformed
  field (bad `role`) is still a 400 for the request. The spec's codes are all produced.
- **Archive** keeps the dashboard's last-active-admin rule (400). 409 when already archived.
- **Unarchive** sets the membership `active` with no invitation or email (`unarchive(..., { activate: true })`;
  the dashboard sets `invited` and emails). 409 when the membership isn't archived. Archive and unarchive return
  200 with an empty body.
- Responses carry the user id as `id`, the role from the default group, and the **membership** status.
  The groups list is custom groups only.
- Audit: subject adapter `workspace_user` (target type `user`, `userDetails` sensitive). Bulk routes write one
  event per item (`bulk: { items: 'response.created' }`, `bulk: { items: 'response.updated', before: 'body.users', maxItems }`).

## Related modules

- `users` — identifier lookup, the v2 user guard, Users v2 DTOs and reads, `updatePassword`.
- `external-apis` — `ExternalApiAuthGuard`, `ExternalApiWorkspaceGuard`, `actingUser`, the v2 placement rule.
- `roles` — `editDefaultGroupUserRole` (role changes), `getUserRoles` (v2 list).
- `audit-logs` — `UserAuditAdapter`, `WorkspaceUserAuditAdapter`.
