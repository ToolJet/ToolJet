# lts-3.16 → v3.21.88-beta upgrade: migration audit TODO

Upgrade runs 42 schema + 45 data migrations (by filename, `origin/lts-3.16` vs `release/v3.21.88-beta`).

## Done

- [x] **TJDB migration B cloud license read** (`data-migrations/1793250001100-TjdbRolloutMigrationBEnvironmentAssignment.ts`):
  cloud used `LicenseTermsService.getLicenseTerms()` (HTTP to `ORGANIZATION_LICENSE_URL`, falls back to basic on
  failure → licensed workspace silently skipped, production TJDB data left in development). Now reads
  `organization_license` through the migration manager via new
  `LicenseInitService.getLicenseInstanceForMigrationCloud`. Branch: `fix/tjdb-migration-b-cloud-license`.

- [x] **Migrations in lts-3.16 missing on this branch** (investigated, no code change needed here):
  `1793000000000-AddDelimiterToSsoConfigOidcGroupSync` (lts PR #18799) and
  `1790600000000-BackfillSupabaseDatasourceConnectionType` (lts PR #18459) are LTS-only features, not on
  develop/main yet. Forward-port PR #18969 (`chore/merge-3.20.256-lts-main` → main, open, mergeable) carries both
  under the same filenames, and already rewrites the supabase backfill to `data_source_version_options` (the old
  table is dropped by `1773300000000`), same as the Salesforce/MSSQL backfills. Upgraded lts-3.16 DBs will skip both.
  - [ ] **Release gate**: #18969 must merge into main, then main into `release/v3.21.88-beta`, before this beta ships.
    Otherwise lts-3.16 users lose OIDC nested-claims/delimiter group sync and Supabase SQL-mode data sources on
    upgrade (the DB is fine: `delimiter` is a nullable varchar the old code ignores).

## Open
- [x] **Folder permission backfills unified** (commit `5b443958e0` on `fix/tjdb-migration-b-cloud-license`):
  `1784112436513` (workflow), `1784551394230` (module) and `1793250000600` (data source) now all give existing
  default groups exactly what `createDefaultGroups` gives a new workspace, on every plan and edition, with no
  licence check. Fixed in place, no corrective migration: environments already on v3.21.63+/v3.21.87+ betas keep
  their current rows. Pinned by `server/test/modules/migrations/e2e/folder-permission-backfills.spec.ts`.
  - Removed: module-folder plan check (basicplus counted as paid on cloud; any valid self-hosted licence counted as
    paid), and the Nest boot in that migration.
  - Changed: data-source-folder backfill no longer gives the default end-user group a row (new workspaces don't get
    one). If end users need the "restrict query run" control by default, add it to new-workspace seeding and the
    backfill together.
  - Fixed: the old workflow and module backfills overwrote create/delete flags an admin had changed on a re-run.
- [ ] **Runtime, not migration: free-plan hardcoded role has no folder entries for workflow/module/data-source
  folders** (`ee/ability/service.ts` `#getBasicPlanRole` builds only APP, DATA_SOURCE, WORKFLOWS, FOLDER). The
  permissions UI (`getBasicPlanGranularPermissions`) shows builders with "Edit folder" on workflow and module
  folders, but enforcement gives them no folder-level grant: they can create (all booleans are true) but can't
  rename others' folders, and don't see others' empty folders. Data-source access is unaffected (DATA_SOURCE isAll
  canConfigure covers it).
- [x] **Edited migrations that already ran** (42 files): dropped by decision, not reviewed.
- [ ] **Renamed migrations re-run** (checked, safe; keep as note): `BackfillMssqlDatasourceAuthType`
  1775059620510 → 1773229182001 (guarded by `NOT options ? 'auth_type'`), `BackFillBigQueryType`
  1776667054251 → 1773229178901 (`up()` is a no-op).
- [ ] **Not yet done**: full correctness review of the other ~75 new migrations, and a real upgrade run from a
  lts-3.16 DB snapshot (EE + cloud edition).
