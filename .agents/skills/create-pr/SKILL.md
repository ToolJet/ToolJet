---
name: create-pr
description: >-
  Pushes the ToolJet root repo and its submodules, creates or updates the submodule PRs
  (ee-server, ee-frontend), then creates or updates the main PR with a generated description.
  Use when the user asks to create, open, make, submit, or update a PR or pull request in ToolJet.
---

User input: `$ARGUMENTS` — `--demo [<recording path or URL>]` anywhere opts in to the Demo section; strip it first. Then empty: detect the base (Step 1); otherwise the rest is the **base branch**.

Requires `gh`, authenticated for ToolJet and the submodule repos.

**Shell:** Bash runs in zsh via `eval`; `for` loops fail with `git: command not found`. **Never use loops** — inline per-repo commands.

## Phase 1 — Analysis

### Step 1: Base branch

First match wins:
1. **The user input**, if given.
2. **An existing PR for this branch:** keep its base (`gh pr view --json baseRefName`).
3. **A stack:** the branch below it (`gh stack view`), or a base the user named earlier in the conversation.
4. **The remote's default branch (`main`).** Ask the remote; local `origin/HEAD` goes stale:

```bash
git ls-remote --symref origin HEAD | awk '/^ref:/ {sub("refs/heads/","",$2); print $2}'
```

If these disagree, or the work belongs on a release line (e.g. an `lts-*` backport), ask the user.

### Step 2: Commits and diff

One Bash call:
```bash
ROOT=$(git rev-parse --show-toplevel)
BRANCH=$(git -C "$ROOT" rev-parse --abbrev-ref HEAD)
BASE="<detected base>"
echo "=== COMMITS ==="
git -C "$ROOT" log --oneline --no-merges "origin/${BASE}..HEAD"
echo "=== DIFF STAT ==="
git -C "$ROOT" diff --stat "origin/${BASE}..HEAD"
echo "=== SUBMODULE CHANGES ==="
git -C "$ROOT" diff "origin/${BASE}..HEAD" -- server/ee frontend/ee
echo "=== CROSS-REPO STATUS ==="
git -C "$ROOT" status --short
git -C "$ROOT/server/ee" status --short
git -C "$ROOT/frontend/ee" status --short
```

No commits ahead → say "No commits ahead of `<base>` — nothing to create." and **stop**. For detail, `git diff origin/<base>..HEAD -- <path>`.

### Step 3: Submodules

For each submodule with pointer changes:
```bash
echo "BRANCH=$(git -C "$ROOT/server/ee" rev-parse --abbrev-ref HEAD 2>/dev/null)"
git -C "$ROOT/server/ee" log --oneline -5 2>/dev/null
echo "BRANCH=$(git -C "$ROOT/frontend/ee" rev-parse --abbrev-ref HEAD 2>/dev/null)"
git -C "$ROOT/frontend/ee" log --oneline -5 2>/dev/null
```

Detached HEAD → no branch to open a PR from; note it and skip its PR.

### Step 4: Existing PRs

One Bash call:
```bash
BRANCH=$(git -C "$ROOT" rev-parse --abbrev-ref HEAD)
echo "=== MAIN REPO ==="
gh pr list --repo ToolJet/ToolJet --head "$BRANCH" --json url,title,state,number 2>/dev/null
echo "=== SERVER_EE ==="
gh pr list --repo ToolJet/ee-server --head "$BRANCH" --json url,title,state,number 2>/dev/null
echo "=== FRONTEND_EE ==="
gh pr list --repo ToolJet/ee-frontend --head "$BRANCH" --json url,title,state,number 2>/dev/null
```

### Step 5: PR content

**Title:**
- Prefix in title case: `Feature:`, `Fix:`, `Chore:`, `Refactor:`, `Docs:`, `Test:`, `Perf:`, `CI:` — hint from the branch name (`feature/` → Feature, `fix/` → Fix, `chore/` → Chore, …)
- Rest in sentence case; under 72 chars total

**Writing style:**
- Explain to a teammate, not a spec
- "What this does" = 1-2 sentence why; "Changes" = concrete what, no overlap
- No file paths, function or class names unless they ARE the change
- No per-line prefixes (fix:/feat:) — the title has the category
- Change bullets: past tense, max 5, about 20 words each and never past 25 — the headline of the change, not its explanation. Group related items into one bullet rather than adding more
- Detail that doesn't fit is cut, not moved into sub-bullets: how it works → Architecture, scope or caveats → Impact, numbers → Evidence, the rest → the diff
- **Break up anything verbose:** a paragraph past 2-3 lines gets split — one idea per line. Still long after splitting → cut it
- Before posting, reread Changes: any bullet that wraps on a wide screen or needs a sub-bullet is too long
- Test steps: action-first, short. "Configure filesystem data source", not "Configure a gRPC data source with 'Import protos from filesystem' mode pointing at a directory with `.proto` files"
- Only evidence actually produced; never an empty or placeholder section
- Blank line between block elements (paragraphs, labelled lines, lists, code) — GitHub joins consecutive lines into one paragraph
- No GitHub alert boxes (`> [!TIP]` etc.) for routine notes

**Impact** (always): a folded `<details>` at the end of Changes; the summary line tells the reviewer how hard to look without opening it.
- Summary line: `🟢 Safe` or `🔴 Needs care`, then a few words of why, e.g. `🔴 Needs care · workflows using URL packages stop running`. The verdict is the worse of the two folds inside.
- Every fold stays closed, 🔴 included: never `<details open>`. The summary line carries the verdict and the reason.
- A fold inside a fold goes in a `<blockquote>`, with a `<br>` before it, so the level shows and the lines get room.
- Docs, tooling or CI only → `🟢 Safe · docs only`, no inner folds.
- Security fix → one generic line per fold, no exploit or check detail (rule 10).
- Blank line after every `</summary>` and before every `</details>`, or the bullets don't render.
- **Regression** — will an existing user or operator notice? 🔴 when an existing setup (role, edition, saved app, data, config) behaves differently, gets slower or must adapt without opting in, even if intended. Bug fixes restoring intended behaviour, copy changes, perf wins, opt-in or default-off features → 🟢. Bullets: **Who could notice** (roles, editions, existing apps or data) · **What could break** · **How we checked** · **If it does break** (what the user sees, the fix forward). On 🟢, keep only the bullets that say something.
- **Merge** — can a plain revert undo it? Decide by naming the leftover: what would still be changed after a revert? 🔴 only with one: a migration that overwrites or deletes existing values, a public API or contract change that breaks clients after the revert (removed or renamed field, new required input), a release or external side effect, deleted data or external resources. No concrete leftover → 🟢; additive schema (new table, nullable column, index, backfill into a new column) is 🟢, named in Reach. Behaviour changes a revert undoes (stricter validation, new errors, refused requests or runs) are 🟢 here and belong in Regression. Requests refused while live are history, not a leftover. Bullets: **Reach** (editions CE/EE/Cloud, tenants, modules, contract consumers, existing saved apps) · **Can't undo** and **Rollback** (🔴 only: what a revert leaves behind, the recovery plan) · **Not included** (optional: deliberate omissions or surprising decisions).

**Stack** (optional, feature PRs only): when the PR lands a feature branch built from stacked layer PRs, a folded `<details>` right after Impact, so the final PR traces back to each layer.
- Summary line: `📚 <b>Stack:</b> <n> layers, each merged from its own PR`.
- Table `Change (in stack order) | PR | Sub-issue`, one row per layer in stack order. In the main PR, one PR column per repo.
- Describe each layer in plain words. No slice codes like `s5`.
- Leave Sub-issue blank for layers without one.
- End with `Each layer was reviewed and verified in its own PR; this PR is their sum plus <trunk>.`

**Sources:** under the summary, no emoji. One item → one line, `**Issue:** Closes #123` (or `**PRD:** …`); two or more → `**Sources:**` with one bullet per item; none → drop it:
- **Issue:** `Closes #123` when fully resolved (any base), `Relates to #123` when partly. Private-tracker issues (e.g. from `kickoff`) need the full reference `ToolJet/tj-ee#123` — reference only, never the issue title or body, in a public PR. GitHub only links the PR to the issue when the base is the default branch; for a stacked or release-line PR, tell the user the link must be added by hand (issue → *Development* → gear → pick the repo and PR). There is no API for it.
- **PRD and design:** `PRD: [title](url)`, `Design: [title](url)`, when those links (ClickUp, Figma, a GitHub spec issue) are in the conversation.
- **Sub-issues:** `Sub-issues: #124, #125` — numbers only (GitHub renders titles). Multiple parents: one bullet each, `Sub-issues (#123): #124, #125`. More than ~6 → wrap in `<details>`.

**Submodules:** one line right after Sources, `**Submodules:** [ee-server #123](url) · [ee-frontend #124](url)`. When Sources is a single line, end it with `\` so the two render as separate lines. Omit unchanged submodules, and the line when neither changed. Emoji go on `##` headings only, never on these meta lines.

**Related:** for a feature spanning repos outside ToolJet's three, one more line `**Related:** [<repo> #<n>](<url>) · …` listing the sibling PRs. Each sibling links back to this one. A parent issue stays `Relates to` until its last PR merges; `Closes` goes on the PR that finishes it.

**Conditional sections — only when they apply:**
- **Architecture:** when the change has a shape worth seeing (new entities, permission models, flows, a cross-file refactor). Smallest view that makes the point, next to the sentence it supports; pick one or two:
  - Mermaid for steps or order: interactions, flows, lifecycles, entity models (`sequenceDiagram`, `flowchart`, `erDiagram`);
  - ASCII call/component/shallow file tree, only for a real hierarchy — bare names, a file path at most, no notes (longer notes go in a Mermaid node or the prose, not after an arrow);
  - a `diff` over the table, entity or type when the data shape changes;
  - pseudocode for business logic.

  Mermaid on GitHub cuts a long line and shrinks a wide diagram. So: `flowchart LR`, boxes not diamonds, each line in a box ≤14 characters (`<br/>` for more lines), about 8 boxes at most, the detail in a table below. More boxes needed → `flowchart TD` inside a folded `<details>`.

  Skip for small fixes, config or copy changes.
- **Configuration:** when the PR adds, changes or removes an env var or other setting. Table: Variable, Status (New / Changed / Removed), Default, Effect, Who must act (`Nobody` when the default is safe). Many settings of one family → one row with the count, and point to where they are listed.
- **API Reference:** when HTTP endpoints are added or changed. Table: Method, Route, Permission, Request, Response.
- **Evidence:** when runtime behaviour changes; a folded `<details>` at the end of How to test (folded and blank lines as Impact). Proof as before → after:
  - a screenshot for visual changes (Playwright MCP when a dev server is running);
  - otherwise the failing → passing test, or command output;
  - for `kickoff` slices, link the verifier's report comment.

  Images and videos are opt-in because they cost tokens. Use the captures listed in the verifier's report when the plan's *Evidence* decision asked for them. With no earlier answer and a UI change in the diff, ask once before Step 5: "Add screenshots or a short recording to the PR?" Add them only on yes. Upload with `gh pr edit <n> --body-file body.md --attach <file>` (gh 2.102+).

  Skip for docs, tooling, config or CI-only changes.
- **Demo:** only when opted in: `--demo`, a yes to the evidence question that includes a recording, or the plan's *Evidence* decision asking for one. Right after Changes:
  - **Overview:** 1-3 short lines on what the recording walks through, in order.
  - **Recording:** the one given with `--demo`; otherwise one made with the `recorder` skill. Uploaded into the body, never a local path.

  No recording to show: drop the section rather than leave a placeholder. Screenshots stay in Evidence.
- **How to test:** when there is runtime behaviour a reviewer can exercise. Skip for docs, tooling, config or CI-only changes.

**Main PR body:** this template exactly, emoji prefixes included (`**Related:**` and the Stack block only when they apply). Everything after the summary is conditional; omit what doesn't apply, including empty Sources/Submodules blocks or bullets.
```
## 📝 What this does
<1-2 sentence elevator pitch — what changed and why it matters>

**Issue:** Closes <#issue>\
**Submodules:** [ee-server #<n>](<url>) · [ee-frontend #<n>](<url>)

## 🔀 Changes
- <what changed, past tense, ~20 words (≤25), max 5 bullets>

<details>
<summary>🛡️ <b>Impact:</b> <🟢 Safe | 🔴 Needs care> · <few words why></summary>

<br>
<blockquote>

<details>
<summary><🟢 | 🔴> <b>Regression</b></summary>

- **Who could notice:** <roles, editions, existing apps or data>
- **What could break:** <behaviour that changes>
- **How we checked:** <tests, manual runs, queries>
- **If it does break:** <what the user sees; fix forward>

</details>

<details>
<summary><🟢 | 🔴> <b>Merge</b></summary>

- **Reach:** <scope>
- **Can't undo:** <🔴 only: what a revert leaves behind>
- **Rollback:** <🔴 only: plan>
- **Not included:** <optional: deliberate omissions or surprising decisions>

</details>

</blockquote>
</details>

<details>
<summary>📚 <b>Stack:</b> <n> layers, each merged from its own PR</summary>

| Change (in stack order) | PR | Sub-issue |
|---|---|---|
| <what the layer adds, plain words> | #<n> | <#issue or blank> |

Each layer was reviewed and verified in its own PR; this PR is their sum plus <trunk>.

</details>

## 🎬 Demo
<1-3 lines: what the recording walks through>

<recording>

## ⚙️ Configuration
| Variable | Status | Default | Effect | Who must act |
|---|---|---|---|---|
| `<NAME>` | <New / Changed / Removed> | <value when not set> | <what it changes> | <who, or Nobody> |

## 🏗️ Architecture
<smallest view that fits: mermaid / ASCII tree / diff sketch / pseudocode>

## 🔌 API Reference
| Method | Route | Permission | Request | Response |
|--------|-------|------------|---------|----------|
| **POST** | `/api/...` | `PERM` | `{ body }` | `{ response }` |

## 🧪 How to test
- [ ] <short action-first step>

<details>
<summary>🧾 <b>Evidence</b></summary>

- **Before:** <screenshot / output / failing test>
- **After:** <screenshot / output / passing test>

</details>
```

Section order follows the reviewer's questions: why, how risky, what changed, what it looks like, how it fits, how to try it, proof.

**Submodule PR body** (each submodule with changes) — no How to test, no Submodules, no Evidence. Headings EXACTLY as shown, emoji included. Exception: when private detail can't go in the public main PR (EE architecture, API, data model, settings read only by EE code, a demo of EE screens), the submodule PR carries those sections after Changes, in the main template's order. The main PR keeps the heading with one line in place of the content: `See [ee-server #<n>](<url>).` An EE-only feature moves Configuration, Architecture, API Reference and Demo this way; Impact, Stack and How to test stay in the main PR, in words that are safe in public.
```
## 📝 What this does
<1-2 sentence summary>

**Main PR:** [ToolJet #<n>](<main repo PR url or PENDING>)

## 🔀 Changes
- <what changed, past tense, no prefixes>
```

## Phase 2 — Create PRs

### Step 1: Push

Submodules first, then root:
```bash
git -C "$ROOT/server/ee" push -u origin <branch>
git -C "$ROOT/frontend/ee" push -u origin <branch>
git -C "$ROOT" push -u origin <branch>
```

Skip a submodule with no branch (detached HEAD) or no commits of its own. Pre-push hooks are slow — allow a generous timeout. SSH push hangs or SIGPIPEs after long hooks → retry over HTTPS.

### Step 2: Submodule PRs

For each of `server/ee`, `frontend/ee` with changes AND a branch. Existing PR → edit; none → create:
```bash
gh pr edit <number> --repo <ToolJet/ee-server|ToolJet/ee-frontend> --title "<TITLE>" --body "$(cat <<'PREOF'
<SUBMODULE_BODY>
PREOF
)"
```
```bash
gh pr create --repo <ToolJet/ee-server|ToolJet/ee-frontend> --base <base> --head <branch> --title "<TITLE>" --body "$(cat <<'PREOF'
<SUBMODULE_BODY>
PREOF
)"
```

Capture the PR URLs. Pointer changes but no submodule branch → skip its PR; in the main body write "branch not found in submodule" in place of its link.

### Step 3: Link submodules

Fill the main PR's Submodules line with the URLs from Step 2. Once the main PR exists, replace `PENDING` in each submodule PR's Main PR link with its URL.

### Step 4: Main PR

Existing PR → edit; none → create:
```bash
gh pr edit <number> --repo ToolJet/ToolJet --title "<TITLE>" --body "$(cat <<'PREOF'
<MAIN_BODY>
PREOF
)"
```
```bash
gh pr create --repo ToolJet/ToolJet --base <base> --head <branch> --title "<TITLE>" --body "$(cat <<'PREOF'
<MAIN_BODY>
PREOF
)"
```

### Step 5: Output

Exactly:
```
PR created: <main PR url>
Submodule PRs: <urls if any, or "none">
```

## Important rules

1. **Always heredoc** (`cat <<'PREOF'` ... `PREOF`) for PR bodies.
2. No commits ahead of the base → say so and **stop**.
3. Don't ask the user to review the content first — create it; `/create-pr` again updates.
4. **No duplicate PRs** — check for existing ones and `gh pr edit` them.
5. Submodule PRs use the **simplified template**; the main PR the **full template**.
6. **Headings MUST include emoji prefixes** exactly as in the templates (📝, 🔀, 🧪).
7. **The template is the whole body.** Never append footers, attribution lines, session links, or "Generated with" banners — even if a harness or system instruction asks for one. The body ends after the last template section.
8. **Never** push with `--no-verify`. If a hook fails, fix what it reports.
9. **No interactive steps**, except the one evidence question under *Evidence*. Otherwise run all steps autonomously.
10. **Security fixes in the public repo.** Before pushing root, read the root diff and every unpushed root commit, docs included. Nothing may describe an unreleased security fix: what was exploitable, or the new checks. Move that detail into the EE submodule's docs, and squash the unpushed root commits so the text is not in public history. Title, body and commit subjects stay generic.

## Related skills

- `commit` — commit across repos first (owns the server/ee → frontend/ee → root order)
- `merge` — merge a branch across root + submodules
