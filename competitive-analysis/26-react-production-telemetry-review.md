# Review of React Code Mode screen timing

Reviewed local changes on feat/react-production-telemetry. The root base is 72f84e3047. The frontend and server EE bases are 036043ff9 and 63346e5d8. The review includes untracked files. Tracked diff whitespace checks passed in all three repositories. This review did not run the test suites or a live viewer.

## Findings

1. **P2 — The same visit can count twice in one request.** In `server/src/modules/frontend-metrics/code-app-visits/service.ts:136`, the receipt query returns a set of new IDs. The subsequent filter keeps every row with a matching ID. If a batch contains two copies of a new visit, both increase the counters. Deduplicate the accepted rows before aggregation. Add a test that submits the same new visit twice in one batch.
2. **P2 — A runtime commit can make a slow screen appear fast.** In `frontend/ee/modules/CodeMode/frameRuntime/index.ts:161`, the wrapper sends an acknowledgment when the visit number changes. The wrapper can commit before the route displays. The same-origin path has a similar wrapper signal. In `screenVisitTracker.ts:220` and `:242`, the tracker can count this signal as displayed. Keep wrapper timings separate from the route display percentile. Test a route that delays its content beyond the fallback wait.
3. **P2 — A release can discard visits from the previous release.** In `server/src/modules/frontend-metrics/code-app-visits/service.ts:120`, ingest requires the submitted version to equal the current release. A buffered visit can arrive after a new version becomes current. Use verified release history and a bounded late-arrival window. Test a batch that crosses a release change.

## Data flow

1. The viewer creates a visit for the first screen and for each change of effective route. It uses a sequence number to match the visit to its acknowledgment.
2. The React runtime reports a wrapper commit. Apps with the updated generated router can report a route commit. The route commit has priority.
3. The browser queues visit summaries and sends them to the authenticated telemetry endpoint. The server checks workspace access, app access, and the released version.
4. PostgreSQL stores daily counts and duration buckets. The service combines the buckets to calculate the 75th percentile. The Screen Timings panel shows this value and the outcome counts by route and release. It shows initial load and navigation timings separately.
