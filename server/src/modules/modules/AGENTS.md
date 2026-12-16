# modules module

The `MODULES` NestJS module owns the write routes for **Modules** (apps of type `module`, reusable
building blocks embedded in other apps through ModuleViewer components): create, update, delete,
import, export and clone (`/api/modules/*`), plus External API v2 Modules. Module reads in the
dashboard go through the `apps` module (`GET /apps?type=module`).

## Domain terms

- **Module** — an `apps` row with `type = 'module'`; not a NestJS module (see `UBIQUITOUS_LANGUAGE.md`).
- **Module reference** — a ModuleViewer component whose `moduleAppId.value` is the module's `co_relation_id`.

## Key files

| File | Role |
|---|---|
| `module.ts` | Loads the CE or EE controllers and reuses the apps services (`AppsService`, `AppsUtilService`) |
| `modules.controller.ts` | CE stub; EE `ee/modules/modules.controller.ts` serves the dashboard routes |
| `modules.controller.v2.ts` | CE stub; EE `ee/modules/modules.controller.v2.ts` serves `/api/v2/ext/workspaces/:workspaceIdentifier/modules[/import \| /:moduleIdentifier[/export]]` |
| `ability/` | CASL: create/import/clone need `moduleCreate`; delete `moduleDelete` or ownership; update edit or ownership; export `moduleCreate` + edit |
| `constants/` | `FEATURE_KEY` (dashboard + `*_MODULE(S)_V2`), `FEATURES`, `audit-actions.ts` (`module.created\|imported\|updated\|deleted`) |

## Edition split

- Every route exists only in EE; CE answers 404. Dashboard features carry `LICENSE_FIELD.MODULES`.

## External API v2 (Modules)

- All seven routes sit in one MODULES controller, import and export included, because the dashboard's
  module import/export is `ModulesController` (MODULES licence, module CASL), not the
  import-export-resources routes the apps use.
- Guards: `ExternalApiAuthGuard`, `ExternalApiWorkspaceGuard`, `V2AppGuard` (`@V2AppType(MODULE)`,
  resolves `:moduleIdentifier` into `tj_app`, 404 when a PAT owner can't view it), `FeatureGuard` with
  `@RequireFeature(LICENSE_FIELD.MODULES)` (the dashboard's licence, checked for the path workspace),
  then `FeatureAbilityGuard`. v2 features carry `LICENSE_FIELD.EXTERNAL_API`.
- CASL shares each dashboard predicate (`can([CREATE_MODULE, CREATE_MODULE_V2, …])`). v2 export checks
  edit on the path module (`tj_app`) instead of body ids. List/get are open to every member: visibility
  is the 404 / list filter (`viewableAppIdsV2`).
- Service work is the apps v2 code with `type = MODULE`: `AppsService.createAppV2/listAppsV2/getAppV2/updateAppV2/deleteAppV2`,
  `ImportExportResourcesService.importResourceV2/exportResourceV2`. Delete calls `AppsService.deleteModule`,
  the dashboard's module delete (EE refuses a module still referenced by a ModuleViewer, then deletes).
- Identifiers: id, then name (`AppsRepository.findByIdentifier` skips slugs for non-app types); `search` matches the name only.
- DTOs: the apps `CreateSluglessAppV2Dto`/`UpdateSluglessAppV2Dto`/`SluglessAppV2ResponseDto` (`apps/dto/v2.ts`, the app shape without a slug), shared with Workflows v2.
- No licence-count guard: the dashboard counts neither created nor imported modules.
- Import runs `asV2ImportVariablesGuard(MODULE)` (the dashboard's `ImportVariablesGuard`; module page variables → 400 `INVALID_MODULE_DEFINITION`).
- Audit: target `module`, adapter `MODULE_AUDIT_ADAPTER` (`AppAuditAdapter`, fields `name`, `folder_id`; display name = name).
- **Open questions, resolved as dashboard behaviour**: name collisions 409 (create, PATCH, import); an
  import keeps the definition's version status (not forced to DRAFT); a folder move or a create with
  `folder_id` also needs the folder-app permission (see `apps/AGENTS.md`); the modules licence also gates the v2 reads; create accepts an optional
  `folder_id` (the audit spec records it on `module.created`).

## Related modules

- `apps` — `AppsService`, `AppsRepository`, `V2AppGuard`, the v2 app DTOs and `asV2AppConflict`.
- `import-export-resources` — `ImportExportResourcesService` import/export and the v2 definition DTOs.
- `folder-apps`, `folders` — folder placement (`folder_id`).
