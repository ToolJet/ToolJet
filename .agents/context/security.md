# Security standards

Security rules for server, frontend, plugins, migrations, deployment files and CI. Match your change
against the table and read only those sections. Reviewers prove the same sections on the diff
(Security lens of the `review-pr` skill).

For every check you add or change, in any section:

- **Same value.** The check reads the same field, of the same type, parsed the same way, as the code
  that acts on it, libraries included: the string `'false'` is truthy, an array turns into a string.
  Nothing may change the value between the check and its use.
- **Skips.** List each condition that skips the check. A condition the caller can set is a bypass.
- **Too strict.** Name the valid setups it now refuses, per edition. Breaking one is a bug too.

| The diff touches | Section |
| --- | --- |
| A route, guard, ability, query by an id, or migration that writes permissions | 1. Access |
| A decision that reads a client value, or an inbound webhook | 2. Server decides |
| An outbound request, or any part of a URL, host or redirect | 3. Outbound requests |
| Text that something else parses: SQL, shell, template, path, code | 4. Interpreters |
| A driver, SDK or TLS client, its options, a file, an upload, or a child process | 5. Clients and files |
| An error, log, response, cache, stored record or URL that can carry private data | 6. Secrets out |
| An env var, default, sample or deployment file, CI workflow, or operational route | 7. Defaults |
| Login, signup, SSO, sessions, tokens, invitations, reset links | 8. Identity |
| A socket, stream, subscription or job that outlives one request | 9. Long-lived work |
| HTML, links, frames, messages, or expressions rendered in the browser | 10. Browser |
| A security fix of any kind | 11. Complete fix |

## 1. Access

**Holds:** The server checks that the caller may do this action on this exact record, in this workspace.

**Prove it:**

- A new route carries the guard and CASL ability its sibling routes carry (`server/AGENTS.md`
  Authorization).
- List every id in the path, query and body, including nested and array ids. Each one is resolved
  with a workspace scope, and its parent is checked too (the version belongs to the app, the
  component to the page). Checking one id does not cover the others.
- A batch, import or archive checks every item and every kind of resource it creates, not the first.
- The permission matches the effect. View access never reaches a write, and creating a resource
  through a side door (import, clone, template) needs the same permission as creating it directly.
- List, count, search and lookup queries filter by workspace and by what this caller may see.
- Sessions and tokens with a narrow scope (app, embed, API) are refused outside it, including on list
  routes, and cannot be exchanged for a wider or longer session. Anonymous callers get only the
  released version of a public app.
- Writes set named fields. Spreading a request body lets the caller move or re-own a record.
- Migrations, backfills and default roles give no group access that the product did not promise it.

## 2. Server decides

**Holds:** A client value is a request, never a fact.

**Prove it:**

- For each rule enforced in the frontend (hidden field, disabled button, encrypted flag, role,
  type), find the server code that enforces it again. Read that rule from the stored record, manifest
  or schema.
- Follow the request with the field missing, of another type, and belonging to someone else.
- An inbound webhook proves its sender by a signature over the raw body, checked against the header it
  sent. What it changes is read back from the provider or our own records.
- Values computed in the browser and sent back (resolved query options, totals, identity) are
  compared with the saved definition, or limited to the parts a user is meant to supply.

## 3. Outbound requests

**Holds:** Whoever controls part of an address cannot choose where the server connects or who gets
the credentials.

**Prove it:**

- Treat every part as hostile: full URL, host, subdomain, port, path, proxy, endpoint override,
  discovery document, webhook. A value placed inside a host or path cannot contain characters that
  end that part (`/`, `@`, `?`, `#`, `\`, `//`, `..`). Compare the host of the parsed final URL, not
  the string.
- The address check runs on every path that connects: run, test, refresh, preview, background job.
  It covers the address actually connected to, each redirect, and IPv6 and alternate number forms.
- Non-HTTP clients count: databases, RPC, SSH, mail, queues.
- Each connector (`plugins/packages/`, `marketplace/plugins/`) checks every address it connects to, in
  its own code. The server also checks options it knows by name, but it cannot know each connector's
  option names, so that check is an extra and not the proof. Recipe: Outbound addresses in
  `.agents/skills/create-plugin/references/backend.md`.
- Credentials, cookies and custom headers are dropped when the host changes. Response headers from
  the other side are filtered before they reach our users.
- ToolJet's own credentials (managed OAuth secrets, cloud roles) go only to hosts fixed in code, or
  where the operator allowed it. The request never names which server value to read.
- Self-hosted installs reach private hosts on purpose. State the behaviour per edition
  (`server/src/modules/ssrf/AGENTS.md`) and who can change it; a user of the product must not be
  able to.

## 4. Interpreters

**Holds:** Data never becomes code.

**Prove it:**

- Values are bound as parameters. Names that cannot be bound (schema, table, column) are quoted by
  the dialect's own function and checked against the real schema. Operators, directions, types and
  functions come from a fixed list. Limits are parsed as numbers.
- Follow structured input too: a GUI builder, filter object or import file that ends up in a string
  is the same risk as raw text. Hand-written escaping is a finding.
- On the server, `eval`, `new Function`, dynamic `import` and shell strings never receive stored or
  fetched data outside the sandbox. In the browser, only code the app's author wrote reaches
  `new Function`; query data never does.
- Expressions are resolved once, from the author's definition. Resolving the result again, or
  resolving a whole object that contains query data, runs the data.
- Code users are meant to run executes in the sandbox with limits. If the sandbox is missing, the
  code does not run. Installing or building a user's package also runs code.

## 5. Clients and files

**Holds:** Users choose connection details, not client behaviour.

**Prove it:**

- User-supplied options pass through an allow-list per client. Spreading them, or a raw connection
  string, into a driver exposes options that read local files, load code, or turn off checks.
- TLS certificates are verified by default. Turning that off is an explicit, labelled choice, and an
  unset or unknown value means verify.
- A path is resolved with links followed, then checked to be inside its permitted folder.
- Uploads are identified by their decoded content, limited in size after decoding, and served with the
  type we detected and `nosniff`.
- Templates, expressions and child processes see only the values meant for them, never the whole
  process environment.

## 6. Secrets out

**Holds:** A secret leaves the server only for the service it belongs to.

**Prove it:**

- Follow the failure path, not only the success path. HTTP and SDK error objects hold the request:
  headers, body, config, tokens. Build errors from chosen fields; never spread, serialize or log the
  object.
- Check each place the value can land: response, query metadata, logs, audit and history rows,
  exports, traces, URLs, browser console and storage, test fixtures, the PR description.
- Responses are built from an allow-list. For a stored secret return only whether it is set,
  unless a guarded endpoint exists to reveal it. The same holds for schemas and for debug or preview
  output.
- Redaction compares names without case or separators and walks nested values, but it is a backup:
  a deny-list misses the next name.
- A cached response is keyed by everything its content depends on, the caller's access included.
- New secret fields are encrypted at rest from the server's own definition of the field, and
  existing rows are handled in the same release.
- Public routes return nothing that grants access or identifies another customer, and their failure
  path is checked as well.

## 7. Defaults

**Holds:** A missing or copied setting leaves the system closed.

**Prove it:**

- Read the code with the variable unset, empty, and set to its sample value. Authentication refuses
  in all three.
- No working credential ships in anything we publish. Samples are obviously invalid, or generated at
  install. A real one that was committed is revoked, not only deleted. Only the owner can
  read a file that holds secrets.
- Operational routes (monitoring, admin tools, debug, setup) need a login or a private port.
- External code (plugins, packages, scripts) is pinned and its integrity checked.
- CI jobs with secrets do not run code from forks. Branch names, titles and other PR text reach a
  shell as quoted environment variables, never through `${{ }}` inside the script.

## 8. Identity

**Holds:** Only the right person gets the session, once, for a limited time, in the intended workspace.

**Prove it:**

- SSO binds the response to the browser and the request that started it (state, nonce, request id),
  checks issuer, audience and signature, and refuses a response used before.
- An account is linked only by an identity the provider verified, within the scope of the
  configuration that was used, and without changing its other credentials.
- Links and codes are random, single use, expire, and stop working once replaced. Follow every flow
  that issues one.
- An empty credential is refused before the provider is asked.
- Login, signup, reset and code checks have attempt limits per account and per source.
- Every place that validates a session uses the same check and the same fields. Logout, password
  change, archive and removal end access everywhere.
- Secrets and tokens are compared in constant time.
- Per-request state is never kept on a shared service instance.
- Cookie `SameSite`, CORS and embed changes are read together: no untrusted site can send
  credentialed requests.

## 9. Long-lived work

**Holds:** Access is checked when work starts and still holds while it runs.

**Prove it:**

- A connection is authenticated and its origin checked, then each room, topic or document is
  authorized separately. Being signed in is not enough.
- Messages go only to people who may see that resource. A send to all clients is a finding.
- An open connection or queued job checks again, on a timer or before it acts, both that the session
  is live and that the user still has access.

## 10. Browser

**Holds:** Content from a user, a query or another window cannot run code or move the user elsewhere.

**Prove it:**

- HTML goes through DOMPurify or an existing helper built on it, at the point of rendering. Check
  every renderer of the same content, and what the sanitizer still lets through (styles, forms, frames).
- Every link, image, frame and "open" action accepts only listed URL schemes, checked after the URL
  is parsed. Check each place that opens a URL.
- Redirect targets are paths on this origin: parse against the origin and compare. Watch `//`, `\`
  and encoded forms.
- `postMessage` names its target origin, and the receiver checks `origin` and `source`. Tokens do not
  travel through channels another site can read.
- Frames that show user or third-party code are sandboxed. Changes to CSP, frame or embed policy say
  who can now frame or run what.

## 11. Complete fix

**Holds:** The weakness is gone everywhere it exists, in the version people run.

**Prove it:**

- Name the root cause, then search for it, not for the file in the report. List the siblings: other
  connectors, other widgets, test versus run, create versus update versus import or sync, edition
  overrides, unused copies. Each is fixed here or reported privately to the maintainers or the person
  who asked for the review. Never name an unfixed sibling in a public PR, commit or comment.
- Prefer one check that all paths go through. If each caller must remember the check, look for the
  caller that forgot.
- A check that is commented out, behind a flag, or logs without refusing is not a fix.
- Existing data: bad data already stored is cleaned up, or the copies that remain (audit rows,
  exports, git history) are named so that secrets can be rotated.
- A merge can drop a check without a conflict. After resolving or back-merging, read the merged code
  path again.
- A test fails without the fix, and at least one uses the attacker's input.
- The fix reaches users (Impact lens of `review-pr`, "Reaches the release").
