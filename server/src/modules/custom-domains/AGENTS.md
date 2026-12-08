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
| `cache.service.ts` | Redis: per-Workspace domain (5 min), CORS origins set, pending flag that gates the scheduler |
| `scheduler.ts` | Every 10 min polls domains awaiting provider; daily removes `pending_*` domains older than 48 h |
| `live-origin.ts` | SSO / MCP OAuth callback host selection |

## Edition split

- EE override: `server/ee/custom-domains/` — controller, service, Cloudflare provider. All routes behind `CloudFeatureGuard`.
- License field `CUSTOM_DOMAINS` gates create and verify; `/resolve` is public and checks the license itself.

## Invariants & gotchas

- **Route only to live domains.** Anything that redirects users, builds links, or trusts an origin (login redirect, emails, OAuth/SSO hosts, CORS, CSRF, frame ancestors, workspace switcher) must filter with `LIVE_DOMAIN` / `ssl_status = 'active'`. Cloudflare marks the hostname active as soon as the CNAME resolves, before the certificate exists; routing then fails TLS and locks users out.
- The scheduler must keep polling verified hostnames until their certificate is active, or `ssl_status` never moves and the domain never goes live.
- Cloudflare status mapping lives twice (provider and scheduler); keep them in sync.
- Stale cleanup deletes only `pending_*` rows, never a verified hostname awaiting its certificate.

## Related modules

- `session`, `auth`, `email`, `data-sources`, `organizations`, `mcp-oauth` — read the Workspace's live domain via `CustomDomainCacheService` or the repository.
- `src/helpers/bootstrap.helper.ts` — CORS, CSRF origin check and frame ancestors.
