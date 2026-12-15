# folders module

The `FOLDER` NestJS module owns **folders**: optional, flat containers for apps, modules, workflows
and data sources in a workspace (`folders.type` = the app type, or `data_source`). Dashboard routes
`POST/PUT/DELETE /api/folders`; folder reads and membership live in `folder-apps` /
`folder-data-sources`. Also owns External API v2 app, module and workflow folders.

## Domain terms

- **Folder** — a `folders` row; name unique per `(organization_id, type)` (`FOLDER_NAME_UNIQUE`).
- **Folder type** — `front-end` (app folder), `module`, `workflow`, `data_source`.

## Key files

| File | Role |
|---|---|
| `module.ts` | Dashboard controller + the three v2 controllers; `FoldersRepository`, repositories the v2 guards need |
| `service.ts` | `createFolder/updateFolder/deleteFolder` (dashboard writes, optional `manager`) and the `*FolderV2` methods |
| `repository.ts` | `FoldersRepository.findByIdentifier` (id, then exact name; optional visibility scope), `queryWorkspaceFolders`, `isWorkspaceBranch` |
| `ability/` | CASL (`index.ts`), `FeatureAbilityGuard`, `v2-visibility.ts` (`folderScopeV2`, mirrors `FolderAppsService.filterFoldersByPermissions`) |
| `constants/` | `FEATURE_KEY` (dashboard + 15 `*_FOLDER(S)_V2`), `FOLDER_V2_FEATURES` (keys per type), `FEATURES`, `audit-actions.ts` |
| `dto/` | `FolderNameField` (shared by dashboard create and v2), `dto/v2.ts` request/response DTOs |
| `folders.controller.v2.ts` | CE stubs; EE `ee/folders/folders.controller.v2.ts` builds one controller per type from a factory |

## Edition split

- CE serves the dashboard routes; v2 routes exist only in EE (CE answers 404).

## External API v2 (Folders)

- Routes: `/api/v2/ext/workspaces/:workspaceIdentifier/{app-folders|module-folders|workflow-folders}[/:folderIdentifier]`,
  one controller (URL prefix) per type, `@V2FolderType(<app type>)`, all `@InitModule(MODULES.FOLDER)`.
- Guards: `ExternalApiAuthGuard`, `ExternalApiWorkspaceGuard`, `V2FolderGuard` (sets `tj_folder_type`,
  resolves `:folderIdentifier` into `tj_folder` / `tj_resource_id`; 404 when missing or not visible to a
  PAT owner), then `FeatureAbilityGuard` (owner flag from `tj_folder`).
- CASL shares the dashboard predicates (`CREATE_KEYS`/`UPDATE_KEYS`/`DELETE_KEYS`); list/get are open to
  every member, visibility is the 404 / list scope.
- Writes call `createFolder/updateFolder/deleteFolder` as `actingUser` (PAT owner, or the workspace admin
  for the shared secret), so `checkFolderManagePermission` and the git-sync locks apply unchanged.
  `asV2FolderConflict` maps the git-sync 400s to 409; a duplicate name is already 409.
- PATCH without `name`, or with the current name, is a no-op 200 and writes no event. DELETE is 204.
- Audit: targets `app_folder` / `module_folder` / `workflow_folder`, field `name`; delete `after: 'none'`.
- **Open questions, resolved as dashboard behaviour**: deleting a folder takes its resources out
  (`folder_apps` cascade) and emits no per-resource events; with git-sync multi-branching a folder can't
  be renamed (409) or deleted while a branch holds an app (409); a builder can rename only folders
  they own or have an edit grant on (403 otherwise); names follow the dashboard rules (`[a-zA-Z0-9 -]`,
  ≤ 50, unique per type, case-sensitive); no licence beyond `EXTERNAL_API` (the dashboard folder routes
  have none, also for module/workflow folders); visibility follows the dashboard folder list (end users
  see folders holding an app they can view; builders with granular folder permissions see granted,
  own and non-empty-for-them folders).
- **Branch**: list and get take an optional `branch_id` (uuid, 400 otherwise; not a branch of the workspace →
  422). Given, a folder counts as non-empty only for apps placed on that branch with a version there (the
  dashboard's per-branch count); omitted, apps on any branch count (the dashboard counts the default branch).
  The guard reads it from the query on GET only, since it runs before validation; writes ignore it.

## Invariants & gotchas

- `Folder.folderApps` is eager: `find*` loads every membership. `FoldersRepository` uses query builders.
- The folder type keys every permission lookup (`FOLDER_PERMISSION_BY_TYPE` in the service,
  `FOLDER_PERMISSION_KEYS_BY_TYPE` in CASL, `FOLDER_RESOURCE_TYPE_BY_APP_TYPE` in `folder-apps`).

## Related modules

- `folder-apps` — folder membership (`folder_id` on apps, modules, workflows) and the dashboard folder list.
- `apps` — `viewableAppIdsV2` (folder visibility), `folder_id` on the app-shaped v2 resources.
- `external-apis` — auth/workspace guards, `actingUser`, pagination headers.
