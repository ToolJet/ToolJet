# PR #19302 — browser E2E QA

**Result: one confirmed P2 defect in variable undo history.** Completed caching and periodic-run scenarios passed. This is not a clean release sign-off because of the defect and the coverage gaps below.

Tested on 27 November 2026 with Playwright Chromium against a dedicated local EE instance and real PostgreSQL/Redis. No production source changes were made and no issue or PR comment was posted.

- Root: `fedb390d1db919586bf7a515a87f741b72b7fe22`
- EE server: `d9f8213d70084fd54ce593bca2e9d722edae25e5`
- EE frontend: `a40700dab3d4df401ad1775c947329f3d7dc7219`
- Checkout: `/Users/johnsoncherian/.codex/worktrees/pr-19302-e2e-qa/ToolJet`
- [Retained QA app](http://localhost:8093/pr-19302-qa/apps/907d0ecc-5133-418b-84fa-ea77c5da7da4/home)
- Source fixture: `127.0.0.1:8766`, counting actual backend source executions, supporting delayed responses and HTTP 500s.
- User-supplied Enterprise test license applied only to the isolated QA database; `queryResponseCache: true` verified. License key excluded from this report and temporary key file deleted.

## Finding: P2 — Undo during a pending variable deletion undoes the previous operation

**Reproduction:**

1. Create app variable `raceOriginal = 123` and wait for its save.
2. Rename it to `raceRenamed` and wait for the successful save.
3. Delay the next `PUT **/global_settings` by 1.8 seconds, using Playwright routing. Continue the real request afterward; no server response is mocked.
4. Delete `raceRenamed` and immediately press Cmd+Z, with focus outside editable fields.
5. Wait for saves to finish, then press Cmd+Shift+Z.

**Expected:** Undo restores `raceRenamed = 123`; redo deletes it again.

**Actual:** Undo restores `raceOriginal = 123`, reversing the previous rename. `raceRenamed` remains absent. Redo does nothing. The wrong original name survives a real reload.

Reproduced twice with controlled delay, following an initial rapid-interaction observation. Normal delete→undo→redo passes when persistence finishes before the shortcut. Impact is incorrect edit history and lost redo under ordinary slow-network conditions; references can be affected by the unintended rename reversal.

**Source evidence:** `frontend/src/AppBuilder/_stores/slices/variablesSlice.js:534–541` changes the definition through an awaited save before recording deletion history. While that save is pending, Undo sees the preceding rename. `frontend/src/AppBuilder/_stores/slices/undoRedoSlice.js:184–186` clears redo when the delayed deletion finally records its command. The browser behavior is confirmed; this ordering is the supported cause.

**Recommended action:** reserve history ordering when an optimistic mutation occurs, or serialize/gate history actions while persistence is pending. Add a delayed-save regression covering rename→delete→undo and redo. No fix attempted during QA.

- [Replayable Playwright function](pr-19302-qa-undo-race.playwright.js) — uses retained QA app and its `raceOriginal` fixture.
- [Screenshot](pr-19302-qa-undo-race.png)

## Completed scenarios

| Area | Browser-verified results |
| --- | --- |
| Cache basics | Opt-in controls available under license; initial miss stores data; repeated identical run hits; source counter stays unchanged. |
| Cache keys | Changing request URL input produces miss; repeating changed input produces hit. |
| Cache disabled | Each run executes the source; cache metadata absent. |
| Cache TTL | Zero rejected with whole-number 1–86400 validation; two-second TTL expires and next run fetches fresh data. |
| Per-query clear | HTTP 200; no source execution during clear; subsequent run misses. |
| App-wide clear | POST query-cache/clear returns 202; no source execution during clear; warm hit becomes miss. Tested one version/query, not cross-version scope. |
| Refresh | `queries.cacheProbe.refresh()` sends `cacheControl: refresh`, executes source and reports refresh/stored metadata. |
| Query eligibility | JavaScript query has no cache settings. |
| Cache + periodic runs | One-second ticks reuse cached responses; three-second TTL leads to a fresh source request, then hits again. Real source count was two during the observed integration window. |
| Viewer | Standalone development viewer executes on-load queries and continues periodic miss/hit cycles. |
| Periodic persistence | Enabled flag and 1000ms interval survive reload. |
| Periodic start | No source requests before first manual run after reload; first run starts repeated calls. |
| Periodic controls | Disable stops calls; re-enable resumes without another manual run. |
| No overlap | Source delayed 1.7 seconds with 1000ms interval; maximum simultaneous source requests remained one. |
| Failure pause | Source HTTP 500 pauses after exactly two failures; count stays at two; Debugger warns to run the query to resume. |
| Failure recovery | Successful manual run resumes polling. Alternating success/failure sequence proves successes reset the consecutive-failure count. |
| Periodic fx | `{{false}}` idles; `{{true}}` resumes; interval zero idles without a runaway loop. |
| Result preservation | During a 1.5-second refresh, previous count remained 6 and `isLoading` was true; completion replaced count with 7. |
| Variable validation | Empty/invalid names and same-scope duplicates blocked. Compact and whitespace-padded circular self references rejected without creation. |
| Variable values | Number, boolean false, object, array, null and literal string retain correct displayed types and values. |
| Variable scope | Same name accepted in app/page scopes. New page starts without Home definitions; new page threshold=99 does not change Home threshold=10; app threshold remains available. |
| Reactivity | App threshold 5→8 recalculates doubled 10→16. Query-output variable advances 7→8 after refresh. |
| Runtime mutation | `actions.setVariable` changes live threshold to 12 and dependent doubled to 24 in the Variables panel. |
| Persistence/reset | Full reload retains definitions and values. New viewer uses saved initial values 8/16 and page value 10, clearing the editor's runtime override. |
| Management | Case-insensitive search; rename/delete dependency warnings list doubled and original expression; cancel preserves definition. Unreferenced rename/delete works. Saved delete undo/redo works. Pending-save undo fails as described above. |

## Limits and diagnostics

- **Hidden-tab pause inconclusive:** opening/foregrounding another Playwright tab still reported `document.visibilityState = visible`. This is not evidence of an application failure. Requires a browser session that genuinely backgrounds the page.
- Not covered: distinct-user/client-IP cache isolation, released-version and cross-version cache clearing, TTL upper-bound/size eviction, connector matrix, workflow/Python caching eligibility, context-switch timer cleanup, mobile/Safari/Firefox, and component-bound variable updates. These are not asserted as passes.
- Used browser UI for feature operations and real query requests/source responses. Initial account/app provisioning used normal APIs. Only the bug reproduction delayed a persistence request; it did not fabricate results.
- Setup produced an onboarding-session 500 before completing the normal onboarding finish step. Once onboarding completed, editor/viewer testing proceeded. Not attributed to the three features.
- Console contained React development/prop warnings and the workspace's unconfigured Git-provider 400. The console was not clean; these were not established as regressions in this PR. Deliberate source HTTP 500s were expected during failure testing.
- Existing services at :8082/:3000 belong to an older checkout and were not used as PR evidence or modified. Existing root/submodule changes were preserved.

[Variable screenshot](pr-19302-qa-variables.png) · [Cache screenshot](pr-19302-qa-cache.png)
