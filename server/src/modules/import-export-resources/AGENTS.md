# import-export-resources module

Moves Apps (and Modules, Workflows, ToolJet Database tables) between Workspaces as JSON: the
dashboard's export, import and clone (`/api/v2/resources/*`), git-sync pulls, templates, and the
External API v2 app import/export. Coordinates app definitions and ToolJet Database schemas.

## Domain terms

- **Definition** — an exported resource: `{ appV2: <app, versions, pages, queries, data sources…> }`
  plus `tooljet_version`. Import accepts it with or without the `appV2` wrapper.
- **Version gate** — a definition from a newer ToolJet than the server is refused (dashboard 400, v2 422).
- **Declared variable** — name-keyed initial-value definition in app settings or page variables.
- **Import bundle** — exported apps/modules plus optional ToolJet Database schemas.

## Key files

| File | Role |
|---|---|
| `controller.ts` | Dashboard routes: `export`, `import` (`ResourceCountGuard`, `ImportVariablesGuard`), `clone` |
| `resources.controller.v2.ts` | CE stub; EE `ee/import-export-resources/resources.controller.v2.ts` serves `POST /api/v2/ext/workspaces/:w/apps/import` and `GET …/apps/:appIdentifier/export` |
| `service.ts` | `ImportExportResourcesService`: `export`, `import` (takes a `manager`; workspace-scoped import orchestration), `clone` (via export/import); v2 `importResourceV2(workspace, dto, user, type)` and `exportResourceV2(app, query, user)` |
| `guards/import-variables.guard.ts` | validates original import bodies before Nest transforms or strips keys |
| `guards/v2-import-variables.guard.ts` | `asV2ImportVariablesGuard(type)`: the same guard on v2 import routes; its 400 carries the route's `INVALID_*_DEFINITION` code |
| `../../helpers/import-variable-validation.helper.ts` | shared import-only variable shape/scope/cycle preflight |
| `ability/app/` | CASL for import/export/clone; export checks create + edit per exported app type, read from `tj_export_app_types` (body ids, or `tj_app` for v2) |
| `ability/data-source/` | Import and clone also need data source create |
| `dto/v2.ts` | `ImportResourceV2Dto`, `ExportResourceV2QueryDto`, `ExportResourceV2ResponseDto` |

## Edition split

- EE `ee/import-export-resources/service.ts` extends the CE service (EE app import/export and ToolJet Database services); EE extends the controller too. Module and external-API import routes reuse the preflight guard.
- v2 routes exist only in EE; CE answers 404.

## Invariants & gotchas

- Validate the entire app/module bundle before importing any tables or apps. A later invalid definition must not leave earlier resources behind.
- Import variable validation is mandatory, independent of the general app-validation report/enforce mode. Accept missing, null, or object maps; reject malformed maps, reserved names, invalid entries, module page declarations, and static cycles with contextual errors.
- ID-keyed development definitions never shipped. Reject them explicitly; do not re-key entries, drop fields, or default malformed flags. Older released export schemas without declared variables remain supported.
- Guards must run before `ValidationPipe`, which strips prototype-related keys. Do not move this check into DTO transforms or controller bodies.
- Never evaluate imported JavaScript. Static dependency parsing does not prove dynamic property-name references or runtime-created dependencies.
- Keep direct version/page saves and copy-only paths outside this import-only policy.
- **v2 import** builds the dashboard's `ImportResourcesDto` and calls `import(...)` in one transaction. v2-only
  rules live in `importResourceV2`: the definition must describe one resource of the route's type with a
  name (400 `INVALID_APP_DEFINITION` / `INVALID_MODULE_DEFINITION` / `INVALID_WORKFLOW_DEFINITION`), at most one version (422 `MULTIPLE_VERSIONS_NOT_SUPPORTED`), and pass
  the version gate (422 `INCOMPATIBLE_EXPORT_VERSION`). Only `definition.appV2` is passed on: the wrapper's
  `existingAppId` would import into an existing app. Name collisions are the dashboard's, remapped to 409.
  The three v2 import routes (apps, workflows, modules) run `asV2ImportVariablesGuard` last, after auth,
  workspace, resource and permission guards; it parses `{ definition }` and matches the v2 module URL.
- **v2 export** exports one version (`version_id`, else `VersionRepository.findExportVersion`'s latest;
  unknown → 404) through `export(...)` with `'file'`, as the dashboard export, so a Code mode app's stored code
  rides in `appV2.codeMode` and the v2 import restores it. It then shapes the response: plain JSON, encrypted data source option
  values and credential ids stripped (nested modules too), `tooljet_version` stamped. No ToolJet Database tables.
- One v2 controller hosts every app type: each route names its type with `@V2AppType`, and
  `V2AppGuard` (class level, before the permission guard) resolves `:appIdentifier` /
  `:moduleIdentifier` / `:workflowIdentifier` into `tj_app`. Workflows have routes and keys here (`IMPORT_WORKFLOW_V2`
  audited `workflow.imported`, `EXPORT_WORKFLOW_V2`), sharing the app predicates; module import/export
  live in the `modules` v2 controller (the dashboard's are `ModulesController`), calling the same v2 methods with `type`.
- `ResourceCountGuard` picks the licence limit from the definition's type; a v2 definition without one counts as an app. The workflow import route wraps it in `asV2WorkflowLicence` (unlicensed workflows → 451, the dashboard keeps 404).
- Feature keys `IMPORT_APP_V2` (audited `app.imported`) and `EXPORT_APP_V2` (read) set `skipAuditLogs`.

## Related modules

- `apps` — `AppImportExportService` does the per-app work (shared definition importer, nested modules, reference remapping); `AppsRepository.findByIdentifier`, `dto/v2` response shape.
- `tooljet-db` — table / database schema import/export.
- `app-validation` — general rules, separate from mandatory import-variable preflight.
- `external-apis` — v2 guards and rules; `audit-logs` — `app.imported`.
