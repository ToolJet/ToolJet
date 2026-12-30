---
name: tooljet-import-react-app
description: Migrates an existing React application into a ToolJet app (React Builder / Code mode). Scans the app read-only, reports what migrates automatically, what needs help, what the user must do and what blocks migration, then migrates into a new folder only after the user approves. Use when asked to import, migrate, convert, port or move a React app (Vite, CRA, Lovable, v0, Bolt, Replit, Next.js) into ToolJet.
---

# Import a React app into ToolJet

The target is a ToolJet app in Code mode: a React 18 + TypeScript project that ToolJet runs in an isolated frame.
ToolJet provides sign-in, permissions, environments, data sources and queries; the code calls queries by name.

```
<target>/app.json                 name, appId, code page (its handle is the page URL), routes
<target>/frontend/src/index.ts    exports the root component as `App`
<target>/frontend/src/**          any structure; the build follows imports
```

Work in four phases. **Never edit the source folder. Never start phase 3 without explicit approval.** Follow the
Rules at the end throughout.

## Phase 1: Set up

Ask for anything missing, in one message:
- the source app folder;
- the target folder (must not exist or be empty);
- the app name in ToolJet;
- the ToolJet API origin. Locally this is the server port (usually `http://localhost:3000`), not the UI port (8082).

Then check, before scanning:
1. **CLI:** `tooljet --version`. If it's missing: `npm install -g @tooljet/cli`.
2. **Environment:** if `TOOLJET_PAT` or `TOOLJET_TOKEN` is set without `TOOLJET_URL`, or `TOOLJET_URL` names another instance than the one the user gave, run every `tooljet` command with `env -u TOOLJET_URL -u TOOLJET_PAT -u TOOLJET_TOKEN`. Older CLIs also refuse `TOOLJET_URL` without a token, so if a command says "Give both a URL and a token", do the same.
3. **Login:** your shell shares the user's stored login (`~/.tooljet/credentials.json`). If a command says the CLI isn't signed in, ask the user to run `tooljet auth login --url <API origin>` in their terminal, then retry. Don't continue without a login.
4. **The app in ToolJet:** creating it is an outward action. Don't create it before the scan: ask once, together with the other decisions in phase 2, "Create the app '<name>' in ToolJet now?" `check`, `dev` and the query steps need it.
   - If the app already exists, take its id and use `tooljet app clone <appId> <target>` in phase 3 instead of `init`.
5. **Scanner:** if `tooljet app vet` says the security scanner isn't installed, carry on and mark dependencies "unvetted" in the report.
6. **ToolJet MCP server:** check whether its tools are available (`list_datasources`, `add_query`, `create_tables`, `run_query`). The CLI creates the app and its code, but never data sources, queries or ToolJet Database tables. Before it writes anything, confirm it points at the approved instance: `list_workspaces` must show the workspace that holds the app, and `use_workspace` selects it. If the MCP server targets another instance or workspace, stop and tell the user. Say in the report who will create them: you through the MCP server, or the user in ToolJet's query editor and Database page from a list you give them.

## Phase 2: Scan (read-only) and report

Read `package.json`, the lockfile, bundler and TypeScript config, the entry file, router setup, `index.html`, and every source and data file (JSON included).
Search every file for each pattern below, never a sample, and record each match with `file:line`.

| Look for | Patterns | Bucket |
|---|---|---|
| Stack | `vite`, `react-scripts`, `next`, `@remix-run/*`, `gatsby`; `react` version | info / ⛔ for SSR |
| Entry point | `createRoot(`, `ReactDOM.render(`, `hydrateRoot(` | ✅ |
| Routes | `<Route`, `createBrowserRouter`, `useRoutes`, `pages/` or `app/` dirs, `wouter`, `@tanstack/react-router`; relative paths, `path="*"` | ✅ / 🤖 for non-react-router |
| Path aliases | `paths` in tsconfig, `resolve.alias` in the bundler config | ✅ |
| Assets | `data:` addresses in CSS (🤖: see step 7); asset imports; `/…` string paths into `public/`, **including paths stored in data files**; `%PUBLIC_URL%`; `?react` / `ReactComponent` SVG imports; formats other than png/jpg/jpeg/gif/webp/svg/woff/woff2/ttf/otf/eot | ✅ / 🤖 |
| Network data | `fetch(`, `axios`, `ky`, `XMLHttpRequest`, API client modules, React Query/SWR fetchers | 🤖 |
| GraphQL | `@apollo/client`, `urql`, `graphql-request`, `gql\`` | 🤖 |
| Platform SDKs | `firebase/firestore`, `@supabase/supabase-js`, other SDKs that open their own connections | 🤖 |
| Auth | `firebase/auth`, `@supabase/auth`, `next-auth`, `@auth0/*`, `@clerk/*`, `msal`, login pages, tokens in storage, role checks (`role ===`, `isAdmin`) | ✋ |
| Per-user backend | the backend reads who is calling (user id from a token, server-side role checks such as `requireAdmin`, `createdBy`/`author` set by the server) | ✋ (a data source holds one credential: see the identity question below) |
| Real-time | `WebSocket`, `EventSource`, `socket.io`, `pusher`, `onSnapshot`, `.subscribe(` | ✋ |
| Env vars | `import.meta.env.`, `process.env.` | 🤖 (sort into secret / config) |
| Hard-coded secrets | API keys, tokens, connection strings in code, also inside page text and example snippets. Search for `sk_live_`, `sk-`, `AKIA`, `AIza`, `ghp_`, `Bearer `, `://user:pass@`, and for values given to names like `apiKey`, `API_KEY`, `appid`, `token`, `secret`, `password`. List every match | ✋ |
| External hosts | remote image/font/script URLs (`index.html` too), analytics, maps, chat widgets | ✋ (admin allowlist). Hosts reached only through ToolJet queries need none: queries run on the server |
| Document-level code | `document.documentElement`, `document.body`, `document.title`, `html`/`body` CSS rules, dark mode toggled on `<html>`, the app's mount element (`getElementById('root')`, `#root` in CSS, a portal into it): ToolJet has no `#root` | 🤖 (moves to the app root, or dropped and reported; dark mode stays on `<html>`, see step 8) |
| Browser features | `navigator.clipboard` (blocked in ToolJet: needs a fallback with `document.execCommand('copy')`), `document.cookie` and `indexedDB` (neither works in ToolJet: move to `localStorage`), `window.location` (reload, href), `window.confirm`/`alert`/`print`, `window.open` (the tab opens, but the app gets no window back that it can check or write to), Blob downloads, file inputs, `localStorage`/`sessionStorage`, `navigate(-1)`/`history.back()` (history lives inside the app, so going back from a deep link does nothing) | 🤖 (check in the builder) |
| CommonJS React deps | packages that `require('react')` from CommonJS: `zustand@<5`, anything depending on `use-sync-external-store` (check the lockfile) | 🤖 (upgrade or replace) |
| Server code | `getServerSideProps`, `getStaticProps`, `"use server"`, server components, loaders/actions, and Next.js `app/api` / `pages/api` routes (they ship with the framework the migration drops) | ⛔ unless the same routes are also deployed on their own: then they are a backend below |
| Backend next to the app | folders that serve HTTP: `api/`, `netlify/functions`, `supabase/functions`, `functions/`, `server/`, `backend/`; `rewrites` and `crons` in `vercel.json` or `netlify.toml`; a dev proxy in the Vite config or `package.json` | 🤖, not ⛔: it stays where it runs today, secrets included, and the app calls it through queries. Ask for its address |
| React 19 APIs | `use(`, `useActionState`, `useOptimistic`, `useFormStatus`, `useEffectEvent`, `<Context value={…}>` as a provider, `ref` passed as an ordinary prop, `inert={true}`/`inert={flag}` (React 18 drops it: write `inert=""`), form `action={fn}`; deps whose peer is `react@^19` | ⛔ (or downgrade) |
| Runtime code | `eval(`, `new Function(` | ⛔ |
| Offline | service worker registration, PWA plugins | ⛔ (drop) |
| Outside imports | imports that leave the app folder (monorepo packages) | ✋ |
| Build features | `import.meta.glob`, web workers (`new URL(…, import.meta.url)`), Sass/Less files, a Tailwind 4 stylesheet (`@import "tailwindcss"`, `@theme`), CSS modules (`*.module.css`: the build keeps no class names), JSX inside `.js` files | 🤖 (explicit imports; drop or inline the worker; compile Sass/Less to CSS; Tailwind 3 syntax; plain CSS with unique class names; rename to `.jsx`) |
| Embedded HTML | `srcDoc` frames with `<script>` or inline `onclick` handlers | 🤖 (ToolJet's frame blocks them: the buttons do nothing; report it) |

Then run the checks the agent must not guess:
- `tooljet app vet <every runtime dependency>`: dependencies that fail are ⛔ until upgraded or replaced.
- Estimate the bundle: the source app's production build size, or the sum of its JS, CSS, imported assets and npm packages. The limit is 10 MB of JS and 5 MB of CSS. Images are base64-inlined, which adds about a third.
- Check the other ToolJet limits and report each one the project breaks: 1,000 stored files, 512 KB per stored file, about 1 MB of source (the build also embeds a copy of the source in the manifest; if the project is larger, set `"includeSource": false` in `frontend/.tooljet/config.json`), 30 MB per upload (a development build is 2 to 11 times bigger than the published one), and about 1 MB per query call (a file over about 750 KB can't be sent to a backend).
- ToolJet stores only `.ts/.tsx/.js/.jsx/.css/.json/.md/.svg/.txt` files. Pictures and fonts are not stored, so an app that uses them can't be edited in ToolJet's Code panel and a clone of it doesn't build. Say so in the report.
- **If the backend's code is here, read every endpoint that the app calls.** A query calls it from ToolJet's server, not from the user's browser. Report with `file:line` what depends on the caller:
  - `Origin` or `Referer` check: a query sends neither, so the call is refused. Set the header on the data source.
  - The caller's address (limits, logs): it is the same for all ToolJet users, so they share one limit. The user's own address is in the header `tj-x-forwarded-for`.
  - Country or language: it is the server's. Take it from the browser, or drop it.
  - Cookies: none are sent or kept. A function that knows its visitors by a cookie sees a new visitor on every call, so what it stores is lost. Use the ToolJet user or `localStorage`.
  - Streamed answers: they arrive in one piece.

**Bucket rule:** an item is ✅ only when this skill's mechanical steps fully cover it. Anything that needs judgement is 🤖; anything the user or an admin must do is ✋. When unsure, choose the lower bucket.

Present the report in chat using [report-template.md](report-template.md), then ask for approval along with the decisions the plan needs:
- **For each data call group:** keep the backend and call it through a REST API/GraphQL query (default), or move it to a ToolJet query against a database.
- **For each external host the browser loads directly:** an admin allowlists it, or the feature is dropped. Hosts called only through queries aren't listed.
- **Look:** keep the app's own styles (default), or adopt the ToolJet theme tokens.
- **Identity**, when the backend is per-user: a data source sends one credential, so every ToolJet user acts as that one backend user. What the backend records about who did something becomes that user, and its role checks pass for everyone. List three things for the user:
  - **Writes** that only some users should run (delete, user and role changes);
  - **Data** each role may see. A query's whole result reaches the browser of everyone who runs it, and hiding a screen doesn't hide data already loaded. Don't load every table for every user;
  - **Rules** the server enforced, which become browser-only: allowed status changes, computed totals and prices, ownership checks.

  A user ID sent as a query parameter proves nothing, since the credential is shared and anyone can change the parameter. The user decides: accept this and restrict those queries in ToolJet; keep the backend's own authorization flow so it verifies the caller (for example by forwarding a per-user token it can validate, if the backend supports one); or drop those features. For a ToolJet Database table, "who" columns and own-row filters use `{{globals.server.currentUser.*}}` (email, id, firstName, groups), which ToolJet resolves on the server; never `{{globals.currentUser.*}}` or a parameter, which the browser sends and anyone can change.
- **Blockers:** downgrade, rewrite or drop each one.

Stop here if anything is ⛔ and unresolved.

## Phase 3: Migrate (after approval)

1. **Scaffold:**
   - new app: `tooljet app init <target> --name "<name>" --create --no-install --url <API origin>`;
   - existing app: `tooljet app clone <appId> <target> --url <API origin>`.

   Always pass `--url` with the API origin the user approved: without it the CLI may use another instance's stored login. Commands run inside the project afterwards use the instance the project recorded.

   **Keep `codePage.handle` as `home`.** It is the page's URL, and the app's default home page has that handle. If the user wants another handle, change it before the first `tooljet app dev`; renaming it later leaves the old page behind in ToolJet.
2. **Copy source:** the target must be a fresh app, so anything already in it is replaced. First delete the template's starter `<target>/frontend/src/App/` folder, so the app's own `src/App/` (if it has one) is copied in and kept. Then copy the app's `src/` into `<target>/frontend/src/`, keeping its structure. On name clashes, keep the app's file. Never overwrite `tooljet.gen.ts`, `lib/router.tsx` or `global.d.ts`. Leave out test files (`*.test.*`, `*.spec.*`, `__tests__/`) and their setup: every file in `src/` is type-checked, and the test packages aren't installed. Copy the `LICENSE` file too if the app has one. Copy the `public/` assets the app's code or data uses into `frontend/src/assets/`; skip files only `index.html` referenced (favicon, manifest), since ToolJet serves the page.
3. **Entry point:** write the wrapper at `src/tooljet-app/index.tsx`, exporting `App` (a path the source doesn't use; pick another name if the source has `src/tooljet-app/`). It must:
   - render the app's providers (state, query client, theme), imported global CSS and root layout inside one wrapper element with the class `app-root`;
   - wrap them in `AppRouter` from `../lib/router` in place of `BrowserRouter`/`HashRouter`;
   - drop `createRoot`/`render` and `basename`.

   Change `src/index.ts` to `export { App } from './tooljet-app';`. Don't edit or delete the source's own `App` files, except for the route changes in step 4.
4. **Routing:**
   - Change `react-router-dom` imports to `react-router` (v7, the same API). Rewrite other routers to react-router.
   - **Every top-level `<Route path>` must be the absolute path listed in `app.json`** (`/recipes/:id`, not `:id`). Layout routes without a `path` are fine. A page's own nested `<Routes>` read their paths relative to that page, so an absolute path never matches there: move them into the main table, under a layout route without a path.
   - **`path="*"` routes:** remove one only when it shows a "not found" page (ToolJet sends unknown routes to the first allowed one; if the app needs its own error page, give it an address and ask). A `path="*"` route that holds other routes becomes a layout route without a path.
   - The browser's Back button restarts the app in ToolJet (only the address changed, but the page is drawn again), so state that lives only in memory (a basket, a form in progress) is lost. Keep such values in `localStorage` and read them when the app starts; say so in the report.
   - Query strings work: ToolJet ignores `?…` when it matches a route, so keep `useSearchParams` and URL-synced filters as they are.
   - List every route in `app.json` `routes`: lowercase `id`, absolute `path`, `title`. Next.js-style `pages/` routes become explicit `<Route>`s.
5. **Dependencies:**
   - Merge the app's runtime dependencies into `frontend/package.json`. Keep `react`/`react-dom` at `^18.2.0`. For any other package both sides list, keep the app's version (the template's `lucide-react` 1.x has no brand icons such as `Github`).
   - Prefer versions at least 7 days old: a package-cooldown check (7 days in the QA runs) can refuse publishing newer ones. `npm view <package> time` shows the date. If a version is newer, say in the report until when publishing has to wait.
   - Upgrade or replace CommonJS React packages found in the scan (`zustand` → `^5`).
   - Drop the bundler, framework, router-dom, auth SDKs and anything the approved plan removes.
   - Run `tooljet app vet` on what you add, then `tooljet app install`. Never run plain `npm install`; add packages with `npm install --ignore-scripts`.
6. **Config:**
   - Copy path aliases into `frontend/tsconfig.json` (`baseUrl`, `paths`), and set `strict`, `noImplicitAny` and `noImplicitReturns` to the app's own values. Replace `NodeJS.Timeout` with `ReturnType<typeof setTimeout>`: the template has no Node types.
   - For `.js`/`.jsx` sources, set `"allowJs": true` and add `src/**/*.js` and `src/**/*.jsx` to `include`. Rename every `.js` file that contains JSX to `.jsx`: the build refuses JSX in a `.js` file.
   - Tailwind: keep the template config and add `js,jsx` to `content` if needed. If the user chose to keep the app's look, merge the app's `theme.extend` and CSS variables, and leave `styles/theme.css` untouched. Put the app's colour variables on `:root, .app-root`, and the dark ones on `:root.dark, .dark .app-root, .app-root.dark`, in the app's own CSS loaded after `styles/theme.css` (which already uses these selectors): popups are drawn outside `.app-root`, so colours on `.app-root` alone leave them empty. In the QA runs, builds made through the MCP server ignored `tailwind.config.cjs`: if the app will also be changed that way, give its own colours a class in its CSS instead (`@layer utilities { .bg-brand { … } }`).
7. **Assets:**
   - Add `declare module '*.png'` (and `.jpg`, `.jpeg`, `.gif`, `.webp`, `.svg`) to `src/global.d.ts`, each exporting a `string`.
   - Replace `public/` path strings in code with imports.
   - **No `data:` addresses in CSS** (a picture in `url("data:…")`, a font packed into the stylesheet, and stylesheets that contain them, such as Bootstrap's or Tailwind's forms plugin): ToolJet's Code panel refuses every later edit of such an app (its error blames `package-lock.json`), and a copy of it can't be saved as a version. Put the picture into a `.tsx` file as a `data:` string, import it as an SVG file, or drop it.
   - For paths stored in data files, keep the data and resolve it through a map module (`'/images/pasta.png'` → the imported asset).
   - Turn SVG-as-component imports into `<img src={…}>` or inline JSX components.
   - Leave remote URLs only for hosts the user agreed to allowlist. Load fonts with a `<link>` rendered by the app's wrapper, or drop them: a CSS `@import` ends up after ToolJet's own rules, and browsers ignore it there.
8. **Document-level code:**
   - Apply `html`/`body` styles to `.app-root` instead.
   - Toggle dark mode on `document.documentElement` **and** on `.app-root`, with the dark colours from step 6: dialogs and menus are drawn outside `.app-root` and only follow `<html>`, while the app itself follows `.app-root`. Move other root classes to `.app-root`. An app with no dark mode of its own gets `:root, .app-root { color-scheme: light; }`: otherwise, when ToolJet's App mode is Dark, its form fields show white text on white.
   - The app's mount element (`#root`) doesn't exist: replace `getElementById('root')` and portals into it with `.app-root`, and `#root` in CSS with `.app-root`.
   - Replace `navigator.clipboard.writeText` with a helper that falls back to `document.execCommand('copy')`, and `document.cookie` with `localStorage`.
9. **Env vars:** nothing reads `import.meta.env` or `process.env` at runtime.
   - Non-secret config that is the same everywhere goes into a `src/config.ts` of literal values.
   - Hosts and URLs that differ between environments (API origin, file host) never go into code: keep them in the data source, or use URLs the API returns, so they follow ToolJet's environments.
   - Secrets move into the data source the query uses. Never write a secret into code.
10. **Data:**
    - **Data sources:** neither the CLI nor the MCP server can create them. Ask the user to create them with their credentials, or confirm existing ones, and give them what to enter: the base URL and auth (for example a bearer token) **for every environment** (development, staging, production), not only the default. A token stored there must outlive a session: ask for a service credential, not a login token that expires.
    - **Queries:** create one query per approved call group, using the ToolJet MCP server when connected (`list_datasources`, `add_query`), otherwise by listing the exact queries for the user to create in the query editor. A REST API query needs its HTTP method in `options.method` (`options.operation` isn't needed and makes the server warn about an unknown key).
    - Every query input uses `{{parameters.<name>}}` and is declared as a parameter on the query. `tooljet app pull` only types declared parameters.
    - **ToolJet Database**, when the approved plan moves the backend into ToolJet (server code, an ORM, a database the app owns):
      - one table per model the app still needs, with the same columns and types, except that ToolJet Database refuses 158 reserved names as column names (among them `date`, `day`, `count`, `data`, `comment`, `at`, `from`, `class`, `default`, `action`) and names over 31 characters. Rename them in the plan before the user approves (`visit_date`, `logged_at`) and map them back in the code;
      - seed a small sample (a few rows per table) and ask before seeding more, since every row passes through the conversation. To move the app's existing rows, ToolJet's **Bulk upload data** (Database page > a table > Add new data) takes a CSV file of at most 1,000 rows and 5 MB by default, so split larger data into files and upload them one after the other. Upload into empty tables (delete any seeded sample rows first, or the numbering starts after them), and upload the rows that others point at before the rows that point at them. ToolJet numbers rows from 1 in the order of the file, so when the old `id` numbers have gaps, every row that points at them ends up linked to the wrong row without any error: write the new numbers into the rows that point at them, or keep the old number in a column of its own. Text `id`s are not renumbered, keep them as they are;
      - each query is `kind: tooljetdb` with `options.operation` and `options.table_id`, and the operation's own options under its name:

        | `operation` | Options under its name |
        |---|---|
        | `list_rows` | `where_filters`, `order_filters`, `limit`, `offset`, and for totals `aggregates` and `group_by` (also joins and SQL: don't total thousands of rows in the browser) |
        | `create_row` | one entry per column: `{ "<key>": { "column": "<name>", "value": "{{parameters.x}}" } }` |
        | `update_rows` | `where_filters`, and `columns` in the same shape as `create_row` |
        | `delete_rows` | `where_filters`, `limit` (it deletes **1 row** unless you set it) and `order_column` (the primary key: without it ToolJet refuses and deletes nothing) |

        A `where_filters` entry is `{ "column", "operator" (`eq`, `neq`, `gt`, `lt`, `ilike`, …), "value" }`; an `order_filters` entry is `{ "column", "order": "asc" | "desc" }`. Both are maps keyed by any id.
      - tables are per environment: they are created in development. Tell the user to **promote** the app: the promote dialog names the tables that are missing in the next environment and takes them along, but **not their rows**. Rows are per environment, so lists the app needs (and any migrated data) must be added in staging and production too: say so in the report.
    - **Run one read query with the MCP server (`run_query`) before rewriting code.** Pick one that takes no parameters: `run_query` sends none, so a parameterised read gets `undefined` values and can return no rows without being broken. If it fails, stop and fix the cause, or ask the user to; don't continue on an assumption. `Cannot read properties of undefined (reading 'rawBody')` on a ToolJet Database query means ToolJet can't reach its database service (PostgREST): ask the user to start it.
    - Run `tooljet app pull`, read `frontend/src/tooljet.gen.ts`, and rewrite the calls:
      - reads: `const orders = useAppQuery('orders')` → `{ data, loading, error, run }`. A read only starts by itself when its query has `runOnPageLoad: true`; otherwise call `run()` when the screen opens, or the screen shows an empty list with no error;
      - writes: `await updateOrder.run({ id, status })`, then `await orders.run()`;
      - React Query/SWR hooks over a fetcher become `useAppQuery`.
    - **Before a query's first run, `data` is not `undefined`.** It is ToolJet's stored state for the query, which may be an empty value of the wrong shape. Render from `data` only once `loading` is false and there is no `error`, or keep the value `run()` resolves to. Guard nested fields (`data?.totals?.tickets`).
    - **Files:** a query can't send a `File` or raw bytes. If the backend takes a form, give the query the header `Content-Type: multipart/form-data` and one body row per field, and pass each file as `{ name: file.name, type: file.type, base64Data }`. If it only takes raw bytes, it has to accept a form or base64 first. **One call holds about 1 MB, so a file over about 750 KB is refused (`The value is too large`).** Shrink pictures in the browser first, or let the browser send the file straight to the backend (that needs an allowed host and a backend that accepts calls from any origin: the app's own is `null`). Answers can be much bigger. `image/*`, `application/pdf` and `application/zip` arrive as base64 text, so show the backend's own pictures with `data:<type>;base64,<text>` instead of asking for an allowed host.
    - **Errors:** a failed query only tells the app `Query could not be completed`. The status and the backend's own message (`error`, field errors) don't reach it, not in `error.result` either. So check in the app what the backend would refuse, write a message for each action, and list in the report which backend messages are lost.
    - Read a query once per screen and pass the result down. A hook that runs the query in every component that calls it sends one request per component.
    - Use only names and fields listed in `tooljet.gen.ts`.
11. **Auth:**
    - Remove login pages, auth providers, token storage and auth guards (keep demo pages that only look like a login).
    - Read the user from `ToolJet.useGlobals().currentUser` (`name`, `groups`).
    - Replace role checks with group checks, and record which groups and route permissions the user must set up. The group itself needs access to the app: until then its members are refused, even if they get in through another group.
    - Filter the app's own menus and links with `useAllowedRoutes()` from `lib/router.tsx`: a screen the user may not open otherwise stays in the menu, and clicking it does nothing.
12. **Remove:**
    - service worker registration, unapproved third-party scripts, and code left unused by the steps above;
    - template files the app doesn't use (`components/ui/*`, `styles/globals.css`, starter screens). Keep `lib/router.tsx`, `tooljet.gen.ts`, `global.d.ts` and `styles/theme.css`/`global.css`;
    - every dependency in `frontend/package.json` that no file in `src/` imports, the template's included (search for `from '<package>`). Keep `@tooljet/custom-component-sdk`, `react`, `react-dom`, `tailwindcss-animate` and the build tooling. Then run `tooljet app install` again.
13. **Agent rules:** run `tooljet skill install` in `<target>` so later sessions follow the Code mode rules.

## Phase 4: Verify and hand off

Loop until both pass, fixing the code, never the checks:
- `tooljet app check` (missing queries, routes or pages; accessibility warnings; the security scan);
- `tooljet app dev --once` (a real build plus upload).

Read what `dev --once` prints:
- If it says the app opens on another page, tell the user: the code page is still reachable at its own address (`/<handle>`). A React builder app's editor has no page list or page settings, so don't send them there; list it in the report.
- Its "Open:" link uses the API origin unless `TOOLJET_APP_URL` is set. Locally, if the link shows the API port, give the user the builder URL instead (the UI port, e.g. `http://localhost:8082/...`).

**A passing build is not a working app.** Ask the user to open the app in the builder and confirm:
- it renders, with no runtime errors (for example "Dynamic require of react": upgrade that dependency);
- each route works;
- the 🤖 browser features from the scan behave.

Fix what they report and run the loop again.

Then write `<target>/MIGRATION_REPORT.md`: the approved report, what was done, what was verified, everything removed or dropped (each with `file:line` from the source and why, e.g. `document.title`, a catch-all route), and a checklist of what remains for the user, including:
- data sources to create;
- hosts for an admin to allowlist (only those the browser loads directly);
- groups and route permissions to set;
- features dropped or still to rebuild.

Run `tooljet app publish` only when the user asks, and then add the version and the scan result to `MIGRATION_REPORT.md`.

## Rules

- The source folder is read-only. All writes go to the target folder, scratch files included (no `/tmp`).
- No secrets in code. No `fetch` to hosts that weren't approved for the allowlist.
- Never invent query, route or page names; they come from `tooljet.gen.ts` and `app.json`.
- Ask before any decision the approved plan doesn't cover. Don't guess.
- Never read `~/.tooljet/credentials.json` or other credential files; reach ToolJet through `tooljet` commands and the MCP server.
- Never print a token, password or other secret in command output. Pass it through a file or an environment variable, and don't echo it.
- Edit files with your file-editing tool, never `sed -i` (it differs between macOS and Linux).
