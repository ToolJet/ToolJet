# action-confirmations module

Holds back admin and credential actions made from a browser login until the user confirms them with their password in
ToolJet's confirm window. App code (RunJS, `{{ }}`) runs inside the browser login, so without this it could make such
changes as the user. A plain NestJS module, the same in every edition (no `SubModule`, no EE override).

## Flow

1. `ActionConfirmationInterceptor` (global, after `PatScopeInterceptor`) sees a request listed in `CONFIRMED_ACTIONS`
   from a login that `needsConfirmation`. Without an approved confirmation it stores one and answers 428 with
   `reason: action_confirmation_required` and `confirmationId` (passed through by `AllExceptionsFilter`).
2. The frontend (`frontend/src/_helpers/actionConfirmation.ts`, a `window.fetch` wrapper) shows a dialog; its button
   opens `GET /api/action-confirmations/:id/page` in a popup.
3. The page is served only to a window load (`isOwnWindowLoad`: navigate + document) and carries a new one-time key.
   `Cross-Origin-Opener-Policy: noopener-allow-popups` cuts the opener off, set on every response under the path,
   errors included (`confirmWindowOpenerPolicy`, registered after helmet in `main.ts`). Not `same-origin`: pages where
   app code runs send that, and two same-origin pages with that same policy stay connected, so such a page that opened
   the window could read the password. CSP allows only its own nonce script and no framing.
4. `POST /api/action-confirmations/:id/approve` with the password and the key approves it. No login cookie is used.
5. The frontend polls `GET /api/action-confirmations/:id` and sends the request again with the
   `tj-action-confirmation` header. `consume` lets it through once.
6. Confirmed window: on a settings page that is its tab's own page (not in a frame), in a tab that hasn't shown a page
   where app code runs since it loaded, the frontend adds `tj-action-confirmation-want-grant: 1` to that request, and
   the response carries a grant (`tj-action-confirmation-grant`). Held-back actions sent again with the grant go
   through without asking, for the same user, session and workspace. Each use keeps it open 15 more minutes
   (`GRANT_TTL_MINUTES`), up to 2 hours after the password (`GRANT_MAX_MINUTES`, counted from `used_at`). The
   frontend keeps it in memory only and drops it when the tab leaves the settings pages, where app code may run.

## Key files

| File | Role |
|---|---|
| `constants.ts` | `CONFIRMED_ACTIONS` (module → `'all-writes'` or features), action names for the window |
| `interceptor.ts` | `needsConfirmation` (who is asked), the 428 |
| `request-binding.ts` | `requestHash`, `actionDetails` (fields shown, secret-looking ones hidden) |
| `service.ts` | raw SQL on `action_confirmations`: create, `openWindow`, `approve`, `consume`, `status` |
| `controller.ts`, `page.ts` | the confirm window and its headers |

## Invariants & gotchas

- Asked: browser sessions signed in with a password (`isPasswordLogin` in the login token) and embedded-app sessions
  (`patScope: app`). Not asked: workspace PATs and MCP OAuth delegations (no app code runs there; making a PAT or
  approving a CLI login is itself confirmed), and, for now, sessions signed in only with SSO.
- A confirmation is bound to user, session and `requestHash` (method, URL with query, workspace, body). Anything else
  gets a new 428. Multipart files aren't parsed when the interceptor runs, so an upload binds only its other fields.
- The password alone never approves: the window key is handed out only to a window load, which page scripts can't make.
  Opening the window again replaces the key. Five wrong passwords end the confirmation. Rows expire after 5 minutes
  and are deleted an hour later.
- SSO users get a random password at sign-up, so they couldn't confirm; their sessions are skipped until the confirm
  window can do a fresh SSO sign-in (or an emailed code). A session that signed in with a password once keeps
  `isPasswordLogin` when it adds an SSO workspace, so it is asked.
- e2e tests: `initTestApp` turns the confirmation off unless `{ actionConfirmations: true }`
  (`test/helpers/setup.ts`), so specs of the listed routes test the routes themselves.
- Anyone who gets a confirmed request through can ask for a grant, including app code whose action the user just
  approved in the window. The frontend's page check decides where a grant is kept, not the server.
- Pages where app code runs can't reach a page that holds a grant: ToolJet's other pages cut off whatever opened them
  (`toolJetPageOpenerPolicy`, `src/helpers/viewer-isolation.helper.ts`), and settings pages don't render inside a
  frame (`frontend/src/Routes/SettingsFrameGuard.tsx`). Which pages run app code: `isAppCodePage` on the server,
  `frontend/src/_helpers/pageKinds.ts` in the browser; keep them in step.
- Adding a route to a listed module (or a feature to the list) asks for the password there too; update the UI if it
  sends many such requests in a row.

## Related modules

- `personal-access-tokens` — the same session kinds (`isPATLogin`, `patScope`); see its AGENTS.md.
- `app/filters/all-exceptions-filter.ts` — passes `confirmationId` through.
