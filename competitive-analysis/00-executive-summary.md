# Competitive feature gaps and product roadmap

**Start with multi-column sorting, then test whether operators return to a saved table view.** The first removes a documented workaround with a small change to the native Table. The second addresses the more valuable recurring job of reopening a queue exactly as someone left it. In parallel, give builders a safe way to exercise failures before a release. ToolJet already has query preview, audit logs, version reviews and workflow execution. The high-value gaps sit in what happens during the next edit, the next shift or the next incident.

| Study boundary | Result |
|---|---:|
| Competitors examined | 12 (6 primary, 6 secondary) |
| Feature-level comparison rows | 154 |
| Retained opportunities with a code-verified product gap | 20 |
| Missing on the specified ToolJet surface | 5 |
| Partially implemented on the specified surface | 15 |
| Implemented, overlapping or already-tracked initiatives removed from new-build consideration | 29 |
| Quick-win options | 15 (13 implementation or pilot slices, 2 discovery improvements) |

The five missing capabilities are a grouped row model in the native Table, schema-aware completion in the GraphQL editor, synthetic responses in app query preview, opt-in record-level field history in ToolJet DB and recurrence expansion in the native event Calendar. Evidence that a capability is absent is separate from evidence that enough customers need it. Calendar recurrence in particular is a watch item.

## Ten recommendations

The recommendation order incorporates dependencies and the cost of learning. The numeric model favors a cheap localized change. Discovery can start before the engineering delivery window.

| Order | Opportunity | Why fund or test it | Priority score¹ | MVP effort |
| --- | --- | --- | --- | --- |
| 1 | **G03** · Sort a table by multiple columns | Fewer custom sorts; faster routine decisions. [I1750](09-sources.md#i1750) · [B15](09-sources.md#b15) · [rt46](09-sources.md#rt46) · [L51](09-sources.md#l51) · [L52](09-sources.md#l52) | 49.5 | 1–2 ew |
| 2 | **G01** · Personal saved table views | Faster return to recurring queues; repeated use and retention. [B06](09-sources.md#b06) · [B07](09-sources.md#b07) · [B08](09-sources.md#b08) · [L33](09-sources.md#l33) · [RTpref](09-sources.md#rtpref) | 45.0 | 4–7 ew |
| 3 | **G07** · Synthetic query fixtures for preview and tests | Faster iteration with fewer unintended writes; supports enterprise confidence in releases. [BR01](09-sources.md#br01) · [BR02](09-sources.md#br02) · [BR05](09-sources.md#br05) · [BW03](09-sources.md#bw03) · [BW02](09-sources.md#bw02) · [rt1122](09-sources.md#rt1122) | 47.9 | 4–8 ew |
| 4 | **G05** · Keyboard entry across editable table cells | Higher throughput and keyboard accessibility for data entry. [B11](09-sources.md#b11) · [B12](09-sources.md#b12) · [B13](09-sources.md#b13) · [B14](09-sources.md#b14) · [wm40](09-sources.md#wm40) · [MUIkey](09-sources.md#muikey) | 45.6 | 3–5 ew |
| 5 | **G02** · Group table rows with counts | Shorter time to review a queue; remove third-party grid maintenance. [I4806](09-sources.md#i4806) · [I4819](09-sources.md#i4819) · [B01](09-sources.md#b01) · [B02](09-sources.md#b02) · [B03](09-sources.md#b03) · [B04](09-sources.md#b04) | 43.3 | 4–7 ew |
| 6 | **G08** · Break down query time in the builder | Lower diagnosis time and fewer escalations. [BR03](09-sources.md#br03) · [L02](09-sources.md#l02) · [L37](09-sources.md#l37) · [rt1124](09-sources.md#rt1124) · [ui59](09-sources.md#ui59) | 42.7 | 3–5 ew |
| 7 | **G06** · Map CSV columns during database import | More successful first imports and faster activation. [I4496](09-sources.md#i4496) · [BP01](09-sources.md#bp01) · [buCSV](09-sources.md#bucsv) | 29.9 | 3–6 ew |
| 8 | **G10** · Select a worksheet in File Picker | More onboarding workbooks usable as supplied. [T5026](09-sources.md#t5026) · [RTxlsx](09-sources.md#rtxlsx) · [MSxlsx](09-sources.md#msxlsx) | 32.9 | 1–2 ew |
| 9 | **G22** · Inspect a structured mutation without writing data | Safer activation of write-backed apps. [BR09](09-sources.md#br09) · [BR10](09-sources.md#br10) · [BR02](09-sources.md#br02) | 36.1 | 1–3 ew |
| 10 | **G09** · Download filtered enterprise audit events | Enterprise audit evidence with less administrator effort. [L35](09-sources.md#l35) · [bu251](09-sources.md#bu251) · [as49](09-sources.md#as49) | 32.4 | 2–4 ew |

¹ Weighted impact is on a 100-point scale. Priority is that impact discounted for confidence and divided by the square root of effort. Values above are priority. The [scored register](04-feature-gap-register.csv) contains all eight inputs, impact, confidence and priority.

## What the demand evidence changes

- **Grid navigation and queue restoration have independent reports.** Two Appsmith authors requested keyboard-driven cell entry three years apart. Retool and NocoBase builders describe reapplying filters or writing persistence themselves. Forest Admin’s Elevo case documents actual operational use of team views. Personal cross-device views in ToolJet still need a cohort test. [B11](09-sources.md#b11) · [B12](09-sources.md#b12) · [B07](09-sources.md#b07) · [B08](09-sources.md#b08) · [L33](09-sources.md#l33) · [BF03](09-sources.md#bf03)
- **Existing ToolJet customers identified exact boundaries.** One customer tested import modes successfully and wanted field mapping. Another reported a third-party workaround for grouped rows and regarded that workaround as acceptable. A third considered switching over self-referencing tables. These cases are stronger evidence for the problem than competitor inventories. None establishes volume or a completed switch. [BT02](09-sources.md#bt02) · [I4806](09-sources.md#i4806) · [BT01](09-sources.md#bt01)
- **Release confidence has an adoption signal.** A Retool evaluator described external mocks and difficult handoff. Aiera’s engineering lead described testing as strengthening the internal case to stay. That supports an isolated fixture pilot. It does not supply a ToolJet renewal rate or justify a second browser-testing program. [BR01](09-sources.md#br01) · [BR04](09-sources.md#br04) · [BR05](09-sources.md#br05) · [BR06](09-sources.md#br06)
- **Mobile offline is valuable to a different cohort.** NHS Property Services describes offline frontline inspection use. ToolJet has native mobile initiatives, and the shipping status of an offline write/sync contract could not be established. Ask field teams about conflict resolution before allocating a separate roadmap line. [NHS](09-sources.md#nhs) · [B33](09-sources.md#b33)

## First 30 days and strategic investments

Use the first sprint for **G03 multi-column sort, G10 worksheet selection, and G24 scroll to a loaded row**. The combined estimate is 3–6 engineer-weeks. **G08 elapsed-time display** is the fourth quick win if capacity permits. **G22 no-write mutation inspection** is next. Validate the diagnostic in a time-boxed task, and check that inspect mode cannot send a mutation. [Quick wins and acceptance checks](07-quick-wins.md)

Three larger investments deserve a design partner. **G01 private table views** targets repeat operator engagement. **G07 synthetic query fixtures** targets reliable app changes and provides a data contract for testing across builders. **G14 per-record field history** targets investigations in otherwise opaque business data. G14 begins with a retention and write-amplification study. Its adoption evidence is external, so the long-term allocation is conditional. [Roadmap](06-product-roadmap.md) · [Engineering assessments](05-technical-assessment.md)

## Scoring and decision rules

Each dimension is 1–5. Customer demand, task frequency, existing reach, retention, acquisition, builder productivity, differentiation and strategic alignment receive 25%, 20%, 15%, 10%, 10%, 10%, 5% and 5%. **Weighted impact = Σ(weight × rating) / 5**, using whole percentage weights. **Priority = impact × confidence / √effort**. High, medium and low confidence map to 1, 0.75 and 0.5. XS, S, M, L and XL map to 1–5. The CSV is sorted by numeric priority; the recommended-priority column preserves the decision order.

- Demand 1–2 denotes a hypothesis, title-only or adjacent report. A 3 is an explicit narrow case. A 4 requires convergent evidence or an observed workaround with corroboration. Reserve 5 for broad, direct evidence. The frequency score estimates how often an *eligible* customer encounters the task; reach estimates the size of that cohort. Neither score is a measured ToolJet percentage.
- For frequency, 1 is exceptional, 3 periodic and 5 repeated within an active session. For reach and business outcomes, 1 is narrow/weak, 3 applies to a defined segment, and 5 would affect a broad core workflow. Retention, acquisition and productivity ratings are engineering/product judgments. No causal lift is asserted.
- Confidence combines implementation certainty and demand transferability. High requires corroborated first-person evidence and a checked local boundary. Medium includes older direct cases or an adjacent comparator. Low covers a thin or indirect use case. Unvalidated items have exploratory scores only and a discovery gate. No score awards demand or frequency for competitor count.
- A single well-specified ToolJet intake failure moves G06 ahead of larger cross-platform opportunities. G07 begins with a contract pilot while the filter and query-dispatch owners finish adjacent work. G09 remains enterprise-scoped. G17, G20 and G21 require confirmation that the proposed slice solves the observed job. [Demand ranking](03-customer-demand-analysis.md) · [Sequencing overrides](06-product-roadmap.md)

## Critical review and evidence limits

The final pass challenged the strongest ideas against other widget families, private implementations, open PRs and recently merged release branches. It removed per-user pins, selected-row export, browse-only Kanban cards and returned map addresses as standalone projects. It also removed filtered downloads, default filters, generic workflow approvals, query caching, role preview and version comparison. A customer who already chose a different grid may be better served by pack discovery. Reconfirm the need for native keyboard editing on an existing app before funding the compatibility work. [Numbered exclusion ledger](01-tooljet-capability-inventory.md#existing-and-active-initiatives-removed-from-consideration)

The review used a detached 26 November 2026 root checkout at `72f84e3047f2c7909dc989e24a7144ce33d95759` and separately identified EE checkouts. It inspected code, tests, configurations and tracker records without running a tenant or a competitor deployment. Production flags, distributor versions, feature usage, support volume, pipeline losses and retention cohorts were unavailable. Treat proposal metrics as experimental targets. Re-test each selected slice on an actual supported release before sprint commitment. This is an internal planning packet with private implementation references. [Snapshot and maturity](01-tooljet-capability-inventory.md) · [Validation plan](08-validation-plan.md) · [Sources](09-sources.md)
