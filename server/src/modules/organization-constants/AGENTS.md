# organization-constants module

Owns **Workspace Constants** and **Workspace Secrets**: named values that apps reference as `{{constants.name}}` and `{{secrets.name}}`, with one value per Environment. Code still says `organization` for Workspace. A Global and a Secret can share a name; the unique key is (name, workspace, type).

## Key files

| File | Role |
|---|---|
| `controller.ts` | v1 endpoints. The app builder and Cypress tests use them. Keep the contract under "v1 contract" below; any other change needs the callers checked. |
| `controller.v2.ts` | v2 endpoints under `/api/v2/organization-constants`: `GET /`, `GET /:id`, `POST /`, `PATCH /:id`, `POST /bulk-delete`. For the Constants page. |
| `service.ts` | v1 methods, plus `listConstants`, `getConstant`, `createConstant`, `updateConstantValues`, `bulkDeleteConstants`. |
| `util.service.ts` | Value writes (`updateOrgEnvironmentConstant`, `touchConstant`), encrypt/decrypt, run-time resolution (`getOrgEnvironmentConstants`). |
| `helpers/constants-list.ts` | Pure: merge, filter, count, sort and page the list. Pinned rows lead the sequence. |
| `helpers/pin-order.ts` | Pure: `planPinInsert`, where a new pin lands in the pinned group. |
| `pins.controller.ts`, `pins.service.ts` | Per-user pins: `POST /pins`, `PUT /pins/order`, `DELETE /pins/:constant_id` under `/api/v2/organization-constants`. Registered in `module.ts` directly, so EE needs no counterpart. Gated on `FEATURE_KEY.LIST`. |
| `helpers/constant-values.ts` | Pure: which environments a write touches, the keep-one-value check, duplicate-name error detection. |
| `dto/v2/` | v2 request and response DTOs. Responses are strict `@Exclude` classes; build them with `plainToInstance`. |
| `services/environment-constants.service.ts` | Reads `.env` constants. CE throws. |

## Edition split

- EE: `server/ee/organization-constants/` extends the CE classes. `controller.v2.ts` only re-declares the constructor.
- Edition seams in CE `service.ts`. EE overrides both:
  - `listEnvironmentConstants`: the `.env` constants. CE returns `[]`.
  - `isMultiEnvironmentEnabled`: whether each environment may hold its own value. CE returns `false`.
- Keep license checks behind the seam. Do not put license logic in the v2 write paths.

## v1 contract

- `GET /decrypted` and `GET /secrets` return every constant with a `values` list per environment. Secret values are `********` (empty string where the environment has no value); plaintext is never returned. This holds in both editions, so CE `/secrets` returns masked rows, not names only.
- `POST` and `PATCH` accept a constant name of 1 to 50 characters.
- Run-time lookup (`getOrgEnvironmentConstants`) reads all asked constants with one statement and matches name, workspace and type.

## Invariants

- A Secret's plaintext never leaves the server from list, read, create or update endpoints. Only run-time resolution decrypts it. v1 `/decrypted` masks Secrets too.
- The `.env` constants cache is process memory shared by all requests. Read it; never mutate it. Helpers copy what they change.
- Every value write goes through `updateOrgEnvironmentConstant`, which calls `touchConstant`. That sets `updated_by` and `updated_at` on the constant row, because values live in a child table.
- Without the multi-environment license, a write sets the one value in EVERY environment (create and update; `null` is rejected). With it, only the listed environments change, and an update cannot leave a constant with no value anywhere.
- Resolution is type-aware: `getOrgEnvironmentConstants` takes a `type` (Global, Secret, Server) with each name and looks up by name, workspace and type, so a Global and a Secret with one name never return each other's value. It returns `null` when no constant matches; callers (`resolveConstants`) then leave the `{{ }}` text as it is.
- A duplicate (name, type) is detected from the Postgres unique violation, not a pre-check, so concurrent creates cannot both succeed.
- Create and update run in one transaction. Request checks (environments, license rule, keep-one-value) run before the first write.
- Rows from `.env` have the synthetic id `env:<type>:<name>`. They are read-only: bulk delete skips them.

## Pins

- Table `pinned_items`, shared with apps, folders and data sources: a `constant_id` column (FK to the constant, cascade) beside the existing resource columns; the check requires exactly one to be set and `(user_id, branch_id, constant_id)` is unique. Constants have no branches, so pins sit on the workspace default branch and move with it (`ensureDefaultBranch` in `git-sync-configs/util.service.ts`, CE and EE). The list reads only default-branch pins. No default branch yet (mid-upgrade) → writes return 503. `position` is relative within a type, so Global and Secret keep separate orders.
- List: `pinned_ids` (database pins in order) then `local_pins` (the caller's `.env` ids, from the device) lead the sequence, then the rest by sort. Search and source filters apply to pinned rows too. Paging runs over the whole sequence. `counts.pinned` counts pinned rows of the active type. A key that matches no row is ignored.
- Pin: ids from another workspace or type are dropped, not rejected. The new pin goes before the first existing pin the active `sort` ranks after it (`planPinInsert`), so a dragged order gives one answer; a bulk batch is sorted first.
- Reorder takes any subset of the pinned ids: those pins keep the slots they hold and swap order among themselves. An id that is not pinned is a 400.
- Every write takes `pg_advisory_xact_lock` on user and type, so two tabs cannot compute positions from the same snapshot.
- `.env` constants have no row, so they cannot be pinned on the server; the client keeps those pins on the device.

## Gotchas

- The list is built in memory because `.env` constants live in process memory. This is fine up to a few thousand constants per Workspace. Past that, move filter, sort and paging into SQL for database rows and merge `.env` rows after.
- The v1 controller declares `GET :appId`, which shadows any static GET path added after it. That is why v2 is a separate controller with its own version prefix.
- The `.env` cache is never invalidated; a change to the variables needs a restart.
- Every workspace constant is listed in every environment. One with no value in the selected environment has `has_value: false` and `value: null`; tab counts and `total` include it. An `.env` constant exists only where its variable is set, so it is left out of an environment where it has no value (and then does not hide a workspace constant of the same name).
- In e2e tests a failed statement (the 409 case) aborts the suite transaction until the next test's savepoint rolls back. Put the follow-up request in a separate `it`.

## Related modules

- `app-environments`: the Environment list and the `enabled` flag.
- `data-sources`: its `resolveConstants` and `resolveConstantsInTexts` call `getOrgEnvironmentConstants` to resolve references at run time.
- `encryption`: column encryption of stored values.
