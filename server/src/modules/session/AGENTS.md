# Session module

Browser sessions: `user_sessions` rows plus a signed JWT in the `tj_auth_token` cookie.

## Key files
- `util.service.ts`: `createSession`, `getSessionExpiry`, `validateUserSession`, `authCookieOptions`, cookie payload generation.
- `jwt/jwt.strategy.ts`: validates the session row for every request that carries a token.
- `guards/`: JWT guards. `OrganizationAuthGuard` (TJDB proxy, OAuth/website sign-in) turns any failure into an anonymous request. `AppHistorySseAuthGuard` returns 401 and `OrganizationInviteAuthGuard` 403 for a dead session.

## Invariants
- The JWT has no `exp`. The `user_sessions` row is the authority.
- `created_at` is sign-in time and never changes. `expiry` slides on each validated request.
- Expiry = earliest of idle window (`USER_SESSION_EXPIRY`, default 14400 min), `created_at` + `USER_SESSION_ABSOLUTE_EXPIRY` (optional), password expiry.
- Invalid values for either env var warn once per process and fall back (idle default / no absolute limit).
- PAT and embed sessions (`createPatSession`, `SessionType.PAT`) have their own expiry and are not capped by the absolute limit.
- The cookie is only set in `generateLoginResultPayload` and `generateInviteSignupPayload`, both through `authCookieOptions()`. Its `maxAge` equals the absolute limit when set.
- A changed User-Agent only logs `session_ua_changed` once per session. Never block on it, never log user data.
- Changing a password deletes every session of the user, including the current one.
- Keep the `validateUserSession(userId, sessionId, organizationId?)` signature. MCP OAuth tests assert it.
