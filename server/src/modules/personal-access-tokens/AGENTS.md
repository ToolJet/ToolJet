# personal-access-tokens module

Owns personal access tokens (PATs) and their exchange for workspace sessions.

## Key files

- `constants/scopes.ts`: capability bundles, the workspace PAT ceiling, and the app-pinned viewer surface.
- `interceptors/pat-scope.interceptor.ts`: global scope enforcement after authentication guards.
- `../app/module.ts`: registers `PatScopeInterceptor` globally.
- `../../../test/modules/personal-access-tokens/`: scope unit tests and session e2e tests.

## Invariants

- Workspace PATs can reach Apps, Data, Workflows, and the explicitly allowed Workspace Users features. Apps includes only `LIST_BRANCHES` from Workspace Branches so clients can target an existing branch; branch creation/switching/deletion, Git configuration and push/pull remain denied.
- External API v2 routes that accept a PAT (`ExternalApiAuthGuard`: Workspaces, Users, Workspace Users, Apps, app import/export, Modules, Workflows, Folders, Workspace Groups, Workspace Constants, Versions, Environments, Data Sources) bypass `PAT_ALLOWED_BUNDLES` by design; the module's CASL rules are the only check (Users v2 is super-admin only, and its PATCH refuses `password` from a PAT (403) so a leaked token can't become a lasting login to another account; the shared secret may still set it; Workspace Users v2 needs an admin or super admin; Apps, Modules and Workflows v2 follow the dashboard's app, module and workflow permissions, and one the token owner can't view is 404; Folders v2 follow the dashboard's folder permissions and folder visibility, same 404 rule; Versions v2 follow the dashboard's version permissions on the parent, whose visibility gives the 404, and release uses the dashboard's app `RELEASE` rule; Environments v2 follows the dashboard environment list rule; Data Sources v2 follow the dashboard data source permissions, and one the token owner can't see is 404; Workspace Groups v2 follow the dashboard group rules, so a group admin's token manages its own groups' members; Workspace Constants v2 writes need admin, super admin or the workspace constants permission, and every member may read with secrets masked). Routes nested under `/workspaces/:workspaceIdentifier` also run `ExternalApiWorkspaceGuard`: a non-super-admin token works only in its own workspace (404 elsewhere).
- `PAT_DENIED_FEATURES` keeps browser-only decisions out of tokens inside allowed modules: releasing past a failed security gate, approving a review, and releasing without one. It is a deny set, so the rest of each module stays reachable.
- Workflow creation, execution, status, and node routes use the existing module metadata; do not add controller-specific PAT checks.
- Scope access never overrides owner permissions or edition/license gates.
- OAuth delegated and viewer requests share these scope bundles and ceilings through `../mcp-oauth/scope.interceptor.ts`; changing `constants/scopes.ts` changes PAT and OAuth access together.
- Unassigned modules and routes without module metadata fail closed.
- Query Library management remains unassigned for workspace PATs and delegated OAuth; app-pinned sessions retain the shared read-only and app-binding checks.
- Credential modules are never grantable; a PAT must not mint another PAT.
- Minting (`POST /personal-access-tokens`) is gated by the `CREATE_PAT` feature ability: `isAdmin || superAdmin || patCreate`. The token binds to the request workspace (`user.organizationId`); a body `organizationId` is ignored.
- The AI app builder's service token (`getOrCreateServicePat`) never passes through that gate and is hidden from the list.
- `PAT_CREATE` audit is set in `createPat` via `AUDIT_LOGS_REQUEST_CONTEXT_KEY`. `PAT_REVOKE` is set in `deletePat` the same way, with the token owner as `resourceData`.
- Revoker = `isAdmin || isSuperAdmin || patRevoke` (from `@UserPermissionsDecorator()`, filled by `FeatureAbilityGuard`); the controller passes it as `canRevokeAny` to delete. A revoker deletes any non-service token of the request workspace; everyone else only their own.
- Viewer = revoker or `patCreate`; the controller passes it as `canViewAll` to list, which then returns every non-service token of the request workspace. Users with neither list only their own. Deleting anything else is a 404, including another workspace's token and a service token that is not the caller's.
- PAT page access = non-end-user and (admin, `patCreate`, `patRevoke` or owns a non-service workspace token). The ownership leg is `hasOwnPats` in `getPermissionDataToAuthorize` (`has_own_pats` on the session); it is only queried for users with neither flag who are not end-users, and is `false` otherwise.
- Browser sessions and embed sessions (`patScope='app'`) are exempt from this workspace ceiling.

## Session kinds

The discriminator is the pair `(patScope, patAppId)`, never `patAppId` alone — once a workspace
token can pin a session to an app, "has an appId" stops meaning "is an embed session".

| `patScope` | `appId` | Session | Ceiling |
|---|---|---|---|
| `app` | set | embed viewer | unrestricted; the token is bound to the app row, so the binding is the scope |
| `workspace` | set | app-pinned render check | `PAT_APP_VIEWER_MODULES`, pinned to that one app, read-only |
| `workspace` | none | automation | `PAT_ALLOWED_BUNDLES` |

- `PAT_APP_VIEWER_MODULES` is deliberately NOT a `PAT_BUNDLE`: bundles partition the module space
  and exclude the credential surface, while the viewer list overlaps `APPS` (APP, VERSION) and
  includes `AUTH`.
- An app-pinned session must never reach more than the same token without an `appId`, except the
  listed viewer-only boot reads. A module with any GET on a workspace-level path enters
  `PAT_APP_VIEWER_MODULES` only with a feature narrowing in `PAT_APP_VIEWER_FEATURES`.
- The app pin reads `request.tj_app` first (guards resolve the app for slug and query routes, which
  carry no uuid in the path) and falls back to matching `/apps/<uuid>` in the URL.

- On Cloud, `credential-lifecycle.ts` serializes PAT issuance/exchange with administrative termination and instance bans through a user-row SHARE lock. Recheck the live browser session for minting and the current token for exchange while holding the lock. Internal service tokens carry their initiating browser session only in memory and must recheck it on exchange. Revocation takes the policy lock before its user-row NO KEY UPDATE lock; preserve this order.
