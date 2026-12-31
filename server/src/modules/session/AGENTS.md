# Session module

Owns signed login sessions and session validation for the public server.

## Key files and invariants

- `util.service.ts` issues login cookies and terminates sessions. Keep the transaction manager consistent with the caller in `auth` or `profile`.
- `guards/invited-user-session.guard.ts` participates in workspace onboarding.
- Login sessions, passwords and recovery links have separate lifetimes. See the `auth`, `users` and `onboarding` modules.
