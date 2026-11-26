# Platform roadmap for teams building in React Code Mode

Nine of the 20 opportunities in the existing register deliver value independently of any individual ToolJet widget. Four improve the managed query experience, three improve ToolJet Database, and two serve workspace administrators or workflow authors. React builders can choose their own UI while still relying on ToolJet for queries, data access and environments. The query proposals below apply when the app uses a ToolJet-managed query. Custom network calls made directly by React code fall outside that scope. [Capability inventory](01-tooljet-capability-inventory.md)

**Start with elapsed time in query preview (G08). Pilot synthetic query responses (G07) with a React team in parallel.** Timing makes a recurring diagnostic task easier in 0.5–1.5 engineer-weeks. Fixtures are the strongest larger opportunity in the filtered register. A builder can exercise a screen’s error or empty state repeatedly without changing a live data source. A second short build is inspecting a structured database update before executing it (G22). [Quick-win scopes](07-quick-wins.md) · [Customer demand](03-customer-demand-analysis.md)

## The nine opportunities

Estimates cover the full opportunity in engineer-weeks. Confidence and scores carry over from the original register. They reflect the available evidence across builder populations. Usage frequency and demand within the React Code Mode cohort still require measurement. [Scored register](04-feature-gap-register.csv)

| Area | Opportunity | What the customer gains | Demand evidence | Confidence | Score | Effort |
|---|---|---|---|---|---:|---:|
| Managed queries | [G08 · Query timing](05-technical-assessment.md#g08) | See elapsed time and outcome for the last preview. Add connector and transform timing if a single duration leaves the cause unclear. | Retool and UI Bakery builders investigated differences between slow and fast runs. | High | 42.72 | 3–5 |
| Managed queries | [G07 · Synthetic query responses](05-technical-assessment.md#g07) | Preview a React screen against a chosen success, empty or failure response with zero connector calls. Reuse the same cases in tests. | Independent test and workflow authors describe a need for mocks. ToolJet-specific reach is unmeasured. | High | 47.92 | 4–8 |
| Managed queries | [G22 · Inspect a database update](05-technical-assessment.md#g22) | See the target table, fields and filter before a structured ToolJet DB update executes. | A Retool builder wanted to inspect a generated write. A workflow author described cleaning up test writes. ToolJet-specific demand is inferred. | Medium | 36.06 | 1–3 |
| Managed queries | [G12 · GraphQL autocomplete](05-technical-assessment.md#g12) | Discover nested fields and arguments from the authorized endpoint schema inside the query editor. | A ToolJet GraphQL user explicitly requested schema suggestions. | Medium | 29.44 | 3–6 |
| ToolJet Database | [G06 · Map CSV headers on import](05-technical-assessment.md#g06) | Import a supplier file into existing columns without manually renaming its headers. This runs in the database import flow. | A relayed ToolJet customer request identified the mismatch after testing insert, update and upsert. | Medium | 29.88 | 3–6 |
| ToolJet Database | [G13 · Self-referencing relations](05-technical-assessment.md#g13) | Give a task a parent task or an employee a manager in the same table, with database-enforced references. | A ToolJet user cited subtasks and org charts and said they were considering switching platforms. | Medium | 27.71 | 2–5 |
| ToolJet Database | [G14 · Field-level record history](05-technical-assessment.md#g14) | Answer who changed a business record, when, and what the old and new values were. Start with selected fields on one table. | Two NocoBase discussions raised record accountability. Before-and-after values were explicit in one. | Medium | 27.75 | 8–16 |
| Enterprise administration | [G09 · Filtered audit export](05-technical-assessment.md#g09) | Hand over authorized workspace audit events for a chosen period and filters, across result pages. | Retool users requested portable audit events, including one request tied to a sales timeline. | Medium | 32.35 | 2–4 |
| Workflows | [G21 · Named test inputs](05-technical-assessment.md#g21) | Reload a saved set of synthetic arguments and explicitly choose when to run the workflow. | Windmill users describe reusing inputs and losing context. Demand for named cases in ToolJet is unvalidated. | Low | 20.51 | 2–4 |

## First decisions for planning

| Decision | Smallest useful increment | Evidence to collect before expanding |
|---|---|---|
| Ship query timing first · G08 | Show end-to-end elapsed time and outcome on the existing preview result. Verify that overlapping runs display the time for the result on screen. **0.5–1.5 engineer-weeks.** | Ask builders to diagnose slow previews with this number. Add stage timings when the total leaves a recurring question unanswered. |
| Pilot fixtures with a React builder · G07 | Hand-author one temporary failure response for a managed query used by a React screen. Keep it in the editor session. **1–2 engineer-weeks for the prototype.** | Verify the screen renders its real fallback, the connector receives zero calls, and a released app cannot activate the fixture. Observe whether the team reuses it on a second failure case. |
| Scope the next small build · G22 | Display the normalized target, changed fields and predicate of a structured ToolJet DB update. **1–3 engineer-weeks.** | Check that a builder can spot an unfiltered update and the inspected operation matches what execution would send. |
| Choose the next database increment by customer pain · G06 or G13 | For onboarding friction, pilot a single CSV header alias (**1–2 engineer-weeks**). For a team blocked on hierarchical data, verify same-table relations through creation and promotion (**2–5 engineer-weeks** for the feature). | Reuse an actual mismatched import file or reproduce the parent-child model with the reporting team. G13 has the clearest stated retention risk. |

G14 is the largest investment. Validate a real record investigation with a design partner and agree on retention, sensitive fields and access before allocating 8–16 engineer-weeks. G21 has the weakest demand evidence and can stay in discovery. [Technical assessments](05-technical-assessment.md) · [Validation plan](08-validation-plan.md)

## Deferred widget work

The 11 deferred items are native Table views, grouping, multi-column sorting, keyboard entry, all-matching-row export and scroll-to-row (G01, G02, G03, G05, G23, G24), File Picker worksheet selection (G10), Form step validation (G16), Calendar navigation and recurrence (G19, G20), and Tree leaf selection (G17). G23 could eventually use a shared export service, but the documented customer request and estimate concern the native Table. A general export API would need its own demand evidence. The original exclusions for work already shipped or in development also carry forward. [Original roadmap](06-product-roadmap.md) · [Inventory of existing work](01-tooljet-capability-inventory.md)
