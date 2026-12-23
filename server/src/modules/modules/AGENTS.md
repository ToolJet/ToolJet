# modules module

Routes and permissions for **Modules** (reusable app building blocks; `apps.type = 'module'`, licensed by `LICENSE_FIELD.MODULES`). Most module logic lives in the apps module; this module owns the `/modules` routes and the module ability.

## Domain terms

- **Module Pin** — the version a `ModuleViewer` stores: the draft sentinel when `moduleVersionId.value` is the sentinel (a stale `versionName` beside it is ignored, as the ModuleViewer does), else `moduleVersionId.versionName` if non-empty, else `moduleVersionId.value` (a `module_reference_id`, a legacy version id, a legacy name, the draft sentinel, or empty). Read as stored; never resolved at runtime by the dependents lookup.
- **Dependent** — an app or module with a non-stub version holding a `ModuleViewer` whose `moduleAppId.value` is the module's `co_relation_id`.

## Key files

| File | Role |
|---|---|
| `modules.controller.ts` | CE stubs: every route throws `NotImplementedException` (501) |
| `ability/index.ts` | `FeatureAbilityFactory`: create/import/clone, delete, update, export, list-dependents rules |
| `dependents.service.ts` | `GET :id/dependents`: scope, version options, and page decoration |
| `dependents.repository.ts` | `moduleViewersSql` (the shared `ModuleViewer` scan, also used by the module list's Used in count in `apps/dashboard/queries.ts`), the per-module scan (one row per app and pin), SQL dependents page, stub count, pin-to-version lookup |
| `dependents.pin.ts` | `classifyPin` (version / draft / unpinned) and `resolvePins` (pin-to-version match: a version runtime serves from the default branch first, then the requested branch, then the default branch, then any) |
| `delete-guard.ts` | `findModuleConsumerNames` / `findModuleVersionConsumerNames`: the module and module-version delete guards, on the dependents lookup |
| `dto/dependents.dto.ts` | Query (`type` is `app` or `module`; `workflow` is a 400) and response DTOs |

## Edition split

- The routes sit behind `IModulesController`: CE ships a stub that denies them, EE implements them. The dependents scan (`ModulesDependentsService`) is shared code, so the CE delete check can reuse it.
- Every feature in `constants/feature.ts` is gated by `LICENSE_FIELD.MODULES`. A CE or unlicensed caller gets the denial `POST /modules` gets.

## Invariants & gotchas

- `GET /api/modules/:id/dependents?branch_id&scope=all&version&type&search&page&page_size` needs `LIST_MODULE_DEPENDENTS` (same rule as update: admin, all-editable, edit grant on the module, owner; never end users). `ValidAppGuard` accepts any app or a slug, so the service re-reads the module by id, workspace and `type = 'module'` (404 otherwise): a front-end app can share a module's `co_relation_id`.
- Scope is the caller's branch (default when absent; `appVersionOnBranch`), or every branch with `scope=all`. The default-branch scope also holds consumers on a branch where the module has no saved version of its own: they fall back to the default-branch module. Stub versions are skipped; `summary.unhydrated` counts stub front-end and module apps in scope (never listed), with the same default-branch fallback as the hydrated consumers: on the default branch, a stub on a branch where the module has no saved version of its own counts. The module itself never counts.
- Every read of `components.properties` goes through `readableJson`; one component with an escaped NUL otherwise fails the scan for the whole workspace.
- The controller serializes response DTOs at class level. `findModuleDependents` resolves distinct pins in SQL and uses `apps/dashboard/dependent-grouping.ts` to count and page one row per consumer ordered by name then id. The version options aggregate and total are independent of the page, including an empty page. `findModuleUses` remains the full per-pin lookup for delete guards. Keep `modulePinResolutionSql` aligned with `resolvePins`.
- One item per app. An app embedding several versions shows one pin: the one matching `version`, else the pin on the default branch, then the lowest. `version` matches a name, a reference id or the raw pin; draft and unpinned embeds always match. `version_options` ignore `version` but follow `type` and `search`, merge a name, a reference id and a legacy id of one version, count apps (an app on two versions counts on both), and keep a legacy name that matches no version (`reference_id: null`). Only a reference or legacy id that matches nothing is left out (it has no name). `summary.versions` is their number.
- A reference or legacy id that matches no version is `kind: 'version'` with `name: null`.
- `in_released_version`: an in-scope version that is the app's `current_version_id` embeds the module; always false for a feature branch. Item `branch_id` is where the use was found (default branch first, else the lowest id).
- `has_access` is `canEditInBuilder` (`apps/dashboard/actions.ts`) with deferred folder membership. Aggregate the use branch per app and pin before joining `folder_apps`; the displayed pin and branch determine the folder grant. No-access rows are still returned.
- Every module delete guard reads this lookup (`delete-guard.ts`), so a delete refuses exactly when the list is non-empty in the same scope. Scope = what the delete removes: a branch-scoped git delete checks that branch, any other delete checks every branch (`scope=all`). A version delete refuses on consumers whose pin resolves to that version (`scope=all&version=` items with `uses_version.kind='version'`); draft and unpinned embeds never block. Stub consumers never block.
- The git re-import and git pull orphan checks are separate and do not read this lookup.

## Related modules

- `apps` (`dashboard/actions.ts` access helper, `versions/module-ref.util.ts` pin semantics), `data-sources` (same dependents contract).
