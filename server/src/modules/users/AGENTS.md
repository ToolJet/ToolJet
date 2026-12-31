# Users module

The user is an instance-wide identity. Workspace membership is stored separately in `organization-users`.

## Key files and invariants

- `repositories/repository.ts` owns the public user update helpers. `updateOne` delegates to `updateIf`. Keep the existing security entity helper in this path.
- `recordFailedPassword` handles the sign-in retry count. See `AuthUtilService.checkPassword` for the retry policy.
- The public admin service has stub methods. Password recovery lives in `auth`, and authenticated password changes live in `profile`.
