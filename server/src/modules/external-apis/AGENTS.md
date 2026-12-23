# External APIs module

Token-authenticated APIs for instance and workspace administration and app operations.

## Key files

- `module.ts` registers edition-specific controllers and services.
- `constants/feature.ts` declares license and public feature configuration.
- `dto/index.ts` defines request validation and opt-in v2 response serialization.
- `controllers/workspace-users.controller.v2.ts` defines the workspace membership API surface.

## Edition split

The licensed external API is implemented by the edition-specific overrides. CE controllers provide stubs.

## Invariants

- Workspace user responses derive the role from the default group and expose custom groups scoped to the workspace.
- An existing account may be added to a workspace as invited or active. Fresh additions reconcile all target-workspace group links, including stale links from legacy APIs, before assigning the requested role and custom groups.
- Archived membership restoration locks the membership row before checking status. Concurrent membership conflicts, deadlocks and serialization failures return 409. It retains the previous role if omitted and retains custom groups unless the caller supplies a replacement array (`null` is treated as omitted). Retained custom groups are validated against the resolved role. An end-user role with conflicting retained groups is rejected until compatible `groups` are supplied or a different role is chosen. Users who own apps in the workspace must transfer ownership before being added or restored as end users, regardless of previous membership or role links. Custom group selectors are deduplicated by resolved group ID.
- The v2 POST requires each group selector to be an object with a non-empty UUID string ID and/or non-empty string name, validated before lookup.
- The v2 POST clears the user's group admin rights in the workspace, and replaces an expired account setup token so the returned link works.
- The v2 POST rejects an active membership for an account that is not active, because sign-in checks the account status. V1 user creation does not check this.
- Only invited memberships hold an invitation token or return an `inviteUrl`. Archiving or activating a membership through these APIs or SCIM clears the token, and PATCHing it to invited issues a new one. Invite acceptance and account setup reject archived memberships. Invited accounts that have not completed account setup require the account setup link.
- The v2 POST checks `LicenseUserService.validateUser` for the resolved workspace in the membership transaction. Exceeding the seat limit rolls back the addition or restoration. As in workspace unarchive and invitation acceptance, license seat checks are transactional but are not serialized across users. Concurrent allocations for different users in the same licensed scope can exceed the seat limit.
- The v2 POST service method is controller-only and sets request-context audit locals for `ADD_WORKSPACE_USER`. The response interceptor emits the audit entry on success.
