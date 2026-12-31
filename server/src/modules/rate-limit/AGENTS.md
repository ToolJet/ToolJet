# rate-limit module

Cluster-wide rate limiting on the shared Redis connection (`RedisService`). It backs `@nestjs/throttler` throttles that must hold across every server pod, and is the primitive the workflow run-admission layer builds on.

## Domain terms

- **Hit**: one counted request against a key. Each hit expires `windowMs` after it was made (sliding window).
- **Block**: once hits exceed `limit`, the key refuses for `blockMs` (defaults to the window). Hits while blocked aren't counted; the count restarts at zero after the block. The block key stores `limit:<n>`: a hit with a higher limit lifts it, an unreadable value holds it, and `blockedAtLimit` reports `<n>` for messages.

## Key files

| File | Role |
|---|---|
| `redis-rate-limiter.ts` | `RedisRateLimiter.hit(key, {windowMs, limit, blockMs})`: one atomic Lua script (sorted set + block key, Redis `TIME` clock) |
| `redis-throttler-storage.ts` | `RedisThrottlerStorage`: `ThrottlerStorage` adapter; falls back to the library's in-memory storage when Redis is unreachable |
| `webhook-throttler.options.ts` | Shared `ThrottlerModule` options for webhook routes (workflows, git sync): `WEBHOOK_THROTTLE_LIMIT` per `WEBHOOK_THROTTLE_TTL` |
| `module.ts` | `RateLimitModule`: provides and exports both classes; `RedisService` comes from the global `RedisModule` |
| `identity.guard.ts` | `IdentityLimit` connects the authentication, onboarding and workspace membership controllers to the shared store. |
| `identity-limits.ts` | `getIdentityLimits` reads the optional `AUTH_RATE_LIMIT_<GROUP>_<SETTING>` values when the guard is created. See `.env.example` for the defaults. |

## Edition split

- CE only; EE controllers use it through the CE module registrations (`workflows`, `git-sync-webhooks`).

## Invariants & gotchas

- Semantics mirror `@nestjs/throttler`'s `ThrottlerStorageService` exactly (a parity test pins this). Change both or neither.
- Keys are `tj:rl:{<key>}:hits|block`: the `{}` hash tag keeps both keys in one Redis Cluster slot, as the Lua script requires.
- `ThrottlerModule` only uses a custom `storage` in the **object** options form (`{ throttlers, storage }`). The array form silently ignores `storage` (`throttler.providers.js`).
- Redis down means counting per pod (warning logged at most once a minute), never "allow everything".
- Webhook throttles and workflow run limits (`RunRateLimitGuard`) use Redis storage; data-query run and frontend-metrics throttles are still per pod, until their limits are tuned for cluster-wide counting.
- Use the configured proxy chain for client addresses. See `AUTH_TRUSTED_PROXIES` in `identity.guard.ts`.
- Keep `Retry-After` in seconds for clients that display the wait time.
- Keep the request window and cooldown independent. The storage API takes both in milliseconds. Link use has a separate IP counter from email requests.

## Related modules

- `redis`: the shared client.
- `workflows`, `git-sync-webhooks`: webhook throttles registered with `webhookThrottlerOptions`.
- `workflows/admission`: run-rate guard built on this limiter; numbers from `workflows/limits`.
