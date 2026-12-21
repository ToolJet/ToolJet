# organization-constants module

Owns **Workspace Constants**: named values referenced as `{{constants.x}}` (Global, resolved client side) or `{{secrets.x}}` (Secret, resolved server side), with one value per Environment. The entity is `OrganizationConstant` (legacy "organization" = Workspace) with an `OrgEnvironmentConstantValue` row per environment.

## Domain terms

- **Managed constant** — stored in `organization_constants`; created from the dashboard or the External API.
- **Environment-variable constant** — `TOOLJET_{GLOBAL|SECRET}_CONSTANTS__<env>__<NAME>` (or a JSON map per env), parsed by EE `EnvironmentConstantsService`; never stored, read-only, and takes precedence over a managed constant of the same name and type.

## Key files

| File | Role |
|---|---|
| `service.ts` | Create/update/delete (`manager` optional); CE writes every environment, EE decides by `MULTI_ENVIRONMENT` |
| `util.service.ts` | Encryption of every value (`org_environment_constant_values`), per-environment delete |
| `services/environment-constants.service.ts` | CE stub; EE parses environment variables, cached per workspace for the process |
| `services/constants-v2.service.ts` | External API v2 (factory provider in `module.ts`) |
| `ability/index.ts` | Writes: admin, super admin or the `orgConstantCRUD` group flag; reads: every member |

## Edition split

- EE overrides `service.ts`/`util.service.ts` (multi-environment, environment-variable constants) and owns the v2 controller and `guards/v2-constant.guard.ts`.

## Invariants & gotchas

- A constant has a value row for **every** workspace environment from creation (empty string when unset).
- Without multi-environment, the dashboard writes a value to every enabled environment, whichever one is named.
- Dashboard deletes take an environment: they blank that value and drop the row once every other value is empty.
- Uniqueness is (name, type) per workspace on a DB constraint; check first inside a transaction.
- Environment-variable constants carry a random id per process, so their v2 ids aren't stable across restarts or pods.
- Never mask the cached environment-variable constants in place; copy first (`removeSecretValues` mutates).

## External API v2 (Workspace Constants)

- `/api/v2/ext/workspaces/:w/constants[/:constantId]`. Writes call the dashboard `create`/`update` and the per-environment delete with the request's `manager`; v2 adds the `values` list (`helpers/v2-values.ts`: `*` for every environment, one write per distinct value), masking and the spec codes (`CONSTANT_ALREADY_EXISTS`, `CONSTANT_READ_ONLY`, `CONSTANT_TYPE_IMMUTABLE`, `NOTHING_TO_UPDATE`, `MULTI_ENVIRONMENT_NOT_ENABLED`).
- DELETE removes the whole constant by clearing each environment in turn. Names follow the create rule (regex, ≤ 50) on update too. Secrets read as `**********` on every route; there is no reveal path.
- Audit target `constant`: `values.<environment name>` per environment, recorded only as changed for a Secret (`fieldsFor`); update reloads so a rotated secret is compared by fingerprint.

## Related modules

- `app-environments` — the environments values are keyed by; multi-environment licensing.
- `data-sources`, `data-queries` — resolve secrets at run time through `getOrgEnvironmentConstant`.
