# workspace-context module

Read-only inventory of a Workspace: its apps (with versions and components), queries grouped by app, and global data sources. Also lists the caller's own workspaces. No frontend caller in this repo.

## Key files

| File | Role |
|---|---|
| `controller.ts` | `GET /workspace-context/apps/:appId` and `GET /workspace-context/:resource`. |
| `service.ts` | Builds the inventory for `user.organizationId`. |
| `ability/` | `FeatureAbilityFactory` / `FeatureAbilityGuard` for `MODULES.WORKSPACE_CONTEXT`. |

## Invariants & gotchas

- Access is decided by the `FEATURE_KEY.GET` ability (`ability/index.ts`).
- Personal access tokens and OAuth delegated tokens cannot reach it: `MODULES.WORKSPACE_CONTEXT` is in `PAT_UNASSIGNED_MODULES`.

## Related modules

- `personal-access-tokens`: scope bundles (`constants/scopes.ts`).
