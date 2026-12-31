# Onboarding module

Handles signup, account setup, verification and acceptance of invitations.

## Key files and invariants

- `service.ts` handles account setup and workspace acceptance. A single email can represent both tasks.
- `util.service.ts` handles initial and repeated signup. Keep email delivery consistent with the transaction that saves the invitation.
- Use `@helpers/account-links` for link settings and `organization-users` for workspace membership. Some signup paths activate immediately.
