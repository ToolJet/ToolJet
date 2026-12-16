# Review lenses

Each lens names the repo file that owns the rule. Cite it in the comment ("per
`server/docs/testing.md`, ...") instead of restating the rule. Lenses with no repo file state the
rule here.

Apply every lens to every section. A lens that finds nothing goes in the section's "checked and
clean" list.

## Correctness

Authority: the section's own contract (its tests, the PR description, the intake note's supplied
context), plus `.agents/context/architecture-map.md` "End-to-end flows" and "Expected failure
modes" when the change crosses a boundary.

For every changed path:

- Does it hold for every tenant (workspace), environment, and edition? CE, EE and Cloud run the
  same code with runtime gates (`getTooljetEdition()`, `fetchEdition()`); a change that only works
  when the EE service overrides the CE one is a CE bug.
- Failure path: rollback, partial write, retry, stale cache?
- Concurrency: two builders, two requests, a queue worker and a request at once.
- Migrations: see the Migrations lens.
- Sibling paths: a fix in one place leaves the same bug in its copies. Search for the pattern the PR
  fixes; every remaining match is a finding or a stated follow-up. For security fixes, section 11 of
  `.agents/context/security.md` applies instead.

Phrase as the consequence for a user or operator, then the trace that gets there.

## Tests

Authority: `server/docs/testing.md`, especially:

- "When to delete a test" (mutation heuristic): for each new test, break the implementation it
  claims to cover; if the suite stays green, the test asserts nothing. Put the exact mutation in
  the comment so the author can reproduce it. The branch a file's longest comment describes is
  usually the one nothing tests.
- "Assertions": response shape via `toMatchObject()`, never per-field `toBe` chains. A changed
  response shape with no updated shape assertion is unverified.
- "The behavior matrix" and "Pruning rule": the right set of cases, not the biggest.
- "Test doubles: the boundary rule": mocks only at the boundary. A mocked repository under a
  service test proves nothing about the query.
- "Edition and plan": CE tests verify gating, EE tests verify behavior.

Frontend: `frontend/AGENTS.md` → Testing, and the guide it names (`src/test/README.md`), for Jest
conventions and what belongs in Cypress.

Specs are for concretion, not abstraction: the contract must be readable without opening a helper.
Suggest rewording where the spec hides the detail that makes it pass.

## Typing

Authority: `server/AGENTS.md` "Design principles". No `any`; precise types, or a cast through
`unknown` where unavoidable. An `any` on an entity field forces a cast at every downstream reader,
so name the reader. Response and request shapes belong in DTOs (API contract lens).

## Comments

No repo file; rule as the user applies it. Default to no comment. Deletion beats relocation.

The sweep is exhaustive: list every comment block the diff adds or changes, in code, tests and
submodules, with a verdict each: DELETE, KEEP, or AGENTS.md. A partial pass feels complete and is
not; unflagged blocks go in "checked and clean" so the author sees the sweep was done.

- DELETE (default): narration of what the code does; history ("previously", "the first draft had",
  "was here and is gone"); measurements and anecdotes; rejected alternatives; reviewer narration
  ("the reviewer's point"); restating a test name, function name, or the diff; cross-file pointers
  the reader gets by following the symbol; private paths, customer names, internal ticket links.
- KEEP: one line, fragments allowed, no articles, no hedging, only when the WHY is not deducible
  from the code, the symbol it names, or the test name: a trap, an external constraint, a removal
  condition. Argue against every keep before writing it.
- AGENTS.md: only when not deducible from the code AND a general rule of the module. Phrase it as
  the rule sentence for the doc. If it can only be told as a story about one line, it is DELETE.

Finding shape: empty `suggestion` block for DELETE; the one-line replacement in a `suggestion`
block for KEEP; the rule sentence plus a living-docs finding for AGENTS.md. A block inside another
finding's anchor folds its verdict into that finding's suggestion, not an overlapping thread.

## Design

Authority: `server/AGENTS.md` "Design principles" (A Philosophy of Software Design and Grokking
Simplicity, pragmatically). Look for:

- Calculations tangled with I/O: pure logic that could be a module-level function above the class,
  tested without a database.
- Shallow pass-through layers: a service method that only forwards to a repository method.
- Complexity pushed to callers: every caller re-deriving the same field list or guard.
- General-purpose and special-purpose code in one function.

Practical refactors only, with the shape shown. Never speculative ("this might need...").

## Conventions

Authority: the closest `AGENTS.md` to the changed file, then `server/AGENTS.md` or
`frontend/AGENTS.md`, then root `AGENTS.md`. Checks:

- Living-docs rule (root `AGENTS.md` "Context file layout", `server/AGENTS.md` "Module context
  files"): a new service, changed invariant, renamed concept, or new gotcha with no `AGENTS.md`
  update in the same PR. A module with no `AGENTS.md` gets one from
  `server/docs/agents-module-template.md`.
- Glossary (`UBIQUITOUS_LANGUAGE.md`, `server/AGENTS.md` "Language"): Workspace not Organization in
  user-facing text, Component not Widget, never `ds` for `data_source`. New domain terms update the
  glossary in the same PR.
- Edition split (root `AGENTS.md` "Editions & submodules"): CE code never imports `@ee/` or
  `@cloud/`; EE services extend CE and call `super()`; edition-gated CE stubs return 501 or 403.
- Frontend (`frontend/AGENTS.md` "Review gotchas"): hardcoded colors, missing `tw-` prefix, new
  `react-bootstrap` imports, class components, debug leftovers, missing `key`, missing `shallow` in
  `useStore` selectors, direct DOM manipulation.
- Widget config sync (`server/AGENTS.md` "Widget config sync", `frontend/AGENTS.md` "Widget
  config"): a widget config change without the server-side sync.
- Maps (`.agents/context/product-map.md`, `.agents/context/architecture-map.md`): a new public
  capability, role, integration, or data store with no map update.

## API contract

Authority: `.agents/skills/api-design/SKILL.md`. Only when the PR touches
`server/src/modules/**/controller*.ts`, a `dto/` directory, or `server/src/modules/external-apis/`
(or their `server/ee/` equivalents). Its checklist is the finding list: raw entity in a response,
anonymous inline object, `decamelizeKeys` on output, untyped `@Query()` or `@Body()`, duplicated
DTO, missing `ClassSerializerInterceptor`, missing `toMatchObject` shape test, dropped field with no
consumer grep across `frontend/src` and `frontend/ee`. Anything under `external-apis/` is the public
contract; a removed field needs a deprecation path.

## Migrations

Authority: `server/AGENTS.md` Migrations (writing rules) and `server/docs/MIGRATION_FLOW.md` (how phases run).
Only when `server/migrations/**` or `server/src/migration-helpers/**` is touched. The authoring spec and the CI lock
probe catch the mechanical cases; this lens covers what they cannot judge.

- **Same-release cleanup.** A cleanup migration for something the code in this same release still reads breaks
  the release still serving and blocks rollback; it belongs a release later.
- **Reads during the data phase.** Code in this PR serves while data migrations run and after they fail. A new read
  that assumes rows the data phase fills (a new non-null column, a moved value) returns wrong data until then; it must read both
  shapes.
- **Rollback.** The previous image must run on the database after the schema phase, and after a failed data phase.
- **Entities.** A schema change matched by its entity; an entity field no released code can read yet is fine.
- **Write pause** (`server/AGENTS.md` Migrations, locks while writes are paused). The data phase length is the write
  outage, and allowlisted flows (sign-in, query runs, workflow runs) must never wait on it. Findings:
  - a foreign key referencing `users`, `organizations` or `apps`, an index build or a trigger on a big or allowlisted
    table in `up()` instead of `beforeCommit()` or cleanup;
  - a row update in `up()` on a table sign-in, sessions or workflow runs write;
  - unbounded work on a growing table with no timing number in the PR;
  - a conversion that throws on one malformed row (JSON cast in SQL, unchecked null) and so fails the whole data phase.

Phrase as what an upgrading instance sees: the phase, the lock or the read, and who is stalled or misread.

## Impact and evidence

- **Honest verdicts** (create-pr's Impact rules). A 🟢 Merge on a change that overwrites or deletes
  data, breaks a public contract after revert, or triggers a release or external side effect is a
  finding; so is a 🟢 Regression when existing setups change unasked.
- **Settings.** An env var or setting the diff adds, changes or removes that is missing from the
  Configuration table is a finding.
- **Stated Reach vs the diff:** editions, tenants, modules, contract consumers, existing saved apps.
- **Reaches the release.** A fix whose base is not `main` needs a named way there: a forward-port, a
  back-merge, or for a `release/*` branch its open PR into `main`. A fix for `main` says which
  maintained release lines also need it. Merged into a branch is not shipped: check with
  `git merge-base --is-ancestor <commit> <branch or tag>`, or search the target for the change when it
  was squashed or cherry-picked.
- **Irreversible PR with no Rollback plan or no Evidence section** (before → after proof) is a
  finding.
- **Runtime change whose only evidence is "it should work"** is unverified. Ask for the test run or
  screenshot.

## Security

Authority: `.agents/context/security.md`. Match its table against every diff, small ones included,
and judge by what the code does, not by the PR title: a connector option, a widget link and an error
message are security changes too. For each section that matches:

1. Trace the value from where it enters (request, saved record, import file, query result, another
   service's response) to where it acts. Open the code on that path, even outside the diff.
2. Record one line in the report, as a finding, a Question or under "checked and clean":
   `<section>: <entry file:line> → <check file:line> → <sink file:line>`. Sections 7 and 11 cite the
   lines checked instead.

Not proof: a check in the browser, a comment or PR description, a helper's name, a check this path
does not call, a test that mocks the check or the library it depends on. When a path cannot be proved
safe, report a Question with the missing step.

Also root `AGENTS.md` "Public/private boundary": private paths or private source quoted in public
files or public comments, and public text that explains an unreleased security fix.

Security findings are Blocker by default. State the exploit path (who, with what access, sends what,
gets what), not a generic warning. If that path needs access the attacker would not have, or only
adds depth to a check that already holds, lower the severity and say why.

## Severity

Every finding carries one. It orders the report, sets line 1 on the large tier, and decides what
goes up if the user later asks to post. Closed set:

| Severity | Meaning |
|---|---|
| Blocker | Wrong result, data loss, security hole, or a broken contract for some tenant, environment, or edition. Must be fixed before merge. |
| High | Correct today but a change the next reader or next PR will break, or a test that proves nothing about a critical path. |
| Medium | Convention, design, or living-docs gap with a clear fix. |
| Nit | Wording, naming, one-line comment trims. |
| Question | Cannot tell from the diff and the intake note whether it is intended. |

Small and medium tiers report everything worth a thread and omit the tag in the comment body.
Large tier keeps Blocker and High in the section files and moves the rest to `handoff.md`; if
posting is requested, only those two go up.
