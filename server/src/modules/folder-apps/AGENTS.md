# Folder apps module

`controller.ts` lists folders with their apps and handles changes to folder membership. `module.ts` selects the edition's controller and services.

## Permission scope

- `ability/index.ts` maps a valid list type to its resource and folder permission types. Guards run before query validation. Invalid and repeated types must never select another type's grants.
- `GET /api/folder-apps` passes the authenticated request's resolved permissions separately from the query to `FolderAppsService.getFolders`. Direct service calls still resolve their own permissions.
- Writes use the workspace, owner, app type and edit checks in `ability/guard.ts`. Never infer a move's resource type from a client-supplied query parameter.
- End users see folders containing visible apps. Builders use the folder permissions for that app type.

## Verification

See `server/test/modules/folder-apps/e2e/folder-apps-move-guard.e2e-spec.ts` for list isolation and move checks, and `unit/get-folders.spec.ts` for direct service calls.
