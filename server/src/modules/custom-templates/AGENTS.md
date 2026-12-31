# custom-templates module

Lets users save an app version as a **Custom template**: a stored copy of its export bundle that shows in the template
gallery next to the built-in templates and creates apps from the copy (`/api/custom_templates`). Built-in templates
stay in `templates/` (see `../templates/AGENTS.md`); this module owns only the database-backed ones.

## Domain terms

- **Custom template** — a row in `custom_templates` (metadata) plus one in `custom_template_definitions` (the bundle).
- **Scope** — a template always belongs to one workspace; there is no instance-wide scope (keeps Cloud simple).
- **Build mode** — `metadata.buildMode`, `visual` or `code`, copied from the source app; drives the gallery tag.

## Key files

| File | Role |
|---|---|
| `controller.ts` | list, save, update, delete, `:id/apps` (create app), `:id/default-name`, `:id/plugins`, `apply-mode`, `apply` (template onto an existing app, used by the AI chat `@` mention) |
| `service.ts` | permissions, export, save/update in one transaction, definition loading, Cloud gate |
| `template-metadata.ts` | pure: gallery metadata from a bundle, secret-looking-value warnings, handle slug |
| `ability/` | coarse gate only (builders and up); per-template rules live in the service |
| `module.ts` | binds the edition's `ImportExportResourcesService` / `TemplatesService` to the CE classes (see below) |

## Edition split

- All logic is CE; there is no `server/ee/custom-templates/`. `module.ts` does not use `getProviders` for its own
  files, because an EE run would look for a file that does not exist.
- The service injects the CE `ImportExportResourcesService` and `TemplatesService`. In EE those are different classes,
  so `bindEditionClass` aliases the CE token to the edition class (and does nothing in CE, where they are the same).

## Invariants & gotchas

- The template is a copy. Updating it replaces the bundle and metadata (no history); apps already created are untouched.
  `id` and `handle` never change on update. `updated_by` records the last builder to replace it.
- Rows are never edited in place otherwise. `tooljet_version` is stored with the bundle and put back before import, so
  the importer upgrades old bundles like built-in ones; a bundle from a newer version is refused on save and on create.
- Only table structure is stored (`include_tjdb_schema`), never rows. Credentials are never exported.
- Update: any builder of the workspace (the ability gate) with edit access to the source app, so the list shows
  `created_by_name` and `updated_by_name`. Delete (`canManage`): the creator or a workspace or super admin;
  `created_by` null means admins only.
- Build mode is `CodeModeSourceService.effectiveBuildMode`, not the app row: in EE a version with stored code is Code mode
  even when the app row says visual (a CLI `--source` upload). It decides the saved template's `buildMode` and whether
  a template may be applied.
- Export runs with `'file'` so a Code mode app's source travels with the template.
- Create-app goes through `TemplatesService.performFromDefinition` (git-sync lock, theme, plugins, import). It seeds
  sample rows only for built-in templates (it needs an `identifier`).
- `applyToApp` puts the template on an existing app (needs edit access, the same build mode, and the git sync edit
  guard on the version: a plan-locked workspace is read-only, and a synced default-branch draft under multi-branch
  sync can only change through a feature branch). `getApplyMode` says how:
  `new_version` adds a draft beside the existing versions; `replace_draft` (git sync on, one draft per branch) deletes
  the given draft and imports into its place in ONE transaction, keeping its name, git identity, branch and sync
  state. The replace loses the draft's content, so it throws 409 unless `confirmReplace` is passed. The importer
  reaches the app through a server-side `existingAppId` plus `createNewVersion`: an existing app loads with its editing
  version attached (`apps.subscriber`), so without `createNewVersion` the importer overwrites that version. Uploaded
  files can set neither key. The new version is found by its `co_relation_id`, not its name (the importer renames the
  version on feature branches). ToolJet Database tables an import already created are not rolled back with it. Over HTTP: `GET apply-mode`, `POST apply` (`confirm_replace` required in replace mode).
- Tests: the harness rolls back every test, so each test must create its own rows.

- Save and apply work with front-end apps only; workflows and modules are refused.
- Handles keep letters of any script and are made unique under a per-workspace advisory lock.
- Delete writes its own audit entry. The import strips `existingAppId` and `createNewVersion` from bundled modules too.

- A template applied to an existing app changes only the version it adds or replaces; a released version is never
  replaced. `updated_by` is empty until someone updates the template.

## Related modules

- `templates` — the shared create flow and the built-in templates.
- `import-export-resources`, `apps` — the export/import pipeline.
- `tooljet-db` — `InternalTableRepository.findTables` for the tables an app uses.
