# Engineering assessment

The 20 assessments cover all retained opportunities. Each estimate is total engineer-weeks for the stated MVP, including design integration, implementation, compatibility work and focused tests. Ranges assume engineers familiar with the relevant subsystem and access to CE and licensed test environments. They exclude organizational rollout, translations into additional languages and generalized support for additional connectors. Start from the existing runtime and test seams. Reconfirm the current release and owning team before assigning work.

For native widget changes, the shared definitions feed both the editor and server. Prefer an optional key with a runtime default. Test against existing saved app definitions, the released viewer and editor, and a representative EE build. An additive optional widget setting typically needs no relational schema migration. Persisted metadata or new tables follow the repository’s schema/data/cleanup sequence. Authenticated user preferences and business records belong outside shared released-app definitions and caches. Self-hosted pilots need bounded storage, configuration defaults and the same isolation checks as cloud pilots. Success thresholds below are proposed decision criteria, not observed baselines.

<a id="g03"></a>

## G03 · Sort a table by multiple columns

**Operations specialist or team lead** — A dispatcher needs date order within status or customer order within region. One active sort forces bespoke sorting upstream.

**Current ToolJet behavior.** The native header toggles one column and the component action sets a singleton sort. A default-sort enhancement covers initialization, a different interaction. [frontend/src/AppBuilder/Widgets/NewTable/_components/TableData/_components/TableHeader.jsx:55](../frontend/src/AppBuilder/Widgets/NewTable/_components/TableData/_components/TableHeader.jsx#L55) · [frontend/src/AppBuilder/Widgets/NewTable/_components/TableExposedVariables/TableExposedVariables.jsx:387](../frontend/src/AppBuilder/Widgets/NewTable/_components/TableExposedVariables/TableExposedVariables.jsx#L387)

**Comparator and demand.** Retool Classic extends header sorting with Shift-click and exposes an ordered list for programmatic sorting. ToolJet request to order within groups. A Retool API builder passed three keys; another used multi-sort programmatically. [I1750](09-sources.md#i1750) · [B15](09-sources.md#b15) · [rt46](09-sources.md#rt46) · [L51](09-sources.md#l51) · [L52](09-sources.md#l52)

**MVP.** Support Shift-click to append sort keys and an accessible sort menu showing precedence. Keep unmodified clicks and the existing single-key action working.

**Architecture.** Use the ordered TanStack sort list. No schema change. For server mode expose ordered keys as an additive value, retain the first-key legacy event, and keep old server integrations single-key unless opted in.

**Hosting, permissions and compatibility.** The frontend change is common to all editions. Persist no user sort in the MVP. Server-backed apps must allowlist sort keys and may continue accepting only the first key.

**Dependencies and verification.** Ordered TanStack sort state; compatible server-sort contract. Test ties, null ordering, repeated clicks, sort indicators, keyboard-only operation, one event per change and stable behavior across pages.

**Effort and decision.** S, 1–2 engineer-weeks. At least 80% of pilot operators complete a two-key ordering task unaided within 30 seconds. Track repeat multi-sort use per active grid.

<a id="g01"></a>

## G01 · Personal saved table views

**Operations specialist or team lead** — Operators rebuild the same filters, sort and column visibility each time they open a queue. Account-scoped restoration matters when people share machines or change browsers.

**Current ToolJet behavior.** The native grid keeps presentation state in hooks. setFilters restores supplied values. Builder defaults in #18869 are shared, with edits explicitly scoped to a session. [frontend/src/AppBuilder/Widgets/NewTable/_hooks/useTable.js:26](../frontend/src/AppBuilder/Widgets/NewTable/_hooks/useTable.js#L26) · [frontend/src/AppBuilder/Widgets/NewTable/_components/TableExposedVariables/TableExposedVariables.jsx:367](../frontend/src/AppBuilder/Widgets/NewTable/_components/TableExposedVariables/TableExposedVariables.jsx#L367)

**Comparator and demand.** Power Apps model-driven grids persist personal views with columns, filters and sorting. Appsmith documents a saved-view menu in its responsive alpha; its persistence boundary is less clear. Three independent forum threads describe rebuilding or storing filter choices. No ToolJet account-level adoption count. [B06](09-sources.md#b06) · [B07](09-sources.md#b07) · [B08](09-sources.md#b08) · [L33](09-sources.md#l33) · [RTpref](09-sources.md#rtpref)

**MVP.** Add Save view, Load and Reset on authenticated released tables. Store a small versioned specification against workspace, user, app and stable component identity. Start with one private view per table.

**Architecture.** Add a narrow preference read/upsert/delete API and an additive unique-key table. Intersect saved columns with the current authorized schema. Treat filter values as private, cap payloads, delete on user removal and skip anonymous viewers. Lazy load beside the first table render.

**Hosting, permissions and compatibility.** Shared CE viewer and licensed deployments can use the same authenticated endpoint. Keep guest views ephemeral. Personal values must never enter a shared viewer cache, Git export or telemetry.

**Dependencies and verification.** Stable filter/column serialization following #18869; authenticated identity. Wait for filter serialization in #18869 to settle. Old apps keep their current start state. Test separate identities on a shared browser, renamed/deleted columns, server filters, concurrent saves, cloned apps and rollback.

**Effort and decision.** M, 4–7 engineer-weeks. Median time from opening a recurring queue to its first intended row action falls by 20% in crossover sessions. Measure 7-day reuse among people who saved a view.

<a id="g07"></a>

## G07 · Synthetic query fixtures for preview and tests

**App builder maintaining connected queries** — Builders need to exercise an error, empty dataset or destructive action repeatedly without provisioning accounts, changing a staging dataset or cleaning up external writes.

**Current ToolJet behavior.** The Preview panel inspects raw/structured responses. The server dispatches actual connector runs. Platform test fixtures do not give app authors a reusable synthetic response in their own app. [frontend/src/AppBuilder/QueryManager/Components/Preview.jsx:238](../frontend/src/AppBuilder/QueryManager/Components/Preview.jsx#L238) · [server/src/modules/data-queries/service.ts:385](../server/src/modules/data-queries/service.ts#L385)

**Comparator and demand.** Retool Apps beta runs behavior tests against synthetic function data with network access disabled. Windmill can replace a flow step with a pinned output. Neither requires ToolJet to build a second test runner. Independent WebDriver and workflow authors need mocks; Aiera describes a retention consideration for testing overall. Fixture-specific ToolJet reach unmeasured. [BR01](09-sources.md#br01) · [BR02](09-sources.md#br02) · [BR05](09-sources.md#br05) · [BW03](09-sources.md#bw03) · [BW02](09-sources.md#bw02) · [rt1122](09-sources.md#rt1122)

**MVP.** Define version-scoped synthetic success, empty and failure fixtures. Add a distinct preview-only data path ahead of connector dispatch. Expose the same format to existing browser-testing discovery.

**Architecture.** For the prototype keep hand-authored fixtures in the builder session. For team reuse persist versioned metadata with size limits and builder permissions. Never automatically retain production responses. Released viewer execution must not honor client fixture flags.

**Hosting, permissions and compatibility.** Ship the synthetic preview in the shared query path where supported. A license may govern the existing test runner, but fixture mode itself should need no cloud-only service. Clear fixtures on identity or version change.

**Dependencies and verification.** Preview/runtime separation; align browser-testing and React Builder owners. Agree the contract with the existing testing and React Builder owners. Test zero connector calls, event order, resource permission checks, nested queries and export/import. Enable separately in self-hosted deployments. The AI browser testing track was paused. Use its existing authority boundary; no live connector access for the AI browser.

**Effort and decision.** M, 4–8 engineer-weeks. Every supported fixture path makes zero external writes. Pilot builders reproduce at least three previously costly failure cases and halve setup time versus staging-data preparation.

<a id="g05"></a>

## G05 · Keyboard entry across editable table cells

**Operations specialist or team lead** — Data-entry staff repeatedly switch between keyboard and mouse to edit adjacent fields. Separate requests span 2023 and 2026.

**Current ToolJet behavior.** Native rows handle click selection. Editors have local controls but the native grid lacks a uniform commit-and-advance contract across types and virtualized rows. MUI DataGrid is a keyboard-capable pack alternative; verify whether its editing contract fits the installed app. [frontend/src/AppBuilder/Widgets/NewTable/_components/TableData/_components/TableRow.jsx:34](../frontend/src/AppBuilder/Widgets/NewTable/_components/TableData/_components/TableRow.jsx#L34) · [frontend/src/AppBuilder/Widgets/NewTable/_components/TableData/TableData.jsx:122](../frontend/src/AppBuilder/Widgets/NewTable/_components/TableData/TableData.jsx#L122) · [packs/mui/src/components/DataGrid.tsx:545](../packs/mui/src/components/DataGrid.tsx#L545)

**Comparator and demand.** Retool builders describe Tab-driven entry on an older table generation. Appsmith’s public requests show continued friction. Test the MUI DataGrid pack first for new ToolJet apps. Two distinct Appsmith issue authors across 2023 and 2026, plus separate Retool keyboard-entry reports. Unknown installed native-grid reach. [B11](09-sources.md#b11) · [B12](09-sources.md#b12) · [B13](09-sources.md#b13) · [B14](09-sources.md#b14) · [wm40](09-sources.md#wm40) · [MUIkey](09-sources.md#muikey)

**MVP.** Start with text and numeric cells. Enter starts or commits, Tab and Shift-Tab move to the next editable cell, Escape cancels. Announce row and column and restore focus after a virtualized row remounts.

**Architecture.** Keep focus keyed by row ID and column ID at the table level. No server or schema change. Respect read-only fields and validation, and use the existing pending edit/save path.

**Hosting, permissions and compatibility.** Common native viewer change, no database migration. Render or scroll only the next needed virtual cell; rely on the original server mutation permissions. Existing pack apps retain their own keyboard contracts.

**Dependencies and verification.** Native edit/commit and virtual focus ownership; verify pack migration cost. Test keyboard-only and screen reader tasks, cell errors, hidden and pinned columns, IME composition and the last loaded row. Preserve native Tab escape from the grid and existing mouse behavior.

**Effort and decision.** M, 3–5 engineer-weeks. Keyboard-only operators finish a 20-cell task with no focus traps and at least 20% less time than baseline, without increasing incorrect writes.

<a id="g02"></a>

## G02 · Group table rows with counts

**Operations specialist or team lead** — Operations leads need to see how many records are in each queue without maintaining a separate component or pre-aggregated query.

**Current ToolJet behavior.** The native table supports expandable detail rows. Its flat row model has no grouping key or group aggregate. One ToolJet builder reports using a third-party component. [frontend/src/AppBuilder/Widgets/NewTable/_hooks/useTable.js:63](../frontend/src/AppBuilder/Widgets/NewTable/_hooks/useTable.js#L63) · [frontend/src/AppBuilder/Widgets/NewTable/_components/TableData/TableData.jsx:122](../frontend/src/AppBuilder/Widgets/NewTable/_components/TableData/TableData.jsx#L122)

**Comparator and demand.** Retool Classic groups rows by a column. Appsmith’s responsive alpha exposes collapsible groups and numeric aggregates over client data. Internal #4806 documents the third-party workaround. #4819 is a title-only duplicate candidate. Independent Retool users use or ask about grouping. [I4806](09-sources.md#i4806) · [I4819](09-sources.md#i4819) · [B01](09-sources.md#b01) · [B02](09-sources.md#b02) · [B03](09-sources.md#b03) · [B04](09-sources.md#b04)

**MVP.** Add one group field, collapsible group headers and count for client-loaded rows. Reuse TanStack grouping and render synthetic group headers outside editable record handling.

**Architecture.** No API or DB change for the MVP. Apply filters before computing counts. Do not include group headers in changesets, selection or row actions. Window grouped rows and cap work for very high cardinality.

**Hosting, permissions and compatibility.** Use shared native-table code in CE, EE and Cloud. No schema migration. Suppress aggregates that imply totals beyond the loaded dataset; grouping cannot reveal fields a user could not already read.

**Dependencies and verification.** Native row identity and grouped virtualization. Depend on stable column and row identities. Existing tables render unchanged when grouping is unset. Test null groups, filtered counts, collapse focus, virtual scrolling, row actions and large datasets.

**Effort and decision.** M, 4–7 engineer-weeks. At least three pilot teams retire custom grouping for one live work queue each, with count parity against the source data and no material scroll regression.

<a id="g08"></a>

## G08 · Break down query time in the builder

**App builder maintaining connected queries** — When an app feels slow, builders cannot readily tell whether the delay is in a connector, in transit or in client-side transformation. Guessing which query to optimize wastes time.

**Current ToolJet behavior.** The runtime debugger and preview expose logs and data. Operator-side histogram instrumentation exists. The checked UI does not present an attributable per-run stage breakdown. The status response already carries queryRunTimeMs and request timestamps; surface those first. [frontend/src/AppBuilder/_stores/slices/queryPanelSlice.js:684](../frontend/src/AppBuilder/_stores/slices/queryPanelSlice.js#L684) · [frontend/src/AppBuilder/QueryManager/Components/Preview.jsx:174](../frontend/src/AppBuilder/QueryManager/Components/Preview.jsx#L174) · [server/src/otel/audit-metrics.ts:123](../server/src/otel/audit-metrics.ts#L123) · [server/src/modules/data-queries/services/status.service.ts:37](../server/src/modules/data-queries/services/status.service.ts#L37)

**Comparator and demand.** Retool’s console separates runs on a timeline and its performance guide teaches latency triangulation. UI Bakery exposes duration and results for action steps. Independent UI Bakery and Retool builders diagnose event versus manual or cached run timing. Operator telemetry is a separate surface. [BR03](09-sources.md#br03) · [L02](09-sources.md#l02) · [L37](09-sources.md#l37) · [rt1124](09-sources.md#rt1124) · [ui59](09-sources.md#ui59)

**MVP.** Attach a run ID and monotonic start/end marks in the builder. Show end-to-end time first, then connector and transformation spans where measured. Label other time as unclassified.

**Architecture.** Add optional timing metadata to authenticated preview results with no query text, payloads or credentials. No DB change in the MVP. Keep sample buffers bounded and timing disabled or minimal for viewers.

**Hosting, permissions and compatibility.** Basic client timing should also work on a self-hosted instance without a trace collector. Extra spans must tolerate missing headers and legacy connectors. Do not record SQL, tokens or response content.

**Dependencies and verification.** Existing query status, debugger and cache timing semantics. Coordinate existing cache instrumentation and OpenTelemetry work. Avoid subtracting unsynchronized client and server clocks. Test cached, failed, aborted, concurrent and retried runs with known timing ranges.

**Effort and decision.** M, 3–5 engineer-weeks. At least 4 of 5 builders correctly identify the slow stage in a blinded exercise. Keep median preview overhead below the pre-agreed instrumentation budget.

<a id="g06"></a>

## G06 · Map CSV columns during database import

**Workspace data administrator and operations lead** — Data admins receive supplier files with business headings. Renaming a source spreadsheet before every upload adds setup time and makes incorrect mappings hard to spot.

**Current ToolJet behavior.** ToolJet DB supports bulk writes and template headers. The import validator expects a subset of target column names. A ToolJet customer confirmed the write modes and specifically asked for on-the-fly mapping. [frontend/src/TooljetDatabase/Drawers/BulkUploadDrawer/index.jsx:38](../frontend/src/TooljetDatabase/Drawers/BulkUploadDrawer/index.jsx#L38) · [server/src/modules/tooljet-db/services/tooljet-db-util.service.ts:635](../server/src/modules/tooljet-db/services/tooljet-db-util.service.ts#L635)

**Comparator and demand.** Dataverse imports accept a source-to-target column map. Budibase highlights unmatched headers on existing-table import, which is useful for the preflight step. One relayed ToolJet customer tested upsert, update and insert and requested mapping. Microsoft documents the comparator. [I4496](09-sources.md#i4496) · [BP01](09-sources.md#bp01) · [buCSV](09-sources.md#bucsv)

**MVP.** Preview headers and five sample rows, map each source header to a writable field or Skip, and show duplicate targets and missing required fields before submit.

**Architecture.** Reuse the existing insert/update/upsert service. Normalize header mappings server-side against authorized schema, bound file and sample sizes, and keep rows out of telemetry. Add an optional mapping object to the upload request, without a schema migration.

**Hosting, permissions and compatibility.** Keep the same request and validation behavior for CE/self-hosted and licensed Cloud. Mapping is per upload. Memory is bounded by the preview sample plus the current parser chunk.

**Dependencies and verification.** Bulk upload validator and TJDB redesign owner. Coordinate the drawer with the TJDB redesign. Leave exact-match imports on the current path. Test quoted delimiters, duplicate headings, Unicode, generated columns, compound keys and transactional failure.

**Effort and decision.** M, 3–6 engineer-weeks. At least 80% of pilot imports with renamed headers succeed on the first upload, with zero silent column drops or writes to unmapped fields.

<a id="g10"></a>

## G10 · Select a worksheet in File Picker

**Builder and front-line operator** — An implementation team receives onboarding workbooks with configuration distributed across four or more tabs. The current parser returns the first one.

**Current ToolJet behavior.** processXls uses the already installed XLSX parser and selects the first worksheet. The reported workaround is to restructure the incoming workbook. The comparator is a scripted or ingestion workflow. ToolJet demand rests on one detailed first-person report. [frontend/src/AppBuilder/Widgets/FilePicker/helpers/fileProcessing.js:39](../frontend/src/AppBuilder/Widgets/FilePicker/helpers/fileProcessing.js#L39) · [packages/widget-definitions/src/widgets/filepicker.js:1](../packages/widget-definitions/src/widgets/filepicker.js#L1)

**Comparator and demand.** A Retool community implementation selects an Excel worksheet by name in JavaScript. Microsoft Power Query offers a worksheet navigator in its ingestion flow. Neither establishes a native Retool picker property. One ToolJet builder reported onboarding with four or more tabs. Retool community shows an explicit scripted sheet choice. [T5026](09-sources.md#t5026) · [RTxlsx](09-sources.md#rtxlsx) · [MSxlsx](09-sources.md#msxlsx)

**MVP.** Expose sheet names and an optional sheet name or index. Parse only the selected sheet and return the familiar row array. Report a missing sheet before a downstream query runs.

**Architecture.** Use the existing browser parser and file-size checks. Keep the first sheet as the default. No API, schema or new dependency. Never execute formulas or render workbook cells as HTML.

**Hosting, permissions and compatibility.** Identical browser implementation across editions. Preserve the first worksheet for old app definitions. Benchmark peak memory on a lower-spec client before supporting multi-sheet output.

**Dependencies and verification.** Bundled XLSX parser and existing File Picker shape. Test xls/xlsx, empty and hidden sheets, localized names, multiple uploaded files, absent names and bounded memory. Confirm spreadsheet values are never collected as telemetry.

**Effort and decision.** S, 1–2 engineer-weeks. A pilot team can complete a multi-tab onboarding import without altering the supplier workbook. Compare completion and memory to the single-tab baseline.

<a id="g22"></a>

## G22 · Inspect a structured mutation without writing data

**App builder maintaining connected queries** — A builder reviewing a structured update or delete needs to see the intended target and filter before trying the query against a real system.

**Current ToolJet behavior.** The existing response preview normally runs the query. ToolJet DB already represents structured operations, tables and filters separately. This opportunity concerns those operations only. [server/src/modules/data-queries/service.ts:385](../server/src/modules/data-queries/service.ts#L385) · [frontend/src/AppBuilder/QueryManager/Components/Preview.jsx:238](../frontend/src/AppBuilder/QueryManager/Components/Preview.jsx#L238)

**Comparator and demand.** Retool Classic previews the generated write in SQL GUI test mode. Raw SQL testing there executes. This distinction supports a bounded structured-operation preview. Retool builder wants to see generated GUI SQL; separate workflow author reports side-effect cleanup. Exact demand for ToolJet DB inspect mode is inferred. [BR09](09-sources.md#br09) · [BR10](09-sources.md#br10) · [BR02](09-sources.md#br02)

**MVP.** Add Inspect operation beside Run for structured updates and deletes. Render the normalized operation, field list and predicate from the same prepared representation used by execution. Label unknown runtime bindings.

**Architecture.** Reuse the operation normalizer or expose a pure prepare step. No writes, extra count query or SQL migration. Apply read permissions to resource metadata, redact values by default, and do not suggest an exact affected-row count.

**Hosting, permissions and compatibility.** The CE ToolJet DB path can host the MVP. EE environments must resolve the authorized target in the selected environment. A successful inspection makes no guarantee about affected rows or subsequent write permission.

**Dependencies and verification.** One shared structured operation normalizer. Prove serialization parity with actual requests before offering this in production. Test empty predicates, nulls, nested filters, missing parameters and zero outbound mutations. Existing Run is unchanged.

**Effort and decision.** S, 1–3 engineer-weeks. In pilot tasks, builders identify all unfiltered update/delete examples before executing, with no side effects in inspect mode.

<a id="g09"></a>

## G09 · Download filtered enterprise audit events

**Enterprise administrator or compliance analyst** — An administrator assembling an incident or compliance timeline needs to hand over a bounded set of events with the same filters as the audit screen.

**Current ToolJet behavior.** Enterprise audit service has filtered pagination and resource discovery. The checked controller exposes reads without a filtered download route. [server/ee/audit-logs/controller.ts:19](../server/ee/audit-logs/controller.ts#L19) · [server/ee/audit-logs/service.ts:95](../server/ee/audit-logs/service.ts#L95)

**Comparator and demand.** Budibase’s paid admin screen downloads the audit events matching its filters. Appsmith documents a self-hosted MongoDB-to-external-service recipe. Retool users asked for portable audit logs and described a sales timeline; external destinations are adjacent. Budibase ships filtered downloads. [L35](09-sources.md#l35) · [bu251](09-sources.md#bu251) · [as49](09-sources.md#as49)

**MVP.** Provide a dated CSV export for the current workspace, time range and selected filters. Show the range, included fields and a maximum size before download.

**Architecture.** Reuse the existing audit permission, license and filter parser. Stream or page on a stable timestamp/ID cursor with a fixed upper bound. Log the export itself and exclude policy-restricted metadata. No new table for synchronous capped exports.

**Hosting, permissions and compatibility.** Reuse the existing audit entitlement and administrative role in both hosting models. Keep existing retention boundaries. Export over the filtered, authorized relation, never the underlying audit store directly.

**Dependencies and verification.** Enterprise audit read policy and stable pagination. Keep cloud and licensed self-hosted implementations identical. Test tenant isolation, formula-like strings, concurrent events, timezone boundaries, redacted fields and cap errors. Audit export is episodic; verify the buyer’s reporting cycle.

**Effort and decision.** S, 2–4 engineer-weeks. For a fixed filter set the exported event IDs match the audit query, including across page boundaries. Pilot administrators complete an evidence request without manual page copying.

<a id="g24"></a>

## G24 · Scroll to a loaded table row from an action

**Operations specialist or team lead** — An operator returning to a selected record after searching or paging needs to locate its row without manually scanning a long viewport. A UI Bakery user described scripting DOM scrolling for this job.

**Current ToolJet behavior.** Native pagination can scroll the virtualizer. Page navigation and row selection exist. The native action list does not expose a stable scroll-to-record command for an already loaded row. [frontend/src/AppBuilder/Widgets/NewTable/_components/Footer/_components/Pagination/Pagination.jsx:100](../frontend/src/AppBuilder/Widgets/NewTable/_components/Footer/_components/Pagination/Pagination.jsx#L100) · [packages/widget-definitions/src/widgets/table.js:633](../packages/widget-definitions/src/widgets/table.js#L633)

**Comparator and demand.** Retool Classic exposes scrollToRow separately from selectRow. UI Bakery users report using DOM scrolling to approximate this interaction. One UI Bakery reporter describes a repeated long-table scroll and a DOM workaround. Retool offers a direct method. [L05](09-sources.md#l05) · [rt145](09-sources.md#rt145)

**MVP.** Add a scrollToRow action for a loaded stable row key or current-page index. Use the row model and virtualizer; do not change selection. Report a miss when the requested row is not loaded.

**Architecture.** Frontend only. Reuse the table's own virtualizer and data identity. No API or migration. Avoid raw DOM selectors and do not make an unrequested server page fetch.

**Hosting, permissions and compatibility.** No edition gate or write permission is needed beyond access to rows already loaded. Do not search across unauthorized pages. Confirm bounded work at maximum supported page size.

**Dependencies and verification.** Stable loaded-row identity and virtualizer readiness. Test filtered, missing, virtualized and pinned-column cases, page transitions, keyboard focus and old apps. Verify the method after the virtualizer has measured the row.

**Effort and decision.** S, 1–2 engineer-weeks. Users reach a target in a long grid without manual scrolling in at least 8 of 10 timed tasks, with selection preserved.

<a id="g13"></a>

## G13 · Create a self-referencing ToolJet DB relation

**Workspace data administrator and operations lead** — A builder modeling an org chart or subtasks needs a parent row in the same table. One ToolJet reporter explicitly considered moving to another platform over this limitation.

**Current ToolJet behavior.** The foreign-key UI excludes the current table. The promotion code already excludes the table itself from prerequisite resolution. Generic SQL is an adjacent path for experienced users. [frontend/src/TooljetDatabase/Forms/TableKeyRelations.jsx:94](../frontend/src/TooljetDatabase/Forms/TableKeyRelations.jsx#L94) · [server/ee/tooljet-db/services/tooljet-db-promote.service.ts:374](../server/ee/tooljet-db/services/tooljet-db-promote.service.ts#L374)

**Comparator and demand.** NocoBase’s main-source tree collection stores a parent reference to the same collection. Dataverse provides hierarchical self-referencing relationships. One 2026 ToolJet reporter cited subtasks and org charts and considered switching. No switch was observed. [T16493](09-sources.md#t16493) · [Ntree](09-sources.md#ntree) · [BP02](09-sources.md#bp02)

**MVP.** Allow choosing the current existing table and compatible target key. Show the referential action, nullable root behavior and effects of deletion; support preview and promotion between environments.

**Architecture.** Reuse the existing FK API and DDL migration sequence. Check identifier resolution per environment. A self-FK enforces reference existence, not an acyclic tree; do not imply hierarchy validation.

**Hosting, permissions and compatibility.** Enable the existing-table editor where CE permits DDL. EE requires promotion and branch-aware regression checks as well. The user’s table gains a constraint only on explicit confirmation; no platform migration.

**Dependencies and verification.** Portable table identity and promotion replay. Coordinate with table promotion fixes. Test null roots, invalid references, delete restrictions, seed replay and rollback across two environments. Existing tables are untouched until the user creates a key.

**Effort and decision.** M, 2–5 engineer-weeks. Pilot builders create and promote a working hierarchy without raw SQL, with identical FK metadata in both environments.

<a id="g21"></a>

## G21 · Named input scenarios for workflow testing

**Automation owner** — An automation owner maintains a happy path, missing-input case and failure case by repeatedly editing the same test input.

**Current ToolJet behavior.** The enterprise workflow editor has typed inputs, current overrides and past executions. A recent PR searches execution inputs. These do not provide named synthetic cases with a stable contract. [frontend/ee/modules/Workflows/WorkflowInputs/workflowInputUtils.js:79](../frontend/ee/modules/Workflows/WorkflowInputs/workflowInputUtils.js#L79) · [frontend/ee/modules/Workflows/hooks/useExecuteWorkflow.js:205](../frontend/ee/modules/Workflows/hooks/useExecuteWorkflow.js#L205)

**Comparator and demand.** Windmill stores reusable test inputs and can populate a test from a past run. ToolJet need only retain synthetic, explicitly named cases for the proposed pilot. Windmill users reuse inputs and ask about lost context. Demand for named synthetic cases in ToolJet is indirect and unvalidated. [BW01](09-sources.md#bw01) · [BW04](09-sources.md#bw04) · [BW05](09-sources.md#bw05) · [BW06](09-sources.md#bw06) · [BT09](09-sources.md#bt09)

**MVP.** Let a builder save, label and load hand-authored typed inputs into the test panel. Loading a scenario must never execute the workflow.

**Architecture.** Prototype import/export of bounded synthetic JSON. If pilots reuse scenarios, persist version-scoped cases behind workflow-edit permission. Never promote run-history payloads automatically. No schema migration for the file/session pilot.

**Hosting, permissions and compatibility.** Licensed workflow deployments share the editor; keep exported test inputs separate from real execution histories. Version-scoped shared persistence would require an additive schema phase and retention controls.

**Dependencies and verification.** Typed workflow inputs and #19269 boundaries. Align with workflow input schema and history search. Test missing fields, schema edits, empty values, tenant isolation and older workflows on enterprise cloud and self-hosted configurations.

**Effort and decision.** S, 2–4 engineer-weeks. Pilot developers reproduce three distinct scenarios in half the baseline setup time. Count cases reused on a different day.

<a id="g12"></a>

## G12 · GraphQL schema-aware query completion

**App builder maintaining connected queries** — Builders who know their endpoint but do not remember nested fields must repeatedly switch to an external schema browser.

**Current ToolJet behavior.** The GraphQL connector runs queries and accepts variables. Its operations manifest selects a generic code hinter. The inspected client and connector paths do not load an endpoint schema for suggestions. [plugins/packages/graphql/lib/operations.json:8](../plugins/packages/graphql/lib/operations.json#L8) · [plugins/packages/graphql/lib/index.ts:1](../plugins/packages/graphql/lib/index.ts#L1)

**Comparator and demand.** Retool’s GraphQL connector can introspect an authorized schema and use it for autocomplete and type checks. A ToolJet GraphQL user requests schema suggestions. Two reactions add interest, not two confirmed customers. [T4443](09-sources.md#t4443) · [rtgraphql](09-sources.md#rtgraphql)

**MVP.** Add an opt-in schema browser and completion for fields, arguments and variables. Show why a schema is unavailable and leave ordinary queries usable.

**Architecture.** Issue an authorized, bounded introspection request through the connector under the same resource identity. Cache briefly by workspace, environment, source and credential scope. No durable schema storage for the MVP.

**Hosting, permissions and compatibility.** On self-hosted installations route the request through the configured network and credential context. A disabled GraphQL introspection policy remains authoritative. Do not store schemas across credentials.

**Dependencies and verification.** Credential-scoped schema access and editor completion hooks. Reuse connector authentication and editor completions. Test disabled introspection, different role schemas, large types, stale cache and no exposure to viewers. No migration for old definitions.

**Effort and decision.** M, 3–6 engineer-weeks. Reduce median time to author a valid nested query in a paired task by 25%, while negative authorization cases always withhold the schema.

<a id="g16"></a>

## G16 · Validate one step of a long form

**Builder of intake applications** — Builders split long forms across tabs and recreate the logic for when a user may continue. Operators often discover a missed field late.

**Current ToolJet behavior.** ToolJet has Form submit validation, Steps and conditional visibility. The inspected Form contract aggregates the form. Hidden-field handling is already under active work. [frontend/src/AppBuilder/Widgets/Form/Form.jsx:268](../frontend/src/AppBuilder/Widgets/Form/Form.jsx#L268) · [packages/widget-definitions/src/widgets/steps.js:1](../packages/widget-definitions/src/widgets/steps.js#L1)

**Comparator and demand.** Budibase validates only the displayed form step. Windmill’s legacy Stepper accepts a step validation function. Retool and UI Bakery also offer wizard/stepper composition. One ToolJet request for paginated forms. Step-scoped validation is an inferred solution; validate the smaller action first. [I3857](09-sources.md#i3857) · [bu106](09-sources.md#bu106) · [bu151](09-sources.md#bu151) · [rt73](09-sources.md#rt73) · [ui108](09-sources.md#ui108)

**MVP.** Add an action to validate an explicit field group and focus its first invalid field. Make Next follow that result. Reuse existing components and existing validation rules.

**Architecture.** Frontend-only MVP with optional stable component IDs for groups. Persist group definitions as additive app metadata, no SQL schema change. Full submission must still enforce the final validation policy.

**Hosting, permissions and compatibility.** Common widget metadata can represent groups across editions. A hidden field or control is never an authorization check; the receiving application must still validate writes. Avoid traversing every page on each keystroke.

**Dependencies and verification.** Hidden/nested field work and final submission semantics. Build after hidden-field and nested-form fixes. Test nested containers, hidden steps, Enter/Back navigation, schema-generated children, stale IDs and old forms.

**Effort and decision.** M, 3–6 engineer-weeks. Reduce late validation failures in a pilot multi-step form by 20% without raising incomplete submissions.

<a id="g14"></a>

## G14 · Field-level change history for ToolJet DB records

**Workspace data administrator and operations lead** — Support and operations staff need to answer who changed one business record and what value changed. App definition history and general activity logs answer different questions.

**Current ToolJet behavior.** The native database routes rows through PostgREST and other write paths. Platform audit events and app history exist. No native opt-in record timeline with before/after fields was identified in the inspected paths. [server/src/modules/tooljet-db/services/postgrest-proxy.service.ts:1](../server/src/modules/tooljet-db/services/postgrest-proxy.service.ts#L1) · [server/ee/audit-logs/service.ts:28](../server/ee/audit-logs/service.ts#L28)

**Comparator and demand.** NocoBase offers a record history surface. Budibase documents building a separate audit table and automation, illustrating the work a native control could remove. Two independent NocoBase discussions ask about accountability/history; before/after values are explicit in one. Budibase documents a workaround. [L30](09-sources.md#l30) · [L31](09-sources.md#l31) · [L32](09-sources.md#l32) · [bu6](09-sources.md#bu6)

**MVP.** Pilot one table and an explicit field allowlist. Show timestamp, operation, authorized actor and redacted changes on a record. Start with attributable ToolJet writes.

**Architecture.** Evaluate transactionally coupled capture in the tenant DB, with trusted actor context and a restricted history API. Scope snapshot retention and field-level access, index record/time, and measure amplification before enabling by default anywhere.

**Hosting, permissions and compatibility.** An EE design-partner pilot is an assumption. Self-hosting needs retention limits, sizing and purge tooling. Cloud needs per-workspace quotas. Decide entitlement separately from the transaction and redaction design.

**Dependencies and verification.** Authenticated change attribution, write-path coverage and retention. Map raw SQL, API and bulk writes before promising coverage. Label unsupported actors/sources. Migrate additively, opt tables in individually, test rollback, secrets masking, cross-tenant reads, erasure and high-write workloads.

**Effort and decision.** L, 8–16 engineer-weeks. In two design partners, reconstruct ten agreed record changes from history in under two minutes each, with complete authorized-path coverage and a bounded storage cost.

<a id="g23"></a>

## G23 · Export all matching rows across server pages

**Operations specialist or team lead** — Operations teams need the entire filtered report. Exporting the current page can silently produce an incomplete handoff. Other builders run a second query or select rows manually.

**Current ToolJet behavior.** The browser exporter sees loaded rows. Server-pagination apps can bind a custom download handler. Filtering the loaded array and exporting an explicit selection are already separate jobs. [frontend/src/AppBuilder/Widgets/NewTable/_utils/exportData.js:27](../frontend/src/AppBuilder/Widgets/NewTable/_utils/exportData.js#L27) · [packages/widget-definitions/src/widgets/table.js:633](../packages/widget-definitions/src/widgets/table.js#L633) · [server/src/modules/tooljet-db/services/postgrest-proxy.service.ts:1](../server/src/modules/tooljet-db/services/postgrest-proxy.service.ts#L1)

**Comparator and demand.** Power Apps model-driven static worksheets can include all pages of the current view. Appsmith’s alpha instead documents the loaded-row boundary when pagination is server-side. Two distinct Retool requests for export across server pages; Budibase discussion asks for filtered data without manual selection. [L15](09-sources.md#l15) · [L41](09-sources.md#l41) · [MSexport](09-sources.md#msexport) · [B04](09-sources.md#b04) · [L53](09-sources.md#l53)

**MVP.** Start with read-only ToolJet DB table bindings and bounded CSV. Offer Current page and All matching records, with the chosen scope and count explicit. Application authors opt in.

**Architecture.** Create an authorized export job against an allowlisted read operation and caller identity. Stream ordered keyset pages to short-lived storage. Limit rows, duration and concurrent jobs; recheck permission when downloading. No automatic replay of arbitrary app queries.

**Hosting, permissions and compatibility.** Start where a supported worker and download store exist. Document self-hosted storage requirements, cleanup and quotas. Skip all-pages export where a stable consistent read cannot be supplied.

**Dependencies and verification.** Authorized exportable read operation, bounded jobs and storage. Requires deterministic sorting, snapshot semantics and a configured download store. Add a small export-job table only if existing job records cannot enforce retention. Test permission changes mid-job, cancellation, retries, expired links, concurrent writes and cloud/on-prem storage.

**Effort and decision.** L, 6–12 engineer-weeks. For bounded exports, row IDs match a reference read under the same filters and snapshot. Pilot teams retire their parallel export query without a material increase in DB load.

<a id="g19"></a>

## G19 · Navigate a calendar from another component

**Builder and front-line operator** — A scheduler selects an appointment or date elsewhere and needs the calendar to show that day without using the toolbar again.

**Current ToolJet behavior.** Date and view bindings and manual navigation exist. The checked native calendar has no registered action that atomically navigates to a date and view. [frontend/src/AppBuilder/Widgets/Calendar/Calendar.jsx:181](../frontend/src/AppBuilder/Widgets/Calendar/Calendar.jsx#L181) · [packages/widget-definitions/src/widgets/calendar.js:74](../packages/widget-definitions/src/widgets/calendar.js#L74)

**Comparator and demand.** Retool Classic exposes default date and view settings. The comparator establishes the interaction vocabulary; the case for one atomic action comes from the ToolJet request. One internal request specifies a month-to-day event-driven switch. Retool supports date/view settings; exact atomic parity is unverified. [I1895](09-sources.md#i1895) · [rt86](09-sources.md#rt86)

**MVP.** Add a navigateTo(date, view) component action calling the same state update as toolbar navigation. Report an invalid date or unsupported view clearly.

**Architecture.** Use existing date normalization, state and event dispatch. No backend, API or schema migration. Avoid double-firing date change on the next render.

**Hosting, permissions and compatibility.** All editions can reuse the native event calendar. No migration. Parsing dates uses the app’s existing locale rules; navigation delegates to local state with no background data access unless the app already handles its events.

**Dependencies and verification.** Native calendar view/date state contract. Test DST boundaries, invalid input, date formats, hidden toolbar and two calendars on one page. Leave default bindings and current navigation unchanged.

**Effort and decision.** S, 1–2 engineer-weeks. Reach the correct date and view with a single external selection in all supported-view pilot tasks.

<a id="g17"></a>

## G17 · Restrict Tree Select choices to leaves

**Builder and front-line operator** — Users assigning an item to a product category should be able to expand a branch without selecting an invalid parent.

**Current ToolJet behavior.** The native tree has cascade and independent selection, per-node disabled flags and exposed leaf outputs. Builders can prepare each node themselves. A leaf-only user-selection policy would remove that transformation. Ant Design Cascader covers single-leaf paths. The outstanding case is multiple checked leaves. [frontend/src/AppBuilder/Widgets/TreeSelect/TreeSelect.jsx:116](../frontend/src/AppBuilder/Widgets/TreeSelect/TreeSelect.jsx#L116) · [frontend/src/AppBuilder/Widgets/TreeSelect/useTreeSelect.js:130](../frontend/src/AppBuilder/Widgets/TreeSelect/useTreeSelect.js#L130)

**Comparator and demand.** Appsmith’s classic TreeSelect chooses a single option from a hierarchy. This is adjacent evidence only. ToolJet’s own Cascader already serves the single-leaf variant. One ToolJet request spans selection count and eligible depth. Demand specifically for multi-select leaves remains unvalidated. [I1993](09-sources.md#i1993) · [as460](09-sources.md#as460)

**MVP.** Add a selection-policy option to the native tree. Let parent nodes expand by mouse or keyboard while excluding them from the selected values. Keep current defaults.

**Architecture.** Use existing child metadata at selection time. No API, storage or schema change. Preserve custom disabled items and keep old tree definitions readable.

**Hosting, permissions and compatibility.** Keep the policy optional in the shared widget definition. No platform migration. Traverse only the interacted branch as far as needed and keep disabled nodes out of actionable values.

**Dependencies and verification.** Confirm native multi-leaf workflow beyond the available Cascader. Test single/multiple, lazy or empty children, filtered trees, programmatic defaults, screen reader focus and dynamically replaced branches.

**Effort and decision.** S, 1–2 engineer-weeks. In a category-assignment pilot, every successful submission contains permitted leaf IDs without a builder-side node transformation.

<a id="g20"></a>

## G20 · Display recurring calendar events

**Builder and front-line operator** — A scheduling app needs individual occurrences to render a repeating event. The original ToolJet request supplies no deployment or recurrence frequency.

**Current ToolJet behavior.** The native calendar maps each supplied start/end pair to a displayed event. No rule expansion is applied there. [frontend/src/AppBuilder/Widgets/Calendar/Calendar.jsx:11](../frontend/src/AppBuilder/Widgets/Calendar/Calendar.jsx#L11) · [packages/widget-definitions/src/widgets/calendar.js:1](../packages/widget-definitions/src/widgets/calendar.js#L1)

**Comparator and demand.** Retool Classic documents recurring event changesets in its calendar integration. The exact recurrence input format and editing policy must be evaluated separately. Old ToolJet issue with a reaction and no concrete deployment example. Demand unvalidated pending a scheduling cohort. [T1528](09-sources.md#t1528) · [rt86](09-sources.md#rt86)

**MVP.** Support a bounded read-only weekly pattern in a visible date interval with exception dates. Keep a stable series ID and timestamp for each displayed occurrence.

**Architecture.** Add optional widget data keys. Expand on demand and cap the number of occurrences, with no server or database change. Keep single events on the existing path.

**Hosting, permissions and compatibility.** Keep expansion local and bounded to the visible range across hosting modes. No new scheduled worker. Validate unknown rules as unsupported to prevent unbounded expansion or misleading occurrences.

**Dependencies and verification.** Real scheduling examples and timezone rules. Confirm customer patterns before choosing a rule format. Test timezone transitions, exclusions, malformed inputs, multi-day items, horizon limits and legacy events.

**Effort and decision.** M, 3–6 engineer-weeks. Validate the prototype against two real scheduling use cases and zero incorrect occurrences across agreed DST examples before scheduling production.
