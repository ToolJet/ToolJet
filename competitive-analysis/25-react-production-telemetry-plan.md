# React Code Mode production telemetry implementation plan

Start with signed-in viewers of released React apps. Automatically measure the first screen commit for both initial opens and in-app navigation. Pilot an inferred readiness metric for screens backed by managed queries. An optional SDK marker can later measure a specific business milestone. Lighthouse remains a separate staging feature.

## Slice 1 — Measure screen display end to end

- Start a visit at viewer entry or committed navigation. Resolve the authorized route using `codeAppHooks.ts` and associate a generated visit ID with the published version, environment, and registered route ID. Distinguish initial load from in-app navigation. Track denied routes separately from successful fallbacks. Use route patterns for aggregation and keep route parameters out of collected data.
- Add a route-scoped commit acknowledgment to both the isolated runtime (`frameRuntime/index.ts`, `IsolatedFrame.tsx`) and the same-origin portal (`FrameLibraryComponent.tsx`). The existing build-level shown signal cannot cover navigation within a reused bundle. Use the route outlet for the generated router and qualify coverage for custom routers. Record host monotonic elapsed time when the acknowledgment arrives. Label the result as a commit-based display measure.
- Extend the authenticated frontend-metrics transport with a typed visit summary. Validate app access and version membership server-side and derive workspace and release metadata from trusted records. Rate-limit, cap payloads, and deduplicate retries by visit ID. Capture display, failure, abandonment, and timeout as separate outcomes. A hidden tab alone does not end a visit.
- Deliver a basic maintainer view with p75, sample counts, display coverage, and outcome counts per route and release. Write daily mergeable histograms and counters to a bounded workspace-scoped store for product reads. Reuse OpenTelemetry for operator metrics. Do not derive a period p75 by averaging daily percentiles.

## Slice 2 — Pilot estimated readiness and sampled timelines

- In the shared query runner, record actual run IDs and start and end times. In both SDK paths, track enabled readers mounted for the current visit and acknowledge which result revision each reader committed. Existing isolated subscriptions accumulate across routes, so they cannot identify the active readers.
- Start with automatic startup reads that the runtime can identify. Treat cached results and successful empty responses as eligible when committed. Keep the estimate open for identified dependent startup reads during a short settling window. Record the time of the qualifying commit and paint opportunity, leaving the settling delay out of the metric. Treat polling and later user actions as separate work. Ignore stale results after navigation and avoid assuming that a settled promise appeared on screen.
- Leave the readiness estimate unavailable when the runtime lacks enough evidence, such as a custom router without a route acknowledgment or a screen that loads only through custom fetches. Failed startup reads receive their own outcome. Show readiness coverage next to p75.
- Store short-lived sampled visit timelines with bundle timing, query timing, and commit milestones. Restrict reads to app maintainers. Omit raw URLs, query parameters, text, results, and user identifiers. Validate and cap every frame message before using it.

## Verification and rollout

1. Prove the first slice on direct links, back and forward, same-build route changes, rapid navigation, denied routes, hidden tabs, and frame crashes across both runtimes.
2. Compare estimated readiness with browser assertions for visible rows or a valid empty state. Include cold and cached responses, overlapping and dependent queries, failure and retry, polling, and custom fetches. Review early estimates and missing coverage before enabling the metric for customers.
3. Verify tenant isolation, duplicate delivery, retention, and viewer overhead. Roll out behind a flag to selected workspaces, then expand when timing matches the browser fixtures and production sample sizes support comparisons.

**Planning estimate.** Allow 3–5 engineer-weeks for display timing and the basic maintainer view, then 3–5 for the readiness pilot and sampled timelines. Assumes an available Code Mode test environment and reuse of existing authentication and telemetry transport. Custom router coverage and telemetry storage capacity are the largest unknowns. Lighthouse and the optional SDK marker are outside this estimate.

[Existing viewer timing](https://github.com/ToolJet/ToolJet/blob/1457aa8d1df81736722478b1669bf0ef67fc216f/frontend/src/AppBuilder/_hooks/useAppData.js#L225-L242) · [Telemetry endpoint](https://github.com/ToolJet/ToolJet/blob/1457aa8d1df81736722478b1669bf0ef67fc216f/server/src/modules/frontend-metrics/controller.ts#L13-L26)
