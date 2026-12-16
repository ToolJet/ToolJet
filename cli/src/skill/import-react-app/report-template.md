# Migration report: <app name>

**Source:** <path> · **Target:** <path>
**Stack:** <bundler> + React <version> + <router> + <data layer> + <auth>
**Verdict:** <Ready | Ready with decisions | Blocked> · **Bundle estimate:** <x> MB / 10 MB
**Dependencies:** <vetted, n failing | unvetted (scanner not installed)> · **App in ToolJet:** <created / existing appId / not yet>
**Code page:** handle `home`, so the app opens at `/home`
**Queries and tables created by:** <me, through the ToolJet MCP server | you, in ToolJet's query editor and Database page, from the list below>

| | Count | Summary |
|---|---|---|
| ✅ Automatic | <n> | <files, routes, assets> |
| 🤖 Assisted | <n> | <API calls → ~n queries on n data sources, env vars> |
| ✋ You | <n> | <auth, allowlist hosts, credentials> |
| ⛔ Blockers | <n> | <none, or list> |

## ✅ Automatic
- <item> (`file:line`)
- Images and fonts are copied to `frontend/src/assets/` in the target. Commit them with the project: ToolJet stores only text source, so others can rebuild only from the repository.

## 🤖 Assisted
| Call group | Where | Proposed query | Data source |
|---|---|---|---|
| <GET /orders> | `src/api/orders.ts:12` | `orders` | <REST API: api.acme.com> |

| Env var | Kind | Goes to |
|---|---|---|
| `VITE_API_URL` | config | data source base URL |

| Browser feature | Where | Change / check in the builder |
|---|---|---|
| Dark mode on `<html>` | `src/store.js:40` | moves to the app root |
| `window.print()` | `src/pages/ShoppingList.jsx:88` | check it prints |

## ✋ Needs you
- <Remove Firebase Auth: login page `src/pages/Login.tsx`; 3 role checks → ToolJet groups `admin`, `ops`>
- <Admin allowlists `https://cdn.acme.com` (images)>

## ⛔ Blockers
- <item, why, options: downgrade / rewrite / drop>

## Decisions needed
1. <Keep backend behind REST API queries (default) or move to database queries?>
2. <Keep the app's look (default) or adopt the ToolJet theme?>
3. <Per-user backend: every ToolJet user will act as one API user. Writes only some users may run: <queries>. Data each role may see: <tables/queries>. Rules that become browser-only: <rules>. Restrict in ToolJet, keep the backend's own authorization (it verifies the caller), or drop them? A user ID passed as a parameter is not an option: it can't be trusted.>
4. <Each blocker: downgrade / rewrite / drop?>

Reply "approve" (with your decisions) to migrate into <target>.
