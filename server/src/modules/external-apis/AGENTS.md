# external-apis module

Owns the **External API**: a machine-to-machine REST surface (`/api/ext/...`, `/api/v2/ext/...`)
for managing Users, Workspaces, Apps, Modules, and Workspace Groups from outside the product,
authenticated by a static bearer token rather than a user session.

## Domain terms

- **v1** vs **v2** — v1 (`ExternalApisController`, `...AppsController`, `...GroupsController`,
  `...ModulesController`) is the original surface: git-sync, workspace-scoped user/group
  management, curated app import/export. v2 (`*ControllerV2`) is a newer, cleaner-contract surface
  under `/api/v2/ext/...`. Here: only the two app-access reads (`GET /workspaces/:w/users/:u/apps`,
  `GET /workspaces/:w/apps/:a/users`, `controllers/app-access.controller.v2.ts`). Workspaces v2,
  Users v2, Workspace Users v2, Apps v2, Modules v2, Workflows v2, Folders v2, Workspace Groups v2, Workspace Constants v2, Versions v2, Environments v2 and Data Sources v2 live in their domain modules, see "Where v2 routes live". Mounted
  side by side with v1.
- **Identifier resolution** — `:userIdentifier` accepts an id, then falls back to email
  (`UserRepository.findByIdentifier`); `:workspaceIdentifier` accepts an id, then slug, then name
  (`OrganizationRepository.findByIdentifier`) — no status filter, so an archived workspace still resolves.
- **Users v2 vs Workspace Users v2** — both wrap a `User`/`OrganizationUser` pair but serve
  different callers. Users v2 is platform-wide account management (archiving archives every
  membership; unarchiving restores the user only, as the dashboard does). Workspace Users v2 is
  membership management scoped to one workspace (`role`,
  workspace-scoped `status`, custom groups) — archiving a Workspace User only touches that one
  `OrganizationUser` row. Don't conflate the two archive semantics.

## Key files

| File | Role |
|---|---|
| `module.ts` | `register()` — `getProviders()`'s file list + `controllers` array is the actual wiring; a new controller does nothing until added to both |
| `Interfaces/IController.ts` | Interfaces the CE stubs implement and EE controllers extend/override |
| `dto/index.ts` | All v1 + v2 request/response DTOs |
| `constants/index.ts`, `constants/feature.ts`, `types/index.ts` | `FEATURE_KEY` enum + `FEATURES` config (license/gating) + the `Features` interface forcing every key to be mapped |
| `controllers/*.v2.ts` (CE) | Stub controllers, no HTTP decorators — CE never registers these routes |
| `ee/external-apis/controllers/*.v2.ts`, `service.ts`, `util.service.ts` | Real v2 implementation |
| `ee/external-apis/guards/external-api-auth.guard.ts` | PAT or shared secret; sets `tj_auth`, `tj_workspace`. Injects only `ConfigService` + `OrganizationRepository`, so any module can use it |
| `ee/external-apis/guards/external-api-workspace.guard.ts` | Routes under `/workspaces/:workspaceIdentifier`: 404 for a missing, archived or (non-super-admin PAT) foreign workspace; a super-admin PAT acts in the path workspace |
| `helpers/acting-user.ts` | The user a v2 write runs as: the PAT owner, or for the shared secret the workspace admin, falling back to the oldest active super admin (a v2-created workspace has no admin) |
| `helpers/pagination-headers.ts` | `X-Total-Count` and `Link` headers for v2 lists |
| `helpers/v2-workflow-licence.ts` | `asV2WorkflowLicence(guard)`: the dashboard's 404 "workflows not licensed" from a count guard becomes 451 on v2 routes |

## Edition split

CE only defines v2 interfaces/DTOs/stub controllers — no route decorators, so CE 404s, not 501.
Resource v2 controllers live in their domain modules (see the resource table) and use
`ExternalApiAuthGuard` (shared secret or PAT). The only v2 controller left here is
`controllers/app-access.controller.v2.ts` (`/users/:u/apps`, `/apps/:a/users`), which still uses the
older shape: the EE subclass adds the decorators, `ExternalApiSecurityGuard` and `InitFeature`, gated by
`FeatureAbilityGuard` (licence — CE 404s, starter 451s) then `ExternalApiSecurityGuard` (bearer token).

**PAT-enabled v2 routes** (Workspaces, Users, Workspace Users, Apps, app import/export, Modules, Workflows, Folders, Workspace Groups, Workspace Constants, Versions, Environments and Data Sources) use class-level `ExternalApiAuthGuard`, which accepts a
workspace PAT (`Bearer tj_pat_…`) or the shared secret (`Basic …`) and runs before the permission
guard. Shared-secret callers get only the instance-licence check (`AbilityGuard`, `tj_auth === 'api_key'`);
PAT callers go through the domain module's CASL rules. These routes write audit events (`audit-logs/AGENTS.md`).

### Where v2 routes live

A v2 route lives in the **module that owns its dashboard counterpart**, as a sibling
`*.controller.v2.ts` (CE stub + EE subclass), and calls that module's service. Workspaces v2 is the
reference: create in `setup-organization`, the rest in `organizations`.
- **Keys, config and CASL rules** sit beside the dashboard's in the domain module. One
  `can([DASHBOARD_KEY, V2_KEY])` per shared predicate; v2-only conditions sit next to it.
- **Writes reuse the dashboard's service functions.** Create, update, archive, delete and the like
  must call the same function the dashboard calls, refactored if needed (optional `manager`, optional
  actor, target id instead of session) so both controllers share it. The `*V2` method adds only the
  v2 contract: identifier lookup, v2-only rules, status-code mapping (e.g. dashboard 406 → v2 409),
  response shape. Never write entities directly in a `*V2` method when a dashboard service does that
  write. Reads (list/get) may use new query functions when the dashboard's is hard to reuse.
  v2 methods go in the CE base service so the EE subclass inherits them under the module's token.
- **v2 features set `skipAuditLogs: true`.** They are audited through `audit_events`; the shared
  services also set legacy audit locals for the dashboard.
- **One controller class has one URL prefix and one module id.** A resource whose dashboard routes
  span modules gets one v2 controller per module; Users v2 spans `USER` and `ORGANIZATION_USER`.
- **Workspace-nested routes** (`/workspaces/:workspaceIdentifier/...`) put `ExternalApiWorkspaceGuard`
  right after the auth guard, and write through `actingUser(...)` so dashboard functions get an actor
  whose `organizationId` is the path workspace.
- **Error `code` passthrough:** `AllExceptionsFilter` copies `exception.response.code` into the body as `code` for `/api/v2/ext/` routes only.
- **Per-resource rules** (apps, modules, folders, groups, versions, data sources) read `tj_app` /
  `tj_resource_id`. Resolve the path identifier before the permission guard, as
  `ExternalApiAuthGuard` does with `tj_workspace`, or non-admins are always denied. Apps, modules and
  workflows use `ee/apps/guards/v2-app.guard.ts` at class level (between the workspace and permission
  guards; a no-op on routes without an identifier), with the type from `@V2AppType(...)`. Folders use
  `ee/folders/guards/v2-folder.guard.ts` the same way, with `@V2FolderType(...)`. Versions add
  `ee/versions/guards/v2-version.guard.ts` after `V2AppGuard` (`:versionIdentifier` → `tj_app_version`).
  Data sources use `ee/data-sources/guards/v2-data-source.guard.ts` (`:dataSourceIdentifier` → `tj_data_source`).
  Groups use `ee/group-permissions/guards/v2-group.guard.ts` (`:groupId` → `tj_group`, plus the PAT owner's
  `tj_admin_groups`); constants use `ee/organization-constants/guards/v2-constant.guard.ts` (`:constantId` → `tj_constant`).
- **v2 services outside the CE base service.** Groups v2 and Constants v2 keep their methods in their own
  CE service (`services/groups-v2.service.ts`, `services/constants-v2.service.ts`), built by a factory provider
  that injects the edition's own dashboard services; a CE class name would resolve to the CE class on EE.

| v2 resource | Domain module | Dashboard keys it shares rules with |
|---|---|---|
| Workspaces | `ORGANIZATIONS` | `CREATE`, `UPDATE`, `GET`, `WORKSPACE_ARCHIVE`/`UNARCHIVE`, `SET_DEFAULT` |
| Workspace Users, **built** | `ORGANIZATION_USER` (`workspace-users.controller.v2.ts`) | `USER_INVITE`, `USER_BULK_UPLOAD`, `USER_UPDATE`, `USER_ARCHIVE`/`UNARCHIVE`, `VIEW_ALL_USERS` |
| Users (instance), **built** | `USER` (reads) + `ORGANIZATION_USER` (PATCH, archive, unarchive) | `GET_ALL_USERS`, `USER_ARCHIVE_ALL`/`USER_UNARCHIVE_ALL` |
| Apps, **built** | `APP` (`apps.controller.v2.ts`, `V2AppGuard`) | `CREATE`, `UPDATE`, `DELETE`, `GET_ONE`, `GET`; release → `RELEASE` |
| App import / export, **built** | `IMPORT_EXPORT_RESOURCES` (`resources.controller.v2.ts`, hosts every app type) | `APP_RESOURCE_IMPORT`, `APP_RESOURCE_EXPORT` |
| Modules, **built** | `MODULES` (`modules.controller.v2.ts`, all seven routes incl. import/export, `V2AppGuard`, modules licence via `FeatureGuard`) | `CREATE_MODULE`, `IMPORT_MODULE`, `UPDATE_MODULE`, `DELETE_MODULE`, `EXPORT_MODULE` |
| Workflows, **built** | create → `WORKFLOWS` (`controllers/workflows.controller.v2.ts`, `WorkflowCountGuard`); list/get/PATCH/DELETE → `APP` (`apps/app-workflows.controller.v2.ts`, `V2AppGuard`); import/export → `IMPORT_EXPORT_RESOURCES` | `CREATE_WORKFLOW`; `GET`, `GET_ONE`, `UPDATE`, `DELETE` (workflow rules in `workflow.ability.ts`); `APP_RESOURCE_IMPORT`, `APP_RESOURCE_EXPORT` |
| App / module / workflow folders, **built** | `FOLDER` (`folders.controller.v2.ts`: one controller per folder type, `V2FolderGuard`) | `CREATE_FOLDER`, `UPDATE_FOLDER`, `DELETE_FOLDER` |
| Workspace groups + group users, **built** | `GROUP_PERMISSIONS` (`workspace-groups.controller.v2.ts`, `V2GroupGuard`) | `CREATE`, `UPDATE`, `DELETE`, `GET_ONE`, `GET_ALL`, `ADD_GROUP_USER`, `GET_ALL_GROUP_USER`, `DELETE_GROUP_USER` |
| Workspace constants, **built** | `ORGANIZATION_CONSTANT` (`constants.controller.v2.ts`, `V2ConstantGuard`) | `CREATE`, `UPDATE`, `DELETE`; reads with `GET_FROM_ENVIRONMENT` |
| App / module / workflow versions, **built** | `VERSION` (`versions.controller.v2.ts`: one controller per type, `V2AppGuard` + `V2VersionGuard`); release → `APP` (`apps/releases.controller.v2.ts`) | `GET`, `GET_ONE`, `APP_VERSION_CREATE`, `APP_VERSION_UPDATE` (PATCH and save), `APP_VERSION_DELETE`, `PROMOTE`; `RELEASE` |
| Environments, **built** | `APP_ENVIRONMENTS` (`environments.controller.v2.ts`, read only) | `GET_ALL` |
| Data sources, **built** | `GLOBAL_DATA_SOURCE` (`data-sources.controller.v2.ts`, `V2DataSourceGuard`) | `GET`, `TEST_CONNECTION`, `QUERIES_LINKED_TO_DATASOURCE` |

## Invariants & gotchas

- Users v2 and Workspace Users v2 rules (status values, 409s, create, bulk, unarchive) live in
  `organization-users/AGENTS.md`; archive/unarchive return 200 with an empty body.
- **Guard metadata is inherited.** Never put class-level `@UseGuards` on a CE stub controller
  whose EE subclass needs its own guard order: `@UseGuards` appends to the parent's list, so the
  stub's guards run first.
- App-access reads still use `ExternalApiSecurityGuard` (shared secret only) and `#resolveWorkspace`
  (active workspaces by id or slug); they are not audited.

## Related modules

- `organizations`, `setup-organization` — own the Workspaces v2 routes, rules and service methods.
- `audit-logs` — the `denied` hook and the `audit_events` table.
- `personal-access-tokens` — `authenticatePatRequest` is shared with `PatAuthGuard`.
- `users`, `organization-users` — own the Users v2 and Workspace Users v2 routes, rules and service methods.
- `group-permissions`, `organization-constants` — own the Workspace Groups v2 and Workspace Constants v2 routes.
