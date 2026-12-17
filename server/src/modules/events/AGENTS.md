# events module

Realtime WebSocket endpoints: `/yjs` (multiplayer editing of one app, y-websocket) and `/ws/notifications` (live notifications for the signed-in user). Both authenticate from the `tj_auth_token` cookie.

## Key files

| File | Role |
|---|---|
| `module.ts` | Registers the gateways and builds `SocketAuthService` from the edition's `SessionUtilService`. Gateways are skipped in get-context mode unless `withGateways` (e2e tests). |
| `socket-auth.service.ts` | Authenticates every socket connection. |
| `yjs.gateway.ts` | Joins the y-websocket doc named by the `app_id` cookie once authenticated; buffers frames meanwhile. |
| `notifications.gateway.ts` | Relays Redis-published notifications to the target user's sockets. |

## Edition split

- EE override: `server/ee/events/` — the same gateways; EE `yjs.gateway.ts` adds Redis persistence of docs. Both take `SocketAuthService`.
- Connection rules (EE access): `server/ee/docs/session-and-origin-trust.md`.

## Invariants & gotchas

- Every gateway authenticates through `SocketAuthService`; a new gateway must too.
- Origins are compared parsed (`URL#origin`), so `TOOLJET_HOST=http://localhost:80` matches the browser's `http://localhost`. Refused origins are logged.
- A refused connection closes with code 4000; the frontend does not reconnect on 4000 (`RealtimeEditor.jsx`, `notificationsStore.js`).

## Related modules

- `session` — `verifyToken`, `validateUserSession`.
- `custom-domains` — origin → Workspace map (`src/helpers/custom-domain-origins.helper.ts`).
