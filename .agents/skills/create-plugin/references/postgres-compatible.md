# PostgreSQL-compatible databases (built-in connector)

For a database that speaks the PostgreSQL wire protocol and SQL dialect (a PostgreSQL
distribution or fork, such as Fujitsu Enterprise Postgres, kind `fujitsupostgres`). The result
is a **built-in** connector in `plugins/packages/<kind>/` that extends the PostgreSQL connector.
It is not a marketplace plugin, and it has no hand-written forms.

## Why built-in, not marketplace

- **GUI mode would be refused.** The schema, table and column pickers call `invokeMethod`, and
  `WhitelistPluginGuard` (`server/src/modules/data-sources/guards/whitelist-plugin.guard.ts`)
  only lets listed kinds through. A marketplace plugin is not on the list.
- **Marketplace can't reuse the code.** The marketplace CI job and the production deploy build
  only `marketplace/`, so a marketplace plugin can't import `@tooljet-plugins/postgresql` or the
  shared SQL query builder in `plugins/packages/common`. It would have to copy about 2,000 lines.
- **The forms already exist.** PostgreSQL's V2 `manifest.json` and SQL/GUI `operations.json`
  render with existing dynamic-form widgets (`dynamic-selector`, `react-component-sql-*`,
  `react-component-headers`). Built-in packages build together with lerna, so one can depend on
  another.

Same layout as `mariadb` next to `mysql`: its own package, reusing shared pieces.

## 1. Intake

Ask one at a time. Skip anything already answered.

1. Display name and kind. The kind is lowercase letters and digits only (`fujitsupostgres`). The
   directory name is the kind, and the generated `plugins/server.ts` uses it as an identifier.
   Check it's free: `ls plugins/packages/<kind>` and
   `grep -l '"kind": "<kind>"' plugins/packages/*/lib/manifest.json`.
2. The vendor's default port and any help text that differs from PostgreSQL.
3. Icon: an official SVG from the vendor's site. Downloading needs the user's OK (file, source,
   size). It's usually a trademark; use the mark unchanged, cropped to a square `viewBox`.
4. Branch: new or current (the `merge` and `commit` skills handle submodules).

## 2. Package

```bash
mkdir -p plugins/packages/<kind>/lib
cp plugins/packages/postgresql/{tsconfig.json,.gitignore} plugins/packages/<kind>/
```

- `package.json`: name `@tooljet-plugins/<kind>`, the same scripts as `postgresql`, and the
  dependencies `@tooljet-plugins/common` and `@tooljet-plugins/postgresql`, both `file:../…`.
  The `postgresql` dependency only makes lerna build it first; the code doesn't import it by name.
- `tsconfig.json`: add `"references": [{ "path": "../postgresql" }]`, so the package's own
  `tsc -b` accepts the relative import below.
- `lib/index.ts`, the whole service:

  ```ts
  import PostgresqlQueryService from '../../postgresql/lib';
  export default class <Kind> extends PostgresqlQueryService {}
  ```

  **Import by relative path, never `@tooljet-plugins/postgresql`.** The runtime images (every
  `docker/**/*.Dockerfile`, `deploy/ec2/ee/setup_machine.sh`) ship `plugins/dist` and
  `plugins/node_modules` but, of the package folders, only `plugins/packages/common`. The
  `@tooljet-plugins/postgresql` symlink then points nowhere, and the server and `db:migrate:prod`
  fail at startup with `Cannot find module '@tooljet-plugins/postgresql'`. A dev checkout has
  every package, so it works there. The relative path resolves to `plugins/dist/packages/postgresql/lib`,
  which every image has. Check with the image check in section 4.

  Override a method only for real dialect differences, and say why in a comment.
- `lib/manifest.json` and `lib/operations.json`: copy PostgreSQL's, changing only identity, the
  default port and help text. Never write new form JSON.

  ```bash
  node -e '
  const fs=require("fs"),src="plugins/packages/postgresql/lib/",dst="plugins/packages/<kind>/lib/";
  const m=JSON.parse(fs.readFileSync(src+"manifest.json","utf8"));
  m.title="<Name> datasource"; m.description="A schema defining <Name> datasource";
  m["tj:source"]={...m["tj:source"],name:"<Name>",kind:"<kind>"};
  m.properties.port.default=<port>;
  fs.writeFileSync(dst+"manifest.json",JSON.stringify(m,null,2)+"\n");
  fs.writeFileSync(dst+"operations.json",fs.readFileSync(src+"operations.json","utf8")
    .replace("\"title\": \"Postgresql datasource\"","\"title\": \"<Name> datasource\"")
    .replace("\"description\": \"A schema defining Postgresql datasource\"","\"description\": \"A schema defining <Name> datasource\""));'
  grep -n -i "5432\|postgresql" plugins/packages/<kind>/lib/manifest.json   # fix help_text that names PostgreSQL or 5432
  ```

- `lib/icon.svg`. Add `lib/darkIcon.svg`, and the kind to `darkSvgsIcons` in
  `plugins/create-client-entry.js`, only when the mark is dark and unreadable on a dark theme.
- `README.md`: one line saying it reuses the PostgreSQL connector.

## 3. Register the kind next to `postgresql`

| Where | Why |
| --- | --- |
| `plugins/package.json` dependencies (alphabetical), then `npm install` in `plugins/` | Links the package; updates `plugins/package-lock.json` |
| `allowedKinds` in `WhitelistPluginGuard` | GUI-mode schema, table and column pickers (`invokeMethod`) |
| `SSRF_UNCHECKED_DATABASE_KINDS` in `server/src/modules/data-sources/util.service.ts` | Same Test connection SSRF handling as `postgresql` (see section 5) |
| `strategiesByKind` in `frontend/src/_helpers/autoFillRegistry.js` → `postgresqlAutoFillStrategy` | Connection-string autofill |
| `QUERY_CODE_FIELDS` in `frontend/src/AppBuilder/QueryManager/CodeEditorTab/queryCodeFields.js` → `sql('query')` | Code tab and open-in-tab |
| `SQL_GUI_PLUGINS` in `frontend/src/AppBuilder/_utils/queryPanel.js` | `{{ }}` reference scanning follows the active SQL/GUI mode |
| `PLUGIN_DYNAMIC_CONNECTION_PARAM_KEYS` in `frontend/src/_ui/DynamicSelector/constants.js` → `['host', 'database']` | GUI schema, table and column pickers send the query's Host/Database overrides. Without it they silently list the default database |

Look for any newer lists. Kinds appear quoted (`'postgresql'`) **and** as unquoted object keys
(`postgresql: …`); a quoted-only grep misses the second kind of list:

```bash
grep -rnE "(^|[^a-zA-Z_.])postgresql\s*:|'postgresql'|\"postgresql\"" server/src frontend/src \
  | grep -vE "__tests__|\.spec\.|/locales/|assets/marketplace"
```

Skip `sample-ds.service.ts` (it creates the sample PostgreSQL source), `postgresHelpers.js` (URL
schemes), and the cosmetic `QueryManager.jsx` tab reset and `solidIcons` case.
`AI_QUERY_SUPPORTED_KINDS` (`frontend/src/AppBuilder/QueryManager/constants.js`) turns on AI query
writing; ask before adding the kind there. With EE access, run the same grep in the EE
submodules. They keep their own lists (response-cache review, code-mode diff, app scanner, AI,
version diff labels); list them for the user and ask before changing them.

## 4. Build and run

```bash
cd plugins && npm install && npm run build      # entries + lerna + tsc; lerna builds postgresql first
tools/tj/bin/tj stop && tools/tj/bin/tj start   # server and frontend must pick up the new package
```

- `create-client-entry.js` / `create-server-entry.js` read every directory in
  `plugins/packages/`. A leftover ignored directory from another branch, with only `dist/` and
  `node_modules/` and no `package.json`, fails the build with
  `Cannot find module './packages/<x>/package.json'`. Move it aside; never delete it unasked.
- Switching an existing checkout to a much newer `main` can leave the dev DB behind:
  `tools/tj/bin/tj setup`, then `tools/tj/bin/tj db migrate`.
- **Image check.** A dev checkout can't show the dangling-symlink failure above. After the build,
  copy only what the runtime images copy, then load the entry:

  ```bash
  d=$(mktemp -d) && mkdir -p $d/plugins/packages
  (cd plugins && cp -R dist client.js node_modules package.json $d/plugins/ && cp -R packages/common $d/plugins/packages/)
  node -e "const p=require('$d/plugins/dist/server.js').default; console.log(new p['<kind>']() instanceof p.postgresql)"
  ```

  Expect `true`. `Cannot find module '@tooljet-plugins/…'` means a package imports a sibling by name.

## 5. Test matrix

Run every row. Report each as pass, fail, or skipped with the reason. A Fujitsu claim needs a
Fujitsu run; "PostgreSQL works" is not evidence.

**Local database.** Prefer the vendor's container image (for Fujitsu: Quay, amd64 only, so
Rosetta on Apple Silicon). Read its entrypoint for env vars (`docker run --entrypoint sh <image>
-c 'cat …'`). Don't assume the official `postgres` image's `POSTGRES_PASSWORD`.

**Backend harness.** Fast and exact. Run node against the built entry, with no server or UI:

```js
// node harness.js "$PWD/plugins/dist/server.js"   (TOOLJET_EDITION=ee in the env)
const Svc = require(process.argv[2]).default['<kind>']; const svc = new Svc();
const src = { connection_type: 'manual', host: 'localhost', port: <port>, database: '<db>',
  username: '<user>', password: '<test password>', ssl_enabled: false };
const run = (q) => svc.run(src, q, 'harness', new Date().toISOString());
// SQL:  run({ mode: 'sql', query: 'select * from t where id > :min', query_params: [['min', '1']] })
// GUI:  run({ mode: 'gui', operation: 'list_rows', schema: 'public', table: 't', limit: '2', list_rows: {} })
//       run({ mode: 'gui', operation: 'bulk_update_pkey', schema: 'public', table: 't',
//             primary_key_columns: 'id', records: [{ id: 2, name: 'x' }] })
// Lookups: svc.invokeMethod('listSchemas' | 'listTables' | 'listColumns', {}, src, { values: { schema, table } })
```

GUI options are flat: `schema`, `table` and the bulk fields sit at the top level, and only the
filter, sort, aggregate and group-by state goes under `<operation>`. A wrong password makes
`testConnection` **throw** a `QueryError`; it doesn't return `failed`. That's inherited, and the
server handles it.

| Area | Case | Expected |
| --- | --- | --- |
| Connection | Manual; connection string | Connects; the string autofills host, port, user, database, SSL |
| Test connection | Right password / wrong password | `{"status":"ok"}` / "password authentication failed" |
| SQL mode | Named params (`:name` + SQL Parameters key/value) | Values bound; several statements return one result each |
| GUI mode | Fetch Schemas → table search → column picker → filter → List rows | Pickers fill from `invokeMethod`; filtered rows |
| GUI mode | Create / update / delete / upsert / bulk insert / bulk update by primary key | Rows change as asked |
| SSL | Certificate `none` | `pg_stat_ssl` shows `ssl = true` |
| SSL | `ca_certificate` with the right CA / a wrong CA | Connects / "unable to verify the first certificate" |
| SSL | `self_signed` (client key + certificate) | `pg_stat_ssl.client_dn` shows the certificate. This mode checks the server against the **system** CAs, so a private-CA server fails unless the server's Node trusts it (`NODE_EXTRA_CA_CERTS`). Inherited from PostgreSQL |
| SSH tunnel | Password auth / private key / wrong SSH password | Connects / connects / "All configured authentication methods failed" |
| SSH tunnel | DB host that resolves only inside the tunnel | Connects with the tunnel, `ENOTFOUND` without it. This proves the tunnel carried the traffic |
| Dynamic params | Toggle on: query Database override / toggle off: override set | Switches database (and GUI lookups follow) / override ignored |
| Dynamic params | Host override | Only meaningful with two different servers; say so if both names reach one server |
| SSRF | See below | Same as `postgresql` on every edition |

**SSL locally.** Standard PostgreSQL, no vendor tooling. Copy `server.crt`/`server.key` (signed
by a test CA, SAN `localhost`) into `$PGDATA`, `chown` them to the server user and `chmod 600`
the key. As superuser, run `ALTER SYSTEM SET ssl = on`, `ssl_cert_file`, `ssl_key_file`, and
`SELECT pg_reload_conf()`. For client certificates also set `ssl_ca_file`. Undo with
`ALTER SYSTEM RESET …`. Check with
`select ssl, version, client_dn from pg_stat_ssl where pid = pg_backend_pid()`.

**SSH locally.** `docker network create <net>; docker network connect <net> <db-container>`,
then `lscr.io/linuxserver/openssh-server` on that network with `PASSWORD_ACCESS=true`,
`USER_NAME`, `USER_PASSWORD`, `-p 2222:2222` and
`DOCKER_MODS=linuxserver/mods:openssh-server-ssh-tunnel`, which turns on `AllowTcpForwarding`.
In the form: SSH host `localhost`, port `2222`, database Host = the DB container's name. For
key auth, append a test public key to `/config/.ssh/authorized_keys` in the SSH container.

**Dynamic params locally.** As superuser, `CREATE DATABASE <db>2 OWNER <user>`, plus a table
that exists only there, so the GUI table lookup proves the switch.

**One UI query proves all three:**

```sql
SELECT current_database() AS db, inet_client_addr()::text AS client, s.ssl, s.version AS tls
FROM pg_stat_ssl s WHERE s.pid = pg_backend_pid()
```

With Database override `<db>2`, SSH on and SSL with the CA, expect
`db = <db>2`, `client =` the SSH container's IP, `ssl = true`.

**SSRF.** The server checks database kinds on test connection and on every query run
(`hostsToCheck` in `server/src/modules/ssrf/outbound-hosts.ts`), and checks the address of every
connection the driver opens (`outbound-guard.ts`):
- CE and Cloud check `host`, the connection string hosts and, behind an SSH tunnel, only the SSH host.
- EE with the runtime config skips kinds in `SSRF_UNCHECKED_DATABASE_KINDS`.
- A request with a marketplace `plugin_id` is always checked.

Add the new kind to `server/test/modules/data-sources/unit/test-connection-ssrf.spec.ts` for all
three. Then remove it from the set once and watch the EE case fail (break to prove). Query runs,
the per-query host override and `ssh_host` are not SSRF-checked for `postgresql` either. Report
them as inherited, not new.

**Static checks.** `npx eslint` on every changed server, frontend and plugin file (from each
folder), and `npx jest <the SSRF spec>` in `server/`.

### Every surface that runs queries

A data source can work in one place and fail in another (the GUI pickers in a module are how the
missing `PLUGIN_DYNAMIC_CONNECTION_PARAM_KEYS` entry was found). Run the combined check query
(below), with the Database override and one SQL parameter, on each surface:

| Surface | How | Expected / notes |
| --- | --- | --- |
| Visual builder app | Create app → Visual builder → Queries → **+ Add** → the data source | Same form as PostgreSQL; Preview returns the check row |
| Module | Dashboard → **Modules** → **Create new module** → Queries → **+ Add** | Same form. Also GUI mode: with the Database override set, **Fetch Schemas** → table search must find a table that exists **only** in the override database, and List rows returns its rows |
| Workflow | Workflows → open or create one → drag from a node's output handle to empty canvas → node picker → the data source | The connector appears with its icon; the node shows the same form; node **Preview** returns `status: "ok"` and the check row. Run the whole workflow only if it's yours: **Run** executes every node |
| React builder app, query | Create app → React builder → Queries → **+ Add** | Same form; Preview returns the check row |
| React builder app, code | See "React builder code with the CLI" below | A `DATA_QUERY_RUN` audit entry with `status: "success"` for the query, from the browser that has the app open, and the component showing the rows |

### React builder code with the CLI

The builder's code panel (`<>`) is read-only; code lives in a local project.

1. Ask first, then `npm i -g @tooljet/cli@latest` (check `tooljet --version`; an older global CLI
   lacks the `app` commands).
2. `tooljet auth login --url <server> --no-browser` in the background; it prints a code for
   `<frontend>/cli/activate`. Entering the code is fine; **Continue → Approve** grants the CLI a
   token for the signed-in account, so the user clicks it. Codes last 10 minutes: start one only
   while the user is at the keyboard. Success writes `~/.tooljet/credentials.json`.
3. `tooljet app clone <app-id> <dir>` (into a scratch directory, not the repo), then
   `tooljet app install` and `tooljet app check`.
4. Add a component that reads the query with the generated typed hook
   (`useAppQuery('<query>')` from `src/tooljet.gen.ts`), calls `run()` on mount, and renders
   `data` / `error`. Keep the effect's dependency to the stable `run` so it can't loop.
5. `tooljet app dev` in the background: it builds on save, uploads, and saves the code in ToolJet.
6. Open the app in the builder. The app renders in a sandboxed frame from
   `<server>/api/code-frame/frame.html`. Embedded browser panes may block it
   (`net::ERR_BLOCKED_BY_CLIENT`, "its frame did not load") even though the server returns 200;
   use a normal browser (Claude in Chrome, with the user's OK).
7. Verify on the server whatever the browser shows: no runaway runs (the run count in the server
   log stays flat), and the run succeeded:
   `select created_at, metadata->>'status', metadata->>'userAgent' from audit_logs where resource_id = '<query-id>' order by created_at desc limit 3`.

`useQuery().run()` goes through `IsolatedFrame` → `runQueryByName`, the same run-by-name as the
rest of the app, so nothing on this path is kind-specific; the test proves the wiring end to end.

Gotchas:

- **Workflow limit.** A workspace at its workflow limit can't create a new one. Ask before adding
  a temporary node to an existing workflow. Delete the node afterwards (trash icon → **Yes**) and
  check in the DB that the workflow's version has no query of the new kind left:
  `select q.name, ds.kind from data_queries q join app_versions v on v.id = q.app_version_id left join data_sources ds on ds.id = q.data_source_id where v.app_id = '<workflow-app-id>'`.
- **Visual builder toggle.** The create-app dialog defaults to React builder. The Visual builder
  toggle can look disabled, but a click on it still selects it; check the badge in the editor
  header.
- **Workflow node results.** These render as a tree. Expand `data` → `0` to read the values.

## 6. UI pass and gotchas

Follow `verify.md` section 5 from step 4 on (there is no marketplace install step). Then:

- **Data source page.** The connector is under **Databases**, with PostgreSQL's form (connection
  type, connection options, SSL/TLS, SSH tunnel, dynamic parameters) and the new port text.
- **Visual builder app.** The query shows Mode, a **Code** editor with an open-in-tab icon, and
  SQL Parameters. With dynamic parameters on, it also shows **Host** and **Database**.
- **Autocomplete.** Query fields are CodeMirror. Autocomplete can replace a trailing identifier
  (`AS n` became `AS globals.environment`), so press Escape after typing and end SQL with `)` or
  a literal. The SQL Parameters key and value are CodeMirror too: check what landed with
  `[...document.querySelectorAll('.cm-content')].map(e => e.innerText)`.
- **Preview race.** **Preview** right after an edit can run the unsaved options. Click outside the
  field, wait for the save, then preview again before calling a result wrong.
- **`validate-options`.** The V2 form sends one `validate-options` request per keystroke. That's
  normal, not a loop.
- **Shared tab.** If the user is clicking in the same browser tab, stop clicking and verify
  through the API or the DB.

## 7. Hand-off

Report the files and registration points, the test matrix with pass, fail or skipped, and the
local setup left running (containers, `ALTER SYSTEM` changes, extra databases), with how to undo
it. List the inherited limits (the `self_signed` CA behaviour, runtime SSRF) so nobody takes them
for regressions. Commit with the `commit` skill: `plugins/packages/<kind>/` (not `dist/`),
`plugins/package.json`, `plugins/package-lock.json`, the registration files and the spec.
