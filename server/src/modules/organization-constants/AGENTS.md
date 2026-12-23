# organization-constants module

Owns **Workspace Constants** and **Workspace Secrets**: named values that apps reference as `{{constants.name}}` and `{{secrets.name}}`, with one value per Environment. Code still says `organization` for Workspace. A Global and a Secret can share a name; the unique key is (name, workspace, type).

## Key files

| File | Role |
|---|---|
| `controller.ts` | v1 endpoints. The app builder and Cypress tests use them. Keep the contract under "v1 contract" below; any other change needs the callers checked. |
| `controller.v2.ts` | v2 endpoints under `/api/v2/organization-constants`: `GET /`, `GET /:id`, `POST /`, `PATCH /:id`, `POST /bulk-delete`. For the Constants page. |
| `service.ts` | v1 methods, plus `listConstants`, `getConstant`, `createConstant`, `updateConstantValues`, `bulkDeleteConstants`. |
| `util.service.ts` | Value writes (`updateOrgEnvironmentConstant`, `touchConstant`), encrypt/decrypt, run-time resolution (`getOrgEnvironmentConstant`). |
| `helpers/constants-list.ts` | Pure: merge, filter, count, sort and page the list. Pinned rows lead the sequence. |
| `helpers/pin-order.ts` | Pure: `planPinInsert`, where a new pin lands in the pinned group. |
| `dependents.controller.ts`, `dependents.service.ts` | `GET /api/v2/organization-constants/:id/dependents`: what references one constant. Registered in `module.ts` directly, so EE needs no counterpart. Gated on `FEATURE_KEY.LIST`. |
| `delete-guard.ts` | The delete and rename guard: `findBlockedConstants`, `assertConstantUnused` (single), `assertConstantsUnused` (bulk). See "Delete and rename guard". |
| `dependents.queries.ts` | SQL builders for the reference scan; run by `OrganizationConstantRepository` (`findUsageScope`, `findDependents`, `countDependents`). |
| `helpers/constant-references.ts` | Pure: `CONSTANT_REFERENCE_PATTERN` (one pattern for Postgres and JS, pinned by a unit spec), `referencePrefix`. |
| `pins.controller.ts`, `pins.service.ts` | Per-user pins: `POST /pins`, `PUT /pins/order`, `DELETE /pins/:constant_id` under `/api/v2/organization-constants`. Registered in `module.ts` directly, so EE needs no counterpart. Gated on `FEATURE_KEY.LIST`. |
| `helpers/constant-values.ts` | Pure: which environments a write touches, the keep-one-value check, duplicate-name error detection. |
| `dto/v2/` | v2 request and response DTOs. Responses are strict `@Exclude` classes; build them with `plainToInstance`. |
| `services/environment-constants.service.ts` | Reads `.env` constants. CE throws. |

## Edition split

- Edition seams in CE `service.ts`:
  - `listEnvironmentConstants`: the `.env` constants. CE returns `[]`.
  - `isMultiEnvironmentEnabled`: whether each environment may hold its own value. CE returns `false`.
- Keep license checks behind the seam. Do not put license logic in the v2 write paths.

## v1 contract

- `GET /decrypted` and `GET /secrets` return every constant with a `values` list per environment. Secret values are `********` (empty string where the environment has no value); plaintext is never returned. This holds in both editions, so CE `/secrets` returns masked rows, not names only.
- `POST` and `PATCH` accept a constant name of 1 to 50 characters.
- Run-time lookup (`getOrgEnvironmentConstant`) matches name, workspace and type.

## Invariants

- A Secret's plaintext never leaves the server from list, read, create or update endpoints. Only run-time resolution decrypts it. v1 `/decrypted` masks Secrets too.
- The `.env` constants cache is process memory shared by all requests. Read it; never mutate it. Helpers copy what they change.
- Every value write goes through `updateOrgEnvironmentConstant`, which calls `touchConstant`. That sets `updated_by` and `updated_at` on the constant row, because values live in a child table.
- Without the multi-environment license, a write sets the one value in EVERY environment (create and update; `null` is rejected). With it, only the listed environments change, and an update cannot leave a constant with no value anywhere.
- Resolution is type-aware: `getOrgEnvironmentConstant` takes the `type` (Global, Secret, Server) and looks up by name, workspace and type, so a Global and a Secret with one name never return each other's value. It returns `null` when no constant matches; callers (`resolveConstants`) then leave the `{{ }}` text as it is.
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

## Dependents ("Used in")

- `GET /api/v2/organization-constants/:id/dependents?branch_id&scope=all&type&search&page&page_size`: the data source dependents contract, with `type` gaining `data_source`, `summary.environments` and `items[].environments`. No `branch_id` = default branch; `scope=all` = every branch. 400 malformed id (`.env` ids too: never scanned) or foreign `branch_id`; 404 unknown id or unknown branch.
- One scan serves the endpoint and the list: one `regexp_matches` pass per text, keyed on (prefix, name), so a Global and a Secret of one name stay apart and `API` never matches `API_URL`. Scanned: components (every json column), pages, event handlers, data queries, `app_versions` definition/global_settings/page_settings (workflow nodes live in `definition`), global data source options per environment (`workspace_constant` holds the reference of an encrypted field). Json reads go through `readableJson`.
- Known false negatives, all accepted: a bare read outside `{{ }}` (`constants.X` in plain text), and computed access (`constants['X']`). Inside any `{{ }}` block `constants.NAME` / `secrets.NAME` (whitespace around the dot and optional chaining allowed: `constants . NAME`, `constants?.NAME`) counts when NAME ends at a non-identifier character (`[A-Za-z0-9_$]` continues one) or the end of the expression, so concatenation, method calls and mixed text are found and `API` never matches `API_URL` or `API2`. The scan is two passes, shared by the dependents scan and the list count: the identifier pass (`CONSTANT_REFERENCE_PATTERN`) over everything from the first `{{` to the last `}}` (`CONSTANT_EXPRESSION_PATTERN`, because an expression can hold an inner `}}`; text between two blocks is over-reported) and the whole-stored-key pass below over each lazy block (`CONSTANT_BLOCK_PATTERN`). The patterns run in PostgreSQL 13, which rejects `\S`, `\D` and `\W` inside brackets. Create enforces identifier names, but v1 PATCH renames to any 1-50 characters (`API-HOST`), and the backend resolver (`resolveConstants` in `data-sources/util.service.ts`) reads a block that is exactly `{{constants.<key>}}` as one whole key. So `CONSTANT_STORED_NAME_PATTERN` also runs on each lazy block's expression and reads that whole key; the frontend cannot evaluate such a name, the backend can. The two reference passes are one `LATERAL ... UNION ALL` in `usageRefsCtes`.
- Known false positive, accepted: `{{ "constants.API" }}` (a string literal inside a block) counts as a use, so it can block a delete; telling it apart from a real read needs a JavaScript tokenizer.
- Dependents are distinct apps, modules, workflows and data sources across all environments. A data source's environment names come only from the workspace's own `app_environments` (an option row pointing at another workspace's environment id adds nothing). Stubs are never items or in `total`; `summary.unhydrated` counts stub apps of the branch scope.
- Environments: an app, module or workflow is per version, so `['All']`. A data source lists the environment names whose options hold the reference. `summary.environments` = every workspace environment once any app, module or workflow uses it, else the distinct data source environments.
- `has_access`: `canEditInBuilder` for apps, modules and workflows with deferred folder membership, joined on `app_use.use_branch_id`; `canEditDataSource` for a data source. No-access rows are still listed.
- List: `used_in_count` (null on `.env` rows), `used_in=used|unused` (`.env` rows match neither), `used_in_desc|asc` (null last), optional `branch_id`; absent = every branch (the delete scope), present = that branch. The count equals the dependents total for the same scope (`scope=all` when `branch_id` is absent). Pin placement under a `used_in` sort ranks by name: the pins service has no counts.

## Delete and rename guard

- A delete or rename of a used constant is refused with 400. "Used" = the dependents lookup at `scope=all` (every branch and environment) lists someone; a use anywhere in the workspace blocks either operation. Stub-only use does not block (stubs are never listed). The guard and `GET /:id/dependents?scope=all` read the same scan, so they cannot drift; a spec pins the parity.
- One count scan for all requested constants, then names (up to 5) only for the blocked ones. `.env` constants have no row and never block.
- v1 `DELETE /:id`: `Cannot delete this constant.\nUsed by:\n<name>...\nand N more`. Bulk `POST /bulk-delete`: all or nothing, 400 with `message` (`Cannot delete these constants.` then `NAME: dependents` for up to 5 constants) and `blocked_ids` (every blocked id, in the caller's spelling) in the body; nothing is deleted. The global exception filter forwards `blocked_ids`. Unused ids, `.env` ids and malformed ids behave as before (`skipped_ids`); a batch mixing a used id with an unknown one is refused.
- Guarded deletes: the v1 `DELETE /:id`, bulk `POST /bulk-delete`, and removing a constant from every environment (the whole-constant delete). Blanking one environment of several and v2 PATCH are value changes.
- v1 `PATCH /:id` locks the stored constant row and checks usage of its old name and type before writing a changed name or any accompanying value. The refusal uses the single-delete format with `Cannot rename this constant.` as its first line. Same-name and value-only updates bypass the guard.
- A reference saved between the check and the delete or rename is not prevented; runtime leaves unresolved `{{constants.X}}` text as it is.

## Gotchas

- The scan reads every text of every saved version in the workspace once per list request (the count column needs all constants). Past a few hundred thousand components, cache the counts or move them to a maintained table.

- The list is built in memory because `.env` constants live in process memory. This is fine up to a few thousand constants per Workspace. Past that, move filter, sort and paging into SQL for database rows and merge `.env` rows after.
- The v1 controller declares `GET :appId`, which shadows any static GET path added after it. That is why v2 is a separate controller with its own version prefix.
- The `.env` cache is never invalidated; a change to the variables needs a restart.
- Every workspace constant is listed in every environment. One with no value in the selected environment has `has_value: false` and `value: null`; tab counts and `total` include it. An `.env` constant exists only where its variable is set, so it is left out of an environment where it has no value (and then does not hide a workspace constant of the same name).
- In e2e tests a failed statement (the 409 case) aborts the suite transaction until the next test's savepoint rolls back. Put the follow-up request in a separate `it`.

## Related modules

- `app-environments`: the Environment list and the `enabled` flag.
- `data-sources`: its `resolveConstants` calls `getOrgEnvironmentConstant` to resolve references at run time.
- `encryption`: column encryption of stored values.
