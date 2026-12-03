# modules module

The `/api/modules` endpoints for **Modules**: reusable App Builder building blocks that other apps embed through a `ModuleViewer` component. A module is an `apps` row with `type = 'module'`; it shares the app tables, services and versioning with front-end apps. This NestJS module only adds the module-scoped routes, their feature keys and their CASL permissions. (Not to be confused with a NestJS module: see `/UBIQUITOUS_LANGUAGE.md`.)

## Domain terms

- **Module** — `App` with `type = APP_TYPES.MODULE`. Consumers reference it by `co_relation_id` in `ModuleViewer.properties.moduleAppId`.
- **Module permissions** — `moduleCreate` / `moduleDelete` on the group, plus per-module edit (`editableAppsId`, `isAllEditable`) under `userPermission[MODULES.MODULES]`.

## Key files

| File | Role |
|---|---|
| `module.ts` | Registers the edition's controller and reuses the apps services (`AppsService`, `ValidAppGuard`). |
| `modules.controller.ts` | CE stub: create throws "not implemented". |
| `constants/feature.ts` | Feature keys → license (`LICENSE_FIELD.MODULES`), audit keys, public-app handling. |
| `ability/guard.ts` | Rejects non-module targets, resolves the module ids an export or clone body names, then runs `AbilityGuard`. |
| `ability/index.ts` | `FeatureAbilityFactory`; `requestedModuleIds()` reads ids from an export/clone body. |

## Edition split

- EE override: `server/ee/modules/modules.controller.ts` implements create, update, delete, clone, export and import.
- Every feature is license-gated on `LICENSE_FIELD.MODULES`.

## Invariants & gotchas

- `/api/modules` acts on modules only. A front-end app or workflow id returns 404 (guard); a create or import payload whose type is not `module` returns 400 (controller). Apps and workflows have their own routes, permissions and count limits.
- `UPDATE_MODULE` and `DELETE_MODULE` set `shouldNotSkipPublicApp`: a public module is viewable without sign-in, not editable.
- `body.app` is an array for export and clone (`[{ id }]`) but an object for update (`{ name }`). Read ids through `requestedModuleIds()`, never `body.app.map`.
- Export and clone both need `moduleCreate` plus edit on each named module, matching `/v2/resources/export` and `/v2/resources/clone`. Create and import need only `moduleCreate`.
- Ownership and per-module edit are resolved against `request.tj_app` when the ability is built. CASL class-level checks ignore rule conditions, so the factory never emits conditional rules.

## Tests

- Ability: `test/modules/modules/unit/modules-ability.spec.ts`.
- Endpoints (EE): `ee/test/modules/modules/e2e/modules.spec.ts`.

## Related modules

- `apps` — services, `ValidAppGuard`, and the delete-in-use check (`AppsUtilService.checkModuleInUseByApps`).
- `import-export-resources` — the export, import and clone implementation.
- `group-permissions` — where module permissions are granted.
