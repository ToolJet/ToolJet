# Workspace membership module

An `OrganizationUser` represents a user's membership in one workspace.

## Key files and invariants

- `repository.ts` owns workspace invitations. `util.service.ts` manages the corresponding user account. The records have independent lifetimes.
- `service.ts` manages membership changes, including unarchive. Onboarding and SSO both use `findByWorkspaceInviteToken`.
- See `@helpers/account-links` for configuration and `onboarding` for resends and acceptance.
