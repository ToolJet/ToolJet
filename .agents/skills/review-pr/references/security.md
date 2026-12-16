# Security standards

The single source for security rules in this repo. Authors read the matching section before they
write the code; reviewers prove it on the diff. `AGENTS.md` files link here.

## How to use it in a review

1. Match the diff against the triggers below. Read only the sections that match.
2. For each match, trace the value from where it enters (request, saved record, import file, query
   result, another service's response) to where it acts. Open the code on that path, even when it is
   outside the diff.
3. Record the proof in the report. Every triggered section gets one line, as a finding, a Question or
   under "checked and clean": `<section>: <entry file:line> → <check file:line> → <sink file:line>`.
   Sections 7 and 11 cite the lines checked instead.

Not proof: a check in the browser, a comment or PR description, a helper's name, a check that
exists but that this path does not call, a test that mocks the check or the library it depends on. When a path cannot be proved
safe, report a Question with the missing step. Do not mark it clean.

For every check the diff adds or changes, in any section:

- **Same value.** Open the code that uses the value, including the library's own parsing. The check
  must read the same field, parsed the same way, as the code that acts on it.
- **Skips.** List each condition that skips the check. A condition the caller can set is a bypass.
- **Too strict.** Name the valid setups it now refuses, per edition. Breaking one is a finding too.

| The diff touches | Section |
| --- | --- |
| A new or changed route, guard, ability, or query by an id | 1. Access |
| A permission, price, type or identity decision that reads a client value | 2. Server decides |
| An outbound request, or any part of a URL, host or redirect | 3. Outbound requests |
| Text that something else parses: SQL, shell, template, path, code | 4. Interpreters |
| A driver, SDK or TLS client, its options, or a file read | 5. Clients and files |
| An error, log, response, stored record or URL that can carry a secret | 6. Secrets out |
| An env var, default, sample or deployment file, or operational route | 7. Defaults |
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
- Tokens with a narrow scope (app, embed, API) are refused outside it, including on list routes.
- An update writes named fields. Spreading a request body into an update lets the caller move or
  re-own the record.

## 2. Server decides

**Holds:** A client value is a request, never a fact.

**Prove it:**

- For each rule enforced in the frontend (hidden field, disabled button, encrypted flag, role,
  type), find the server code that enforces it again. Read that rule from the stored record, manifest
  or schema.
- Call the endpoint by hand in your head, with the field missing, misspelled, of another type, and
  belonging to someone else. Name what happens each time.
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
- Credentials, cookies and custom headers are dropped when the host changes. Response headers from
  the other side are filtered before they reach our users.
- Ambient credentials (cloud roles, instance identity) are used only where the operator allowed it.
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
  code does not run.

## 5. Clients and files

**Holds:** Users choose connection details, not client behaviour.

**Prove it:**

- User-supplied options pass through an allow-list per client. Spreading them, or a raw connection
  string, into a driver exposes options that read local files, load code, or turn off checks.
- TLS certificates are verified by default. Turning that off is an explicit, labelled choice, and an
  unset or unknown value means verify.
- A path is resolved with links followed, then checked to be inside its permitted folder.
- Templates and expressions resolved on the server see only the values meant for them.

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
  install. A real one that was committed is revoked, not only deleted.
- Operational routes (monitoring, admin tools, debug, setup) need a login or a private port.
- External code (plugins, packages, scripts) is pinned and its integrity checked.

## 8. Identity

**Holds:** Only the right person gets the session, once, for a limited time, in the intended workspace.

**Prove it:**

- SSO binds the response to the browser and the request that started it (state, nonce, request id),
  checks issuer, audience and signature, and refuses a response used before.
- An account is linked only by an identity the provider verified, within the scope of the
  configuration that was used, and without changing its other credentials.
- Links and codes are random, single use, expire, and stop working once replaced. Follow every flow
  that issues one.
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
- Say what happens to an open connection or queued job when its user signs out or loses access.

## 10. Browser

**Holds:** Content from a user, a query or another window cannot run code or move the user elsewhere.

**Prove it:**

- HTML goes through DOMPurify or an existing helper built on it, at the point of rendering. Check every renderer of the same
  content, and what the sanitizer still lets through (styles, forms, frames).
- Every link, image, frame and "open" action accepts only listed URL schemes, checked after the URL
  is parsed. Check each place that opens a URL.
- Redirect targets are paths on this origin: parse against the origin and compare. Watch `//`, `\`
  and encoded forms.
- `postMessage` names its target origin, and the receiver checks `origin` and `source`. Tokens do not
  travel through channels another site can read.
- Frames that show user or third-party code are sandboxed. Changes to CSP, frame or embed policy say
  who can now frame or run what.
- Logout clears user data kept in the browser.

## 11. Complete fix

**Holds:** The weakness is gone everywhere it exists, in the version people run.

**Prove it:**

- Name the root cause, then search for it, not for the file in the report. List the siblings: other
  connectors, other widgets, test versus run, create versus update versus import, edition overrides,
  unused copies. Each is fixed here or reported privately to the person who asked for the review.
  Never name an unfixed sibling in a public PR, commit or comment.
- Prefer one check that all paths go through. If each caller must remember the check, look for the
  caller that forgot.
- A check that is commented out, behind a flag, or logs without refusing is not a fix.
- Existing data and saved apps: is bad data already stored cleaned up, and what stops working?
- A test fails without the fix, and at least one uses the attacker's input.
- The fix reaches users (`lenses.md` Impact, "Reaches the release").
