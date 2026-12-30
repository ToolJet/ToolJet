# group-permissions module

Owns workspace access-control groups: the three default role groups (Admin, Builder, End User) and
custom groups, plus the granular (per-resource) permissions attached to them. A "role" in ToolJet IS
a default group — `RolesRepository` (`@modules/roles`) is a `Repository<GroupPermissions>` filtered to
`type = 'default'`. This module manages group CRUD, group membership, group-level permission flags,
and granular permissions; the `ability` module consumes them to build `UserAllPermissions` for CASL.

## Domain terms

- **Group** — `GroupPermissions` entity → `permission_groups` table. `type`: `default` | `custom` (`GROUP_PERMISSIONS_TYPE`).
- **Role** — default group per workspace: `USER_ROLE.ADMIN | BUILDER | END_USER`. Every user has exactly one; role changes go through `roles` module, not group-user add/delete.
- **Custom Group** — admin-created group; grants extra permissions on top of a user's role. License-gated at runtime (see Edition split).
- **Group-level permission** — boolean columns on the group row (`appCreate`, `dataSourceDelete`, `orgConstantCRUD`, `tjdbCRUD`, `patCreate`, `patRevoke`, ...).
- **Granular permission** — `GranularPermissions` entity scoping a group to specific resources; `ResourceType`: `app`, `data_source`, `workflow`, `folder`. Workspace-constant access is NOT a granular type — it's the group-level `orgConstantCRUD` flag.
- **Group admin** (EE) — a workspace member of any role (Admin, Builder or End User) assigned to administer specific custom groups (`GroupAdmin` entity). End User group admins manage membership and can read (never edit) their group's granular permissions.

## Key files

| File | Role |
|---|---|
| `module.ts` | `SubModule.register()`; exports `GroupPermissionsUtilService`, `GranularPermissionsUtilService`, `GroupAdminService`; imports `RolesModule` |
| `service.ts` | Group CRUD facade + audit-log `RequestContext` locals; delegates to util service |
| `util.service.ts` | Core logic: validations, `createDefaultGroups()` (workspace bootstrap), `addUsersToGroup()`, `getGroupWithBuilderLevel()`, license gating, `deleteFromAllCustomGroupUser()` |
| `repository.ts` | `GroupPermissionsRepository` — group/user/granular queries |
| `services/granular-permissions.service.ts` | Granular permission CRUD per `ResourceType` |
| `services/duplicate.service.ts` | Group duplication (CE copies app permissions only) |
| `services/group-admin.service.ts` | CE: empty stub class; all group-admin logic lives in EE override |
| `util-services/license.util.service.ts` | `GroupPermissionLicenseUtilService` — CE stub (`isCustomGroupsEnabled` → false) |
| `constants/index.ts` | `USER_ROLE`, `GROUP_PERMISSIONS_TYPE`, `ResourceType`, `DEFAULT_GROUP_PERMISSIONS`, `DEFAULT_RESOURCE_PERMISSIONS`, `FEATURE_KEY` |
| `constants/error.ts` | `ERROR_HANDLER` messages + DB-constraint mappings |
| `ability/index.ts` | `FeatureAbilityFactory` for this module's own endpoints (see Invariants) |

## Edition split

- EE override: `server/ee/group-permissions/` — services extend CE via `super()`.
  - `license.util.service.ts` reads real license terms (`LICENSE_FIELD.CUSTOM_GROUPS`, `PLAN`, promote/release features).
  - `service.ts` — `duplicateGroup` adds data_source/workflow/folder/group-admin copying; `getAllGroup` filters custom groups to those a group admin administers.
  - `constants/index.ts` overrides `DEFAULT_GROUP_PERMISSIONS` (omits `tjdbCRUD`/`appPromote`/`appRelease` keys).
  - Group-admin controllers/guards are functional only in EE (`guards/group-existance.guard.ts` populates `request.tj_admin_groups`).
- Custom groups exist as data in all editions, but management is license-gated: invalid license → mutations on custom groups throw 403 `INVALID_LICENSE`; `CUSTOM_GROUPS` feature off → listing marks them `disabled: true`; basic/starter plans are read-only (`isRestrictedPlan`).

## Invariants & gotchas

- Default groups are immutable identity: cannot rename, delete, or directly add/remove members (`DEFAULT_GROUP_NAME_UPDATE`, `DEFAULT_GROUP_UPDATE_NOT_ALLOWED`, `DELETING_DEFAULT_GROUP_USER`). Role changes route through `roles` module (`FEATURE_KEY.USER_ROLE_CHANGE`).
- One DEFAULT group per user per workspace: `addUsersToGroup` into a default group drops the user's other default memberships, after the end-user confirmation checks and never removing the last active Admin (`RolesUtilService.assertActiveAdminRemains`). `RolesRepository.getUserRole` tiebreaks admin > builder > end-user (`highestRole`) for rows already holding two.
- End User group/users can never hold builder-level permissions; adding one to a builder-level custom group throws with the conflicting user list unless `allowRoleChange` promotes them.
- `patCreate`/`patRevoke` (PAT management; Admin and Builder both by default) follow the same builder-level/end-user rule as every other boolean. They are NOT exempt from `getGroupWithBuilderLevel`'s unlicensed "force all true" override (only `appPromote`/`appRelease` are): without a custom-groups license they are forced true on non-end-user groups and the Builder row is locked in the UI; per-group granularity is a paid feature. The ability OR-merge exists twice: `ability/service.ts` (CE) and `ee/ability/service.ts`; add new flags to both.
- `modulePromote`/`moduleRelease` and `workflowPromote`/`workflowRelease` behave like `appPromote`/`appRelease` (exempt from the force-all-true override; true when the plan has no promote/release). Each needs Edit on that module or workflow too. Backfills `1797514771000` (modules) and `1797836201000` (workflows) set them on groups with Edit, directly or through Edit folder / Edit modules or workflows on their folders, and on default admin groups. New workspaces: Admin and Builder on, End user off; builder module and workflow rows have no Production, the end-user workflow row is Released only (`DEFAULT_RESOURCE_PERMISSIONS`). Workflow permissions follow the app end-user rule (`createAppGroupPermission`); `1797836202000` gave existing workflow permissions every environment, since the old picker's saved values never applied.
- Admin group cannot have granular permissions (`ADMIN_DEFAULT_GROUP_GRANULAR_PERMISSIONS`).
- New workspaces are seeded by `createDefaultGroups` from `DEFAULT_RESOURCE_PERMISSIONS`; `getBasicPlanGranularPermissions` (EE) is only the read-only view served on basic plans. The seed still gives the default **builder** group an is_all "Edit folder" `data_source_folder` grant. `ee/ability/service.ts` (`cascadesToFolderDataSources`) keeps that grant out of the folder → data source Configure/Use cascade, so foldering a data source never bypasses a per-data-source restriction; it still governs folder editing. Don't remove the seed row without a data migration plan: `1793250000600` treats the row's existence as "already migrated" and would reset admin-changed `data_source_folder_create/delete` flags on rerun.
- Data source granular permissions carry `canAccessDevelopment/Staging/Production` (default `true`, so older clients and existing groups keep every environment). They mean two things: on a `canConfigure` entry, where the group can configure (OR-merged across groups in `ee/ability/service.ts`; `ability/util.service.ts` must select them, a missing select reads as every environment); on a Restrict query run entry (`canRunQuery = false`), where its queries are blocked (see `data-queries/AGENTS.md`). One entry with both shares the one set of flags, which Product accepted. The UI saves all three as `true` whenever its picker is locked (Build with alone), so old picks never limit a later restriction. Folder grants follow the same rules with their own flags (below). New workspaces give the default Builder group development and staging only (`DEFAULT_RESOURCE_PERMISSIONS`), but that has no effect while the group keeps Create data source (see `data-sources/AGENTS.md`). The hardcoded basic-plan role has no flags and gets every environment (`?? true`).
- Folder grants (`folders_group_permissions`) carry `canAccessDevelopment/Staging/Production/Released` (default `true`; data source folders ignore Released). They limit the apps or modules inside (OR-merged with app grants in `ability/util.service.ts`), data source folders' Configure (`ee/ability/service.ts`) and their Restrict query run (`ee/data-queries/util.service.ts`). End users follow the app rule (`validateEnvironmentPermissions`): any environment on a multi-environment plan, Released only without one; data source folders are exempt, since Restrict query run applies to end users in any environment. New workspaces give Builder folder grants development, staging and released (data source folders: development and staging), and end users released only. The basic-plan role has no flags and gets every environment. Creating an app or workflow folder gives folder actions only (rename, delete, add and remove apps, see the folder); access to what is inside comes from the creator's own grants.
- Cannot demote/remove the last Admin (`EDITING_LAST_ADMIN_ROLE_NOT_ALLOWED`).
- Group names: unique per workspace (DB constraint) and role names are reserved keywords.
- Workspace-wide app resource lists and granular permission metadata prefer the default branch, then the newest available version (ID tie-break). Keep both queries aligned: feature-only apps have no default-branch version and `apps.name` is NULL after metadata migration.
- `ability/index.ts`: super admins + workspace Admins get all `FEATURE_KEY`s; Builders and End Users get anything only via `request.tj_admin_groups` (populated by the EE guard — always empty in CE, so CE gets nothing). Group admins can never assign/revoke other group admins. Group admins of any role get membership actions plus `GET_ALL_GRANULAR_PERMISSIONS` on their own groups (read-only; they never get granular create/update/delete). Only Builder group admins also get the addable-resource reads (`GET_ADDABLE_*`, workspace-wide app/data-source/folder names) and default-group views; End User group admins don't, and the UI skips those fetches for read-only group admins.
- Folder **rename** (`PUT /api/folders/:id`) is authorized PER FOLDER, never by a coarse flag: `FoldersService.checkFolderManagePermission` accepts admin, the folder's creator, or `isAllEditable`/`editableFoldersId` from that folder flavor's granular bucket. The coarse `*FolderCreate` flag short-circuits CREATE and `*FolderDelete` short-circuits DELETE — neither authorizes UPDATE, even though `folders/ability/index.ts` lets a create-flag holder past the guard. Any client gating a Rename affordance must ask per folder or it will offer a rename that 403s. For data source folders the resolved bucket ships to the client on `GET /api/authorize` as `data_source_folder_group_permissions` (both session util services request `MODULES.DATA_SOURCE_FOLDER`); the four EE specs that assert the exact authorize key set must be updated whenever a bucket is added.
- Role change (`allowRoleChange`) is workspace-Admin-only: `addUsersToGroup(..., canChangeRole)` throws 409 `USER_ROLE_CHANGE_ADMIN_REQUIRED` for any other actor, whatever the client sends. `request.user.roleGroup` is set per handler (not global) via `roleGroupFor(userPermissions)` (`constants/index.ts`) — call it in any new handler that passes `user` to the service.
- Ids in a request body never decide scope. `addUsersToGroup` always loads end users from the DB for the workspace (the DTO has no `endUsers`), and `RolesUtilService.changeEndUserToEditor` resolves the workspace's own end-user group itself. Granular writers (CE and the EE data-source override) check every `resourcesToAdd` id with `assertIdsInOrganization` before any write and scope every delete to the parent permission (`{ id: In(ids), <parent>Id }`). Pinned by `test/modules/group-permissions/unit/granular-permissions-scoping.spec.ts` and `ee/test/modules/group-permissions/e2e/cross-workspace-scope.spec.ts`.
- Adding an app, workflow or module to a folder (`POST /api/folder-apps`) needs edit access on every app being added, on top of folder access (owner, granular or the coarse flag). Folder access makes apps inside editable, so without this a view-only user could grant themselves edit. `folder-apps/ability/guard.ts` hands the ids and the caller's owned ids to the factory and loads the matching app bucket; admins skip the check. Removing an app is not gated this way: the folder-derived edit already counts toward `editableAppsId`, so a check there cannot tell native from folder edit.
- The released-app viewer cache key reads the viewer's groups with app access live (`findUserGroupsWithAppAccess`), so membership and group app access need no extra work. A new kind of permission that hides or shows parts of a released app (like page/component/query permissions) needs a viewer-cache trigger. See `apps/AGENTS.md` § Released-app viewer cache.
- Demoting a group admin to End User keeps their `GroupAdmin` rows; archiving the user still revokes them.
- A data migration that backfills a new permission onto existing default groups runs on every plan and edition, with no licence check. EE/Cloud on a restricted plan or with custom groups off never read the rows (hardcoded role in `ee/ability/service.ts`), and CE always reads them. A licence check only creates gaps when a workspace later upgrades. Skip groups that already have the granular type, flags included, so a re-run keeps admin edits.
- Folder backfills (app, workflow, module, data-source) deliberately differ from `createDefaultGroups` for non-admin groups. Admin gets exactly what a new workspace gets. Builders get only the `*_folder_create/delete` flags, never an `is_all` folder granular permission (that would let every builder edit every folder on a paid plan). End-users get no folder flags or granular permissions. Builders and end-users get more folder access only through custom groups. Pinned by `test/modules/migrations/e2e/folder-permission-backfills.spec.ts`.
- The default End User group is named `end-user` (`USER_ROLE.END_USER`), not `end_user`. Raw-SQL migrations that match on group names must use the hyphen.
- `getAllGroupUsers`/`getAddableUser` wrap queries in `skipAppEditingVersionHydration.run(true, ...)` to muzzle `AppsSubscriber` fan-out — keep this when touching those paths.
- Terminology: user-facing/domain terms are **Builder**/**End User** (never Editor/Viewer). Legacy names survive in code: `ERROR_HANDLER.EDITOR_LEVEL_PERMISSIONS_NOT_ALLOWED`, `FEATURE_KEY.GET_ADDABLE_DS`, `isBuilderLevel`. Match existing symbols; don't coin new "editor"/"ds" names.

## Related modules

- `roles` — role (= default group) resolution and user role changes; this module imports `RolesModule`.
- `ability` — builds `UserAllPermissions` from group + granular permission rows; consumed by every CASL guard.
- `casl` / `app/guards/ability.guard.ts` — CASL plumbing that `FeatureAbilityFactory` plugs into.
- `users`, `organization-users` — group membership joins (`GroupUsers`), user archival checks.
- `app-permissions` — per-app resource permission records referenced by granular app permissions.
- `licensing` — `LicenseTermsService` (EE) and `LicenseUserService.validateUser()` after membership mutations.
