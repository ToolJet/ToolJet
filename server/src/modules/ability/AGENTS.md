# Ability module

Resolves a workspace member’s permissions for requested resources.

## Key files and edition split

- `module.ts` registers the edition-specific service and shared `AbilityUtilService`.
- `service.ts` resolves resource permissions through `resourceActionsPermission`.
- `util.service.ts` combines ownership, group permissions and folder-derived access in `createUserAppsPermissions`.

## Invariants

- Scope ownership by user, organization (workspace) and app type. Select only raw IDs. Hydrating every owned app makes the cost of even a small folder page grow with the owner's entire inventory.
- Keep the caller's transaction manager. Preserve the separate edit and view grants when merging IDs.
- Dependents opt into `deferFolderAppPermissions` so app, module and workflow edit IDs hold direct grants and app ownership only. `addOwnedFolderEditPermissions` includes folder ownership in the corresponding folder edit grants; `canEditInBuilder` evaluates these against the selected use's folder. Ordinary authorization still expands folder membership into app IDs.

## Verification

The dashboard list e2e suite in `server/test/modules/apps/e2e/dashboard-v2-list.e2e-spec.ts` checks the ownership projection, page query count and visible results.
