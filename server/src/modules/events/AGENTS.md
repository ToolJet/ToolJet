# events module

Owns the editor's real-time WebSocket endpoints: live collaboration on an app definition (Yjs), editor events such as comments and cursors (`/ws`), and per-user notifications.

## Domain terms

- **Socket principal** — the user and Workspaces a socket was authenticated as (`SocketPrincipal`, `session/util.service.ts`).
- **Yjs document** — the shared app definition being co-edited; its name is the App id from the client's `app_id` cookie.

## Key files

| File | Role |
|---|---|
| `module.ts` | registers the gateways only outside get-context mode; `EventsGateway` only when `COMMENT_FEATURE_ENABLE` is not `false` |
| `socket-session.ts` | `authenticateSocketSession`: handshake-cookie auth plus the periodic session (and optional access) re-check; `SOCKET_AUTH_FAILED` (4000) and `SOCKET_RETRY_LATER` (1011) close codes |
| `collaboration-access.service.ts` | `getAccess`: `edit`, `read` (module builder opened read-only) or none, the editor's own access rule |
| `yjs.gateway.ts` | `/yjs`: joins the Yjs document after auth and builder access (read-only participants filtered) |
| `events.gateway.ts` | `/ws`: `subscribe` to an App, broadcast `events` to the App's other subscribers |
| `notifications.gateway.ts` | per-user notification socket |

## Edition split

- EE overrides the three gateways in `server/ee/events/` and extends the CE classes. `CollaborationAccessService` is property-injected so subclass constructors stay unchanged.

## Invariants & gotchas

- **Sockets authenticate like HTTP requests.** Every gateway reads `tj_auth_token` from the handshake cookie and validates it against the live session (`SessionUtilService.authenticateSocket`), not just the JWT signature. While open, the socket re-checks every `SOCKET_SESSION_RECHECK_MS` (read-only: it never extends the session) and closes with `4000` once the session is gone (logout, revocation, deactivated user). A temporary failure while checking closes with `1011`, so the editor reconnects and is checked again.
- **The same re-check re-reads app access** (`recheckAccess`, passed by the App channels). Lost access closes with `4000`. On Yjs, a move between `edit` and `read` closes with `1011` so the socket rejoins with the matching filter; on `/ws` it only updates whether the socket may send `events`.
- **Joining an App's channel follows the editor's access check exactly** (`AppsService.validatePrivateAppAccess` with `access_type=edit`): app `UPDATE` ability or a folder grant (`apps/ability/folder-edit-permission.ts`, shared with the editor) means `edit`; a module shared to build with opens read-only (`read`). The App's Workspace must also be one of the principal's, with an active membership and user. Change the editor's rule and this one together.
- **Read-only participants join the Yjs document but cannot change it.** `dropDocumentChanges` drops their sync step 2 and update frames (y-protocols tags `0,1` / `0,2`); state requests and presence still pass. On `/ws` they may subscribe but not send `events`.
- Handlers are async, and frames can arrive before auth finishes. Yjs holds incoming frames until `setupWSConnection` runs, then replays them. `/ws` handlers await `client.authenticated` / `client.subscribed`. Don't add a handler that reads socket state without awaiting these.
- `/ws events` are delivered only to sockets subscribed to the same App and never back to the sender (matched by identity). A client can't pick its recipients.
- The gateways are not mounted in get-context mode (`initTestApp` default). Tests need a module that provides them directly: `test/modules/events/e2e/socket-authorization.spec.ts`.

## Related modules

- `session` — `authenticateSocket`, `validateUserSession` (`readOnly`).
- `apps` — App ability and folder edit grant used by `getAccess`.
