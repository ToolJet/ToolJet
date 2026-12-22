# custom-domains module

Lets a Workspace serve ToolJet on its own hostname (e.g. `tools.example.com`) through Cloudflare custom hostnames. Cloud edition only; behind `ENABLE_CUSTOM_DOMAINS=true`.

## Domain terms

- **Custom domain** — one hostname per Workspace (`custom_domains`, unique on `organization_id` and on `domain`).
- **Live domain** — hostname verified (`status = 'active'`) **and** certificate issued (`ssl_status = 'active'`). Only live domains are routed to.
- **Awaiting provider** — not live yet: unverified hostname, or verified hostname whose certificate is still pending.

## Key files

| File | Role |
|---|---|
| `module.ts` | Registers controller, service and Cloudflare provider via `SubModule` |
| `controller.ts` / `service.ts` | CE stubs (404); the EE override implements them |
| `repository.ts` | `LIVE_DOMAIN` and `AWAITING_PROVIDER` predicates, active/pending lookups |
| `cache.service.ts` | Redis: per-Workspace domain (5 min), CORS origin → Workspace map, pending flag that gates the scheduler |
| `scheduler.ts` | Every 10 min polls domains awaiting provider; hourly re-checks live domains (demotes only on `moved`/`blocked`/`deleted` or a deleted certificate; a 404 counts only when the zone answers); daily removes `pending_*` domains older than 48 h |
| `live-origin.ts` | SSO / MCP OAuth callback host selection |

## Edition split

- EE override: `server/ee/custom-domains/` — controller, service, Cloudflare provider. All routes behind `CloudFeatureGuard`.
- License field `CUSTOM_DOMAINS` gates create and verify; `/resolve` is public and checks the license itself.

## Invariants & gotchas

- **Route only to live domains.** Anything that redirects users, builds links, or trusts an origin (login redirect, emails, OAuth/SSO hosts, CORS, CSRF, frame ancestors, workspace switcher) must filter with `LIVE_DOMAIN` / `ssl_status = 'active'`. Cloudflare marks the hostname active as soon as the CNAME resolves, before the certificate exists; routing then fails TLS and locks users out.
- The scheduler must keep polling verified hostnames until their certificate is active, or `ssl_status` never moves and the domain never goes live.
- Any status write that leaves a row in `AWAITING_PROVIDER` must set the pending flag: the 10-minute poller skips while it is unset, and `handleStaleCleanup` deletes `pending_*` rows untouched for 48 h.
- The origin map (`custom-domain-origins.helper.ts`, Redis hash `custom_domain:cors_origin_orgs`) holds origin → Workspace id; CORS, the origin check and realtime sockets read it. Keep `rebuildOriginsSet()` as the single rebuild entry point (EE calls it). Origin rules (EE access): `server/ee/docs/session-and-origin-trust.md`.
- Cloudflare status mapping lives twice (provider and scheduler); keep them in sync.
- Stale cleanup deletes only `pending_*` rows, never a verified hostname awaiting its certificate.

## Related modules

- `session`, `auth`, `email`, `data-sources`, `organizations`, `mcp-oauth` — read the Workspace's live domain via `CustomDomainCacheService` or the repository.
- `src/helpers/bootstrap.helper.ts` — CORS, CSRF origin check and frame ancestors; `src/helpers/custom-domain-origins.helper.ts` — the origin → Workspace map.
- `events` — realtime sockets read the same origin map.
