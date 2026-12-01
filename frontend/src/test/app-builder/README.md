# App Builder test contract

The goal is meaningful regression protection for `frontend/src/AppBuilder/**`.

## Widget test gate

Every PR runs the `Widget test gate` check (`.github/workflows/widget-test-gate.yml`). It looks only
at the PR's diff, so widgets without tests today never fail on their own:

- Changed widget code (`src/AppBuilder/Widgets/**`, `packages/widget-definitions/src/**`; stylesheets
  and docs excluded) needs an added or changed test **of that widget**: a test under
  `frontend/src/AppBuilder/`, `frontend/src/test/app-builder/` or
  `cypress-tests/cypress/e2e/happyPath/appbuilder/` whose path has a folder or file named after the
  widget (`Widgets/Tabs/__tests__/…`, `Rating/__tests__/StarRating.spec.jsx`,
  `components/button/….cy.js`). A widget is named by its `Widgets/` folder or file and by its
  definition's file name and `component`, plus `RUNTIME_WIDGET_ALIASES` in `widgetTestGate.js` where a
  folder or file name differs (`ToggleV2` → ToggleSwitchV2); a spec fails when a new one has no alias.
  Shared code (lowercase `Widgets/` entries, `BaseComponents`,
  definition helpers such as `utils.js`) accepts any of those App Builder tests. The
  `no-tests-needed` label waives this rule for refactors, copy, and styling; say why in the PR
  description.
- A key added to a widget definition (`properties`, `styles`, `events`, `exposedVariables`,
  `actions`, `validation`, `others`) must be mentioned by name, outside comments, in a changed test of
  that widget, or be listed with a reason in [widget-test-exclusions.json](widget-test-exclusions.json)
  (`"*"` applies to every widget). Keys are read by importing the definition at the base and the
  head, so formatting and spreads don't matter. The label does not waive this.

The gate checks that a test of the widget changed and names the new key. It cannot tell whether that
test exercises the behavior, so a green gate does not mean the change is tested; that is for the
reviewer.

Run it locally from the repository root against the merge-base with `origin/main` (fetch it first):

```
npm --prefix frontend run check:widget-tests
npm --prefix frontend run check:widget-tests -- --base <ref>
```

Rules and their spec: `widgetTestGate.js`, `__tests__/widgetTestGate.spec.js`; definition loading:
`loadWidgetDefinitions.js`, `__tests__/loadWidgetDefinitions.spec.js`.

Widgets backfilled under the earlier contract process keep a frozen
`frontend/ee/test/app-builder/widgets/<Widget>/TESTING.md`: reference notes on intended behavior and
past decisions, not a gate. Existing `[<Widget>-…]` scenario IDs in test titles can stay; new tests
don't need them.

## Supported seams

Before creating a spec, follow the placement and naming conventions in
[Frontend unit tests](../README.md#conventions): `*.spec.[jt]s(x)`, with Unit specs directly in the
colocated `__tests__/` directory and integration specs in its `integration/` subdirectory.

- Pure Jest calls an exported deterministic product API.
- Store integration uses the real composed App Builder store through `AppBuilderTestSession.store.act`
  and `store.read`. Standalone stores are read-only through `store.read(selector, { store })`;
  `'grid'` is the editor grid store.
- RTL renders the smallest production UI boundary with real providers, store, resolver, bindings,
  events, and `RenderWidget` where widget integration is the behavior.
- Contract tests use immutable inputs and an independent semantic oracle.
- Cypress owns complete browser journeys, real geometry and computed CSS, routes, persistence,
  access, Editor/Viewer transitions, and cross-surface behavior.

Control only genuine boundaries when needed: HTTP through MSW, time, generated IDs, browser geometry,
observers/media, storage, edition selection, and documented third-party adapters. `capabilities.dnd`
is the one provider capability: it mounts the REAL react-dnd `DndProvider` that `AppBuilder.jsx`
supplies in production, which `AppCanvas/Container` requires — any widget rendered as a
sub-container child (a Form field, a ListView row) throws `Expected drag drop context` without it.
Enable it instead of injecting a container's context by hand. Do not mock App
Builder modules, services, stores, selectors, hooks, or child components. Do not use raw store
mutation, direct singleton-store reads in test bodies, fixed sleeps, generated CSS selectors when a
public query exists, internal call-order assertions, or snapshots without an approved oracle.

## Writing an integration test

Inspect the registered definition, runtime, shared harness, and overlapping tests. Arrange through builders or supported harness seeding, act through an accessible
interaction or public component action, and assert semantic DOM or public store/action results.
Let `AppBuilderTestSession` own rendering and cleanup.
