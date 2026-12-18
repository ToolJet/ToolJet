// legacy-3.21.58: 3.21.58 rows have a NULL branch until cleanup; delete the legacy arms once 3.21.58 upgrades run blocking-only.
// SQL: `column` is on the branch bound to `:param`. A NULL-branch row counts as on the default branch, so it
// matches unless `:param` names a non-default branch (a NULL param still matches it). `legacyRowFilter`
// narrows which NULL rows qualify.
export function onBranch(column: string, param: string, legacyRowFilter?: string): string {
  const notFeatureBranch = `NOT EXISTS (SELECT 1 FROM organization_git_sync_branches legacy_wb WHERE legacy_wb.id = :${param} AND legacy_wb.is_default = false)`;
  const legacyRow = [`${column} IS NULL`, legacyRowFilter, notFeatureBranch].filter(Boolean).join(' AND ');
  return `(${column} = :${param} OR (${legacyRow}))`;
}

// Workflow versions are never legacy rows: before the data phase they have no name or slug for an app read to match.
function isNotWorkflowVersion(appVersionAlias: string): string {
  return `EXISTS (SELECT 1 FROM apps legacy_app WHERE legacy_app.id = ${appVersionAlias}.app_id AND legacy_app.type <> 'workflow')`;
}

// onBranch for app_versions.
export function appVersionOnBranch(alias: string, param: string): string {
  return onBranch(`${alias}.branch_id`, param, isNotWorkflowVersion(alias));
}

// app_versions on the default branch, joined to its branch as `branchAlias`.
export function appVersionOnDefaultBranch(alias: string, branchAlias: string): string {
  return `(${branchAlias}.is_default = true OR (${alias}.branch_id IS NULL AND ${isNotWorkflowVersion(alias)}))`;
}

// ORDER BY this ASC: a backfilled row wins over its legacy NULL-branch twin.
export function nullBranchLast(column: string): string {
  return `${column} IS NULL`;
}

// JOIN condition for `apps.appVersions` aliased `appVersions` in a query on `apps`, binding `:branchId`: the one version row per app.
// One row per app is what lets LIMIT/OFFSET page by app; joining every version row makes pages short and repeat apps.
export function singleAppVersionOnBranch(): string {
  return `appVersions.id = (
    SELECT av_pick.id FROM app_versions av_pick
    WHERE av_pick.app_id = apps.id AND ${onBranch('av_pick.branch_id', 'branchId')}
    ORDER BY ${nullBranchLast('av_pick.branch_id')}, av_pick.is_stub ASC, av_pick.updated_at DESC, av_pick.id ASC
    LIMIT 1
  )`;
}
