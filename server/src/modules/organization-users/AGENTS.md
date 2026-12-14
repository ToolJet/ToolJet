# organization-users module

Owns **workspace memberships** (code entity `OrganizationUser`): invite, bulk upload, role and name
changes, archive and unarchive, per workspace and across all of a user's workspaces. It also hosts
the writes of External API v2 Users (`PATCH /users/:id`, `.../archive`, `.../unarchive`).
EE bulk upload: `server/ee/organization-users/AGENTS.md`.

## Key files

| File | Role |
|---|---|
| `controller.ts` | Dashboard routes under `/api/organization-users` |
| `users.controller.v2.ts` | External API v2 Users writes (CE stub, EE routes) |
| `service.ts` | Shared writes (`archiveFromAll`, `unarchiveUser`, `archive`, `unarchive`, `updateOrgUser`) and the `*UserV2` methods |
| `util.service.ts` | `updateUserDetails` (name), `updateUserStatus`, invite helpers |
| `repository.ts` | `queryUserWorkspaces` (Users v2 workspaces list) and dashboard queries |
| `constants/feature.ts`, `ability/index.ts` | Dashboard and v2 feature config and CASL rules, side by side |

## Edition split

- EE (`ee/organization-users/`) overrides `archive` and `onArchiveFromAll` (revokes group-admin roles)
  and registers the v2 routes. v2 service methods live in the CE base class.

## Invariants & gotchas

- **One write path per change.** Users v2 archive calls `archiveFromAll`, unarchive calls
  `unarchiveUser`, a name calls `updateUserDetails`, a password calls `UsersService.updatePassword`.
  Each takes an optional actor and `manager`; v2 runs the whole PATCH in one transaction.
- `archiveFromAll` refuses a self-archive (406). v2 answers 409 (`asV2Conflict`), and 409 when the
  user is already archived (archive) or not archived (unarchive).
- **Unarchive restores the user only**: memberships stay archived and are restored one workspace at
  a time, as on the dashboard. A user archived while invited comes back `invited`.
- Legacy audit locals are set only when an actor is passed; v2 features set `skipAuditLogs` and are
  audited through `audit_events` (`user.*`, `after: 'reload'`).
- Users v2 PATCH: `status` takes `active` or `archived` only (400 otherwise); `active` unarchives an
  archived user and is a no-op otherwise; email and id are immutable; a PATCH that changes nothing is
  a 200 with no event. Archive and unarchive return 200 with an empty body.
- Users v2 writes are super-admin only and share `USER_ARCHIVE_ALL` / `USER_UNARCHIVE_ALL`.

## Related modules

- `users` — identifier lookup, the v2 user guard, Users v2 DTOs and reads, `updatePassword`.
- `external-apis` — `ExternalApiAuthGuard`, the v2 placement rule.
- `audit-logs` — `UserAuditAdapter`.
