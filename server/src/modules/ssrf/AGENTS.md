# ssrf module

Owns the outbound requests (SSRF) settings exposed on Settings -> Security -> Outbound requests (the user-facing name; code, setting keys and the API keep `ssrf`), and the in-process runtime config the SSRF checks read. Super Admin only, no licence gate.

## Domain terms

- **SSRF allowlist** — hostnames, IPs and CIDR ranges that bypass SSRF checks (see `/UBIQUITOUS_LANGUAGE.md`).
- **SSRF runtime config** — the in-process object `globalThis.__TOOLJET_SSRF_RUNTIME_CONFIG__` (`{ enabled, allowedHostnames: Set, allowedRanges: net.BlockList }`).

## Key files

| File | Role |
|---|---|
| `module.ts` | Registers the API and the publisher. AppModule leaves it out when `IS_GET_CONTEXT` |
| `controller.ts` | `GET`/`PUT /api/instance-settings/ssrf`, `POST /api/instance-settings/ssrf/dismiss-notice` (path kept from before the split). CE stub: 404 |
| `service.ts` | CE stub. EE (`ee/ssrf/service.ts`) validates and saves the toggle and allowlist |
| `runtime-config.service.ts` | CE stub: no-op `refresh()`. EE publishes the runtime config |
| `util.service.ts` | Writes the SSRF rows of `instance_settings` |
| `constants/index.ts` | Feature keys `GET` / `UPDATE`, setting keys `SSRF_SETTINGS`, allowlist cap |
| `outbound-guard.ts` | Connection guard: checks the real address of every connection that plugin code opens |
| `outbound-hosts.ts` | `hostsToCheck`: the hosts the saved options name, for the early check before a query |
| `/server/src/helpers/ssrf-allowlist.helper.ts` | Parses and validates allowlist entries |
| `/server/src/helpers/ssrf-protection.helper.ts` | Server-side SSRF check; exports `SSRF_RUNTIME_CONFIG_KEY` |

## Storage

The settings are rows in `instance_settings` (`type: system`), seeded by a migration in the schema phase, so the rows exist before boot. This module reads them through the instance-settings module's util service and writes them with its own util service; the instance-settings module itself has no SSRF code.

## Edition split

- EE override: `server/ee/ssrf/` publishes the runtime config on boot and refreshes it every 30 s from the `SSRF_PROTECTION_ENABLED` and `SSRF_ALLOWED_ADDRESSES` rows.
- CE and Cloud never publish the runtime key. CE keeps its env-var behaviour (`SSRF_PROTECTION_ENABLED`, `SSRF_DNS_RESOLUTION_CHECK`, `SSRF_BLOCKED_SCHEMES`). Cloud ignores those env vars: protection is always on, with the DNS check, the fixed blocked-scheme list and private ranges (10/8, 172.16/12, 192.168/16) blocked in every SSRF check. The SSRF endpoints return 404 on both.

## Outbound connections of data source plugins

Two layers. The guard is the protection; the host check gives a clear error early and covers what the guard cannot see.

- **Connection guard** (`outbound-guard.ts`). `PluginsServiceSelector.getService()` wraps every plugin with `guardPlugin`, which runs each plugin method inside an `AsyncLocalStorage` context. `net.Socket.prototype.connect` is patched once: when that context is present it checks the address the socket connects to (an IP directly, a name through a wrapped `lookup`, so after DNS) with `connectionBlockReason`, the same switch, allowlist and edition policy as `validateUrlForSSRF`. A blocked connection fails with code `SSRF_BLOCKED`. Connections opened outside plugin code (PostgreSQL, Redis, PostgREST, ToolJet Database) carry no context and are untouched.
- **Let through by the guard:** built-in database kinds under the EE runtime config (as in the host check); the proxy of `TOOLJET_HTTP_PROXY`; a loopback port that plugin code is listening on (the local end of an SSH tunnel); the AWS credential addresses (EC2 metadata, ECS task, EKS Pod Identity), only for a built-in plugin set to use the role of the server: `s3`, `dynamodb`, `amazonses` with a credentials setting other than access keys, and `restapi` with the credential provider chain. Never for a marketplace plugin.
- **Connection pools.** A connection is checked when it opens, not each time it is used, so plugin code gets pools of its own: `http.Agent.prototype.getName` gains a suffix and `fetch` gets a dispatcher per pool key (`poolKey`: the plugin, plus whether it may use the role of the server). A plugin is never handed an idle connection that the server, or a plugin with other rights, opened. The `fetch` part reads an internal key of Node's HTTP client (`undici.globalDispatcher.1`); if a Node upgrade moves it, the guard logs a warning at boot and the `fetch` pools are shared again. Plugin `fetch` clients are plain `Agent`s, so a custom dispatcher set for the server does not apply to plugin code.
- **Not seen by the guard:** a driver with native code (it opens connections outside Node), UDP, and child processes. A new driver with native code must keep its address in `host`, or add its option to `outbound-hosts.ts`.
- **Host check** (`outbound-hosts.ts`). `hostsToCheck(source, options, queryHost)` is pure and returns the hosts to check; `DataSourcesUtilService.validateSourceOptionsForSSRF` passes each to `assertHostAllowed`. Behind an SSH tunnel (the six built-in kinds that have one) only `ssh_host` is returned; `host` is returned in every connection mode; `endpoint_enabled` skips `endpoint` for S3 only; a `+srv` host is skipped. `assertHostAllowed` refuses only what it knows is not allowed: a blocked address, a name that resolves to one, a scheme that is not for the web, a Unix socket URL (the guard does not check socket paths). What it cannot read or resolve (a list of hosts with one unknown, a socket path, a name only the proxy resolves) passes, and the guard decides at connect time.
- `SSRF_OUTBOUND_GUARD=off` leaves the socket patch out (the host check stays). For an incident, not for normal use.
- Background work that starts inside a plugin call inherits the context. If a library batches its own network calls on a timer first set there (telemetry, say), those calls are checked as plugin code.

## Invariants & gotchas

- Runtime key name is identical in three copies: `plugins/packages/common/lib/ssrf-protection.ts`, `marketplace/plugins/common/lib/ssrf-protection.ts`, `server/src/helpers/ssrf-protection.helper.ts`. Change all or none.
- The plugins and marketplace copies are byte-identical; a test in each suite fails if they drift. Without the runtime key both follow the server helper: Cloud always on; EE opt-in via `SSRF_PROTECTION_ENABLED=true`; CE on unless `SSRF_PROTECTION_ENABLED=false`, blocking loopback and metadata but not RFC1918, with `localhost` allowed and unresolvable names failing open.
- The SAML `picture` attribute download (`ee/auth/oauth/util-services/saml.service.ts`) runs the same check, follows no redirects, and keeps only an `image/*` response within the 2 MB avatar limit.
- The workflow Human step notification webhook (`ee/workflows/services/workflow-executions.service.ts`, `dispatchApprovalNotification`) checks the URL after `{{ }}` resolution and every redirect hop (up to 10, as connectors do), and follows redirects normally when protection is off; a block is logged on the run as a failed notification.
- Not loaded in the migration app context (`IS_GET_CONTEXT`): AppModule skips the module, and `module.ts` also drops the publisher there. Its boot read of `instance_settings` would otherwise wait on the migration transaction's own lock, and `db:reset` / fresh installs hang.
- When the key is present, env vars are ignored: DNS resolution check always on, fixed blocked-scheme list, private ranges (10/8, 172.16/12, 192.168/16) blocked, no `localhost` exemption.
- An allowlist match skips every check, including the SSRF-safe `lookup` hook.
- Allowlisted addresses are reachable by anyone who can run a query, including through public apps; the settings UI says so.
- Fail closed: before the first successful read the publisher sets `{ enabled: true, empty allowlist }`. A change takes up to 30 s to apply.
- Allowlist: max 200 entries, trimmed and lowercased, CIDR `/0` rejected.
- Rows are `type: system`, seeded by a migration in the schema phase, so the rows exist before boot; the SSRF keys must not be added to `BASIC_PLAN_SETTINGS` (no licence gate).
- The migration (in `migrations/schema/`, so it runs before boot in async upgrades) seeds the toggle by install type: a new installation (no workspace yet) gets it unset; an existing setup gets an explicit value matching its old behaviour (`'false'`, or `'true'` if it had `SSRF_PROTECTION_ENABLED=true`), so upgrading never flips it, and its dashboard notice is stored as already dismissed (the notice is for new installations only). `isSSRFProtectionEnabledSetting` (`ssrf-allowlist.helper.ts`) decides it for both the publisher and the settings API: an explicit `'true'`/`'false'` wins; unset means off in dev mode (`NODE_ENV=development`, set by `npm run start:dev`) and on everywhere else.
- Test connection and every query run the host check for every data source kind; under the EE runtime config the built-in database drivers (`DATABASE_KINDS` in `outbound-hosts.ts`) skip it and the guard.

## Related modules

- `instance-settings` — owns the table; this module only reads through its util service.
- `data-sources` — test connection and query execution call the SSRF check.
- `plugins/packages/common` — shared SSRF helper used by connectors.
