# Email module

Builds transactional email from application events and the templates in `server/src/mails`.

## Key files and invariants

- `service.ts` uses the configured host, subpath and workspace domain for both password recovery emails. Keep `recoveryUrl` and expiry formatting shared.
- Keep the payload types in `dto/index.ts` aligned with the events from `auth`.
- Default and custom branding templates need the same deadline and reset action. Edition-specific mail delivery may differ.
