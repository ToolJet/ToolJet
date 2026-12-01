# App Builder test contract

The goal is meaningful regression protection for `frontend/src/AppBuilder/**`.

## Widget test gate

Every PR runs the `Widget test gate` check (`.github/workflows/widget-test-gate.yml`). It looks only
at the PR's diff, so widgets without tests today never fail on their own:

- Changed widget code (`src/AppBuilder/Widgets/**`, `packages/widget-definitions/src/**`; stylesheets
  and docs excluded) needs an added or changed test: anything under `__tests__/`, a `*.spec.*` file,
  or a Cypress spec under `cypress-tests/cypress/e2e/`. The `no-tests-needed` label waives this for
  refactors, copy, and styling; say why in the PR description.
- A key added to a widget definition (`properties`, `styles`, `events`, `exposedVariables`,
  `actions`, `validation`, `others`) must be mentioned by name in a test the PR adds or changes, or be
  listed with a reason in [widget-test-exclusions.json](widget-test-exclusions.json) (`"*"` applies to
  every widget). The label does not waive this.

Run it locally from the repository root against the merge-base with `origin/main` (fetch it first):

```
npm --prefix frontend run check:widget-tests
npm --prefix frontend run check:widget-tests -- --base <ref>
```

Rules and their spec: `widgetTestGate.js`, `__tests__/widgetTestGate.spec.js`.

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
