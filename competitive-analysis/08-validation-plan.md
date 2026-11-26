# Customer validation and engineering intake

Start with two questions. Can operators resume a familiar data task without rebuilding their view? Can builders identify why an app interaction is slow without leaving the editor? Both can be tested against a baseline in the existing product. Test audit export separately with the people responsible for producing audit evidence. Their task occurs less frequently, and success depends on completeness and access controls.

The thresholds below are proposed decision rules. No ToolJet event stream, support-ticket corpus, sales pipeline or customer account was queried for this analysis. First-party public discussions demonstrate that a problem exists for the people reporting it. ToolJet incidence, willingness to pay, and business outcomes require separate measurement. [Demand analysis](03-customer-demand-analysis.md) · [Opportunity register](04-feature-gap-register.csv)

## 1. Establish baselines and ownership

| Owner | First two weeks | Decision the evidence supports |
| --- | --- | --- |
| Product and research | Recruit 6–10 workspaces across at least two segments. Include production operators, occasional builders and administrators, and seek at least two self-hosted design partners. Exclude ToolJet employees from the customer count. | Identify recurring jobs, alternative solutions, and cohort differences. |
| Support and solutions engineering | Search the prior 12 months. Augment with a 24-month sample for infrequent audits, annual renewals and long-lived workarounds. Record the original customer and reporting period. | Identify actual ToolJet pain and evidence of stalled adoption. |
| Product analytics | Inventory available consented events, retention policy, role identifiers, edition labels and release/version joins. Compare what Cloud can see with voluntary self-hosted samples. | Establish denominators, missingness and experiment feasibility. |
| Engineering owners | Walk the ordinary Editor, released Viewer, ToolJet Database, and licensed admin routes on target releases. Recheck open PRs, initiative owners and edition gates before estimating. | Resolve static-code uncertainty, overlap and version skew. |
| Product lead and engineering lead | Run a weekly 30-minute intake review; capture the smallest useful change, evidence dates, confidence update and go/hold/drop decision in the register. | Prevent shipping duplicate or low-reach solutions. |

Recruit builders with a mix of visual and code-mode apps. Include operators who work in long queues with server-side pagination as well as those whose entire dataset fits locally. For scheduled runs and audit features, recruit someone who actually owns the schedule or evidence submission. Distinguish valid anonymous-user experiences from authenticated sessions, where cross-device preferences can be attributed safely.

## 2. Testable questions

| Opportunity family | Verify with a recent artifact or observed task | Cheaper alternative or disconfirming observation |
| --- | --- | --- |
| Personal table views, saved filters, column preferences | Observe the same user returning to the same queue on two days. Record which filters, order, pinning, widths and sorts they reconstruct. Establish whether they need multiple named views or one last-used view. | A builder-provided default handles the entire team, or most sessions use different criteria each time. Pilot an explicit “remember this view” before building sharing. |
| Grouping, aggregation and multi-sort | Ask users to reconcile a real queue by customer/status and then date. Check whether they require whole-result aggregates, nested grouping or only a second sort key. | Most data is server-paged and totals already come from an aggregate query. Incorrect per-page totals would make a local grouping feature worse. |
| Keyboard data entry and scoped export | Observe a keyboard-only edit/save loop and one export into the user's downstream spreadsheet. Compare selected rows, filtered rows, current page and whole server result. Check hidden and non-exportable columns separately. | Exporting every matching server row may be a reporting job. ToolJet's MUI grid can already export selected rows. Verify whether the existing grid or client-side filtered export resolves the task before funding a whole-result export job. |
| Scheduled-run time zone and DST handling | Have a schedule owner explain when a recurring action should run during a clock change. Ask where they currently convert times and who notices a missed run. | People intentionally schedule in UTC, or an existing run-preview affordance resolves the confusion. Separate a time-zone label from timezone-aware recurrence. |
| Query timing, fixtures and reproducible debugging | Watch a builder troubleshoot one slow page or query against safe staging data. Ask what distinguished a slow connector, dependent query and render phase. Observe whether a reusable sanitized response would permit a repeatable diagnosis. | If the delay precedes queries, a query profiler cannot explain it. If a schema-only sample suffices, avoid persisting responses. Confirm any overlap with browser testing and operator telemetry. |
| Audit export and record history | With a compliance admin, reconstruct the last evidence request, date range, fields and recipient. With a business operator, inspect a record-level change dispute. Identify source systems and retention requirements for each. | Audit export addresses a workspace event list. Business field history may already live in a system of record. A filtered export can be valuable even when customers will not enable historical field capture. |
| ToolJet Database column mapping and spreadsheet file/sheet selection | Have a builder import a representative workbook containing reordered headers, two sheets, blank cells, dates or IDs stored as strings. Observe cleaning and validation steps; ask whether this is recurring or one-time onboarding. | Relabeling CSV headers or surfacing the selected sheet can solve a smaller job. A workbook preview can add value without adding a general ETL pipeline. |
| Optional favorites, end-user shortcuts and application discovery | Ask returning users to find their three most frequent apps from a cold start. Observe whether they use the dashboard, direct URL, browser bookmark or portal. | Evaluate the existing personal-pin initiative. A direct URL or a default landing app may already solve discovery. Forcing “recent” can make curated folders harder to find, as reported by Retool customers. [Customer discussion](https://community.retool.com/t/ability-to-set-default-view-to-published-in-apps-landing-page/54409) |
| AI, accessibility and mobile/offline candidates | Ask for an observed task that failed or required manual repair. For accessibility, include keyboard and screen-reader users. For offline, follow a field worker through loss and restoration of connectivity. For AI, inspect how a builder reviewed or rejected a proposed change. | Generic AI enthusiasm or a respondent using a phone supplies no task-specific demand. Production evidence for a safe enablement path precedes a broad platform investment. |

## 3. Proposed telemetry

Existing timing instrumentation at `frontend/src/_services/frontend-metrics.service.js:93` and `server/src/otel/audit-metrics.ts:123` can inform performance baselines. Confirm the exporter and entitlement on each deployment. A server histogram aggregates executions. A per-preview timing observation needs a compatible run identifier. The events below are proposed event contracts, pending an audit of existing emitters.

| Event family and proposed events | Emit when and capture | Denominator or outcome |
| --- | --- | --- |
| Table view — `table_view_changed`, `table_view_saved`, `table_view_applied` | On explicit operations. Store dimensions changed as a bit mask, user-initiated/default, local/server mode, scope type, column count bucket. Track explicit reset/forget. | Eligible signed-in user–table pairs returning within 7/28 days. Measure repeat applies across sessions and time from opening a queue to the first successful action. |
| Data review — `table_group_changed`, `table_sort_changed`, `table_edit_committed` | Count grouping depth, sort-key count, keyboard/pointer mode, edit success, validation error class and duration bucket. | Sessions on enabled editable/groupable tables. Compare time to reconcile, errors per edit and abandoned edits. |
| Export — `table_export_requested`, `table_export_completed`, `table_export_failed` | Capture scope enum, format, local/server pagination, row count bucket, elapsed bucket and failure class. Reconcile each request with one terminal outcome. | Eligible export sessions and comparable requests. Measure successful delivery, repeat exports within five minutes and verified match to intended selection. |
| Query diagnostics — `query_preview_finished`, `query_timing_opened`, `fixture_replayed` | Separate manual/triggered and real/fixture runs; record connector family, coarse duration, response-size bucket, success class and environment class. | Builders executing previews, distinct workspace-days. Compare time to correct diagnosis and repeatable fixture runs. |
| Admin evidence — `audit_export_finished`, `record_history_opened` | Record bounded filter types, event-count bucket, export time and success. For record history, capture enabled-table count and history-action enum. | Eligible audit admins per reporting period and enabled tables with a supported mutation. Measure time to produce evidence and unresolved discrepancies. |
| Scheduler — `schedule_preview_viewed`, `schedule_saved` | Record non-UTC/UTC indicator, DST-crossing indicator and outcome. Store time to next run in a broad bucket. | Active schedule owners who create or edit a schedule. Measure correct prediction of next run and missed-run reports after activation. |
| Ingest — `import_preview_opened`, `import_mapping_changed`, `import_completed`, `import_rejected` | Record file type, sheet-count bucket, header mismatch/type-error categories, validation outcome and correction count. | Eligible upload attempts/workspaces. Measure successful first import, successful retries, abandoned reviews and changes rejected before write. |

Join only pseudonymous workspace, subject, app, and component identifiers when needed. Aggregate at workspace and role level before comparing cohorts. Keep raw filter values, SQL, results, cell contents, workbook names, row keys, audit events, secret names and user emails out of analytics. Workspace deletion and retention policies apply. Self-hosted customers may contribute local aggregates or an observed task without sending event streams to ToolJet.

Instrumentation QA should exercise duplicate delivery, retries, aborted downloads, a removed app, role changes between sessions, and two users on one device. Confirm that query outcome timing does not double-count an automatic rerun. Report consent coverage, denominator, date window, cohort counts, and the distinction between elapsed browser time and connector time.

## 4. Support and sales evidence

Use the following search expressions against existing authorized support and CRM systems. Adapt operators to the actual product. These are search recipes; no query results are assumed.

| Job | Boolean text query |
| --- | --- |
| Restore a work queue | `("saved view" OR "remember filter" OR "persist filter" OR "column preferences" OR "reapply filter" OR "reset on refresh") AND (table OR grid OR queue)` |
| Reconcile grouped data and enter rows | `("group by" OR subtotal OR "second sort" OR "multi sort" OR "tab to next" OR "arrow keys" OR "paste rows") AND (table OR grid)` |
| Export a meaningful subset | `(csv OR xlsx OR export OR download) AND ("selected rows" OR "filtered rows" OR "all pages" OR "visible columns" OR "only one page")` |
| Explain an app delay | `(slow OR timeout OR latency OR waterfall OR profiler) AND (query OR action OR "app load" OR "page load")` |
| Reproduce a query failure | `("mock response" OR fixture OR "sample response" OR "replay query" OR "can't reproduce") AND (query OR API OR staging)` |
| Provide compliance evidence | `("audit log" OR "audit trail") AND (download OR export OR CSV OR SIEM OR auditor)` |
| Inspect business-record revisions | `("who changed" OR "old value" OR "previous value" OR "before and after" OR "record history") AND (record OR field OR row)` |
| Import and schedule | `((spreadsheet OR workbook OR CSV) AND (sheet OR mapping OR headers OR "wrong column")) OR ((cron OR schedule) AND ("time zone" OR timezone OR DST OR "wrong time"))` |

For each match, retain a permissioned reference, time period, edition/version, persona, task, workaround, requested outcome, approximate recurrence and documented result. Do not copy customer content into a public repository. Collapse forwarded chats, linked tracker tickets, duplicated feature votes and sales retellings into one workspace–job observation. Distinguish separate individuals when known. Record explicit feature requests, observed use, analyst inference and deal outcomes in separate fields. Attribute churn or a lost deal only when the source explicitly names the feature as a factor. Record denominator and the proportion of relevant tickets reviewed. Have a second researcher cross-code a sample.

## 5. Interview prompts

1. “Show me the last time you worked this queue. How did you get back to the right rows and columns the following day?”
2. “What happened to the file after you exported it? Which records must appear and which must never appear? How did you check?”
3. “Walk me through the last slow or failed app interaction. What did you inspect first? Which step consumed the most time? What information could you safely share with a colleague?”
4. “What was the last audit or change dispute you answered? Did you need a list of platform events or the previous value of one field? Who was permitted to see it?”
5. “Show the last spreadsheet you had to prepare before an import using a non-sensitive sample. Which transformation did you repeat? What told you the import had succeeded?”
6. “When does your next scheduled job run in the operator's time zone? What happens at a clock change, and how would you know if it ran twice?”
7. “If this feature disappeared tomorrow, what would you do? Have you purchased, built, or switched tools to solve this? Who makes the decision?”

## 6. Experiments and promotion criteria

| Pilot | Design | Proposed success criterion and guardrail |
| --- | --- | --- |
| Queue restoration | Counterbalance baseline and opt-in remembered views on two comparable tasks. Follow a voluntary prototype for two weeks. Segment server and client pagination. | Target at least 25% lower median time to first relevant action and repeat use in a second week in at least three workspaces. No visibility or permission change after app updates. |
| Export scope | Ask operators to export a specified selection, a filtered result and a multi-page result from seeded data. Verify the file against a known allowed-row manifest. | Exact permitted row/column agreement for every test case. Do not ship a scope with silently incomplete data. Track completion time against baseline as a secondary outcome. |
| Query diagnosis | Run a blinded crossover with a slow connector, an event wait and a render delay. Use the existing debugger, then the proposed timing view. | Target a 20% lower median time to *correct* cause. Diagnostic accuracy must hold steady or improve, including the non-query delay case. |
| Fixture replay | Give two builders the same intermittent staging failure, with a hand-authored sanitized fixture. Observe whether a teammate can reproduce it without credentials. | Independent reproduction by a second builder in three pilot teams. Fail the pilot if a write query reaches a live connector on replay or a fixture can contain unexpected sensitive values. |
| Audit export | Have admins produce a bounded evidence pack and reconcile range/filters against the existing authorized log view. Include a concurrent event during export. | All expected events in a fixed snapshot, no out-of-scope events, and at least two teams complete an actual audit task without manual page collection. |
| Record change history | Interview owners first. Pilot one opt-in table per partner, comparing committed mutations with expected readable deltas and storage costs. Test bulk writes, retention expiry, rollback and protected fields. | At least three independent teams confirm a recurring field-level need. No false attribution, clear coverage disclosure, and agreed storage/latency budgets met before expansion. |
| Spreadsheet ingest or scheduler preview | Test the smallest standalone improvement with affected builders, stratified by file complexity or time zone. Use intentionally ambiguous types and a DST boundary. | For imports, no silent data changes and fewer manual correction steps for most pilot tasks. For schedules, all participants can predict next runs for supplied boundary cases. |

For product experiments compare impact within workspace, report median and spread, and document counterexamples. A small design-partner sample can justify a pilot. Acquisition and retention need longer follow-up with matched customers and competing explanations, such as plan mix, support intensity and seasonality. Do not turn a pilot delta into a causal retention claim.

Promote a change to a funded backlog when its owner has **(1)** reproduced the precise gap on a supported target release and rechecked WIP, **(2)** observed a meaningful task in at least three independent customer workspaces or documented a contractual accessibility/compliance requirement with the affected buyer, **(3)** tested the smallest safe solution against an agreed criterion, and **(4)** obtained an engineering estimate covering editions, tenancy, migration, performance and regression tests. These are proposed product decision thresholds; leadership can record an exception with its reason. If customers complete the task using existing controls, fund discoverability or documentation and measure that first. If evidence remains isolated or a current initiative absorbs the scope, retain the evidence and close or defer the standalone item.
