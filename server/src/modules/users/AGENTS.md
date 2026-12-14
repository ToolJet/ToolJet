# users module

Owns instance-level **users** (code entity `User`): the super-admin user list, user type, passwords and
MFA on the dashboard, and the read side of External API v2 Users (`/api/v2/ext/users`).

## Domain terms

- **User identifier** (v2 paths) — a user id, else an email matched case-insensitively
  (`UserRepository.findByIdentifier`, 404 when missing).

## Key files

| File | Role |
|---|---|
| `controller.ts` | Dashboard routes under `/api/users` (CE stubs, EE routes) |
| `users.controller.v2.ts` | External API v2 `GET /users`, `/users/:userIdentifier`, `/users/:userIdentifier/workspaces` (CE stub, EE routes) |
| `service.ts` | Dashboard methods (EE) and the `*V2` reads in the CE base class |
| `repositories/repository.ts` | `findByIdentifier`, `queryInstanceUsers` (v2 list), dashboard fetchers |
| `dto/v2.ts` | Users v2 request/response DTOs, shared with `organization-users` (PATCH lives there) |
| `constants/features.ts`, `ability/index.ts` | Dashboard and v2 feature config and CASL rules, side by side |
| `constants/audit-actions.ts` | `user.updated`, `user.archived`, `user.unarchived` |

## Edition split

- EE (`ee/users/`) implements the dashboard service and registers the v2 routes.
- `ee/users/guards/external-api-user.guard.ts` resolves `:userIdentifier` into `tj_target_user`; the
  `organization-users` v2 controller uses it too.
- v2 routes need `LICENSE_FIELD.EXTERNAL_API`.

## Invariants & gotchas

- **One password write path.** EE `UsersService.updatePassword(userId, actor?, password, manager?)` hashes,
  resets the retry count and expiry and ends every session of the user, for the dashboard and for
  Users v2. The legacy audit locals are set only when an actor is passed.
- Users v2 reads share the super-admin rule of `GET_ALL_USERS`. A non-super-admin PAT gets 403.
- The v2 user guard runs **after** the permission guard: the rules don't depend on the target, and
  resolving first would let a caller who isn't allowed tell a known email (403) from an unknown one (404).
- `GET /users/:id/workspaces` lists every membership, whatever its status; `status` is the
  membership's, `default` is the workspace's.

## Related modules

- `organization-users` — Users v2 PATCH, archive and unarchive (the dashboard's archive-all writes).
- `external-apis` — `ExternalApiAuthGuard`, pagination headers, the v2 placement rule.
- `audit-logs` — `UserAuditAdapter`.
