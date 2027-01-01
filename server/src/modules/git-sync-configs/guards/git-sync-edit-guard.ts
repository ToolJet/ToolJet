import { BadRequestException, ForbiddenException } from '@nestjs/common';
import { once } from 'lodash';
import { AppVersionStatus } from '@entities/app_version.entity';

/**
 * A version is editable only while it is a DRAFT. Once it's saved (PUBLISHED) or RELEASED it becomes
 * an immutable snapshot — components/queries can no longer be added, updated or deleted on it; the
 * user must work on a draft instead. This is independent of git sync (it holds in git-off workspaces
 * too), so it runs before the git-specific checks.
 *
 * No-op when status is undefined (e.g. data source versions, which have no draft/published status).
 */
export function assertVersionEditable(status: AppVersionStatus | string | undefined): void {
  if (status !== undefined && status !== AppVersionStatus.DRAFT) {
    throw new BadRequestException('Cannot edit a saved version. Create a new version to make changes.');
  }
}

export interface GitSyncEditGuardParams {
  // From GitSyncConfigsUtilService.getDetails(organizationId):
  isGitSyncEnabled: boolean; // git sync configured AND licensed
  isMultiBranchingEnabled: boolean; // multi-branch mode
  defaultBranchId: string | null;
  // The target row being mutated:
  branchId: string | null | undefined;
  isSynced: boolean;
  // App versions carry a DRAFT/PUBLISHED/RELEASED status; data source versions don't — pass
  // undefined for those (the synced-on-default rule then applies regardless of status).
  status?: AppVersionStatus | string;
  // Used in the error message, e.g. 'version', 'component', 'query', 'data source'.
  resourceLabel?: string;
  // Set when the caller has verified every changed field is a secret/encrypted value (e.g. a
  // data source's client_secret) — those can never be carried by git sync in the first place
  // (sanitizeOptionsForGit drops them), so blocking their edit on a synced default branch only
  // locks users out of ever completing setup, without protecting anything git sync tracks.
  secretsOnly?: boolean;
}

/**
 * Central git-sync edit guard. Throws when a mutation is not permitted under git sync:
 *
 *   1. Branching DISABLED (single-branch mode): operations on a FEATURE branch (branch_id !=
 *      default) are rejected. The default branch is the working branch and stays fully writable.
 *   2. Branching ENABLED (multi-branch mode): a git-synced DRAFT on the DEFAULT branch is
 *      read-only — edits must be made on a feature branch and flow back via push + merge.
 *      (Data source versions have no draft status, so the rule is just "synced + default branch".)
 *
 * No-op when git sync is off.
 */
export function assertGitSyncEditAllowed(params: GitSyncEditGuardParams): void {
  const {
    isGitSyncEnabled,
    isMultiBranchingEnabled,
    defaultBranchId,
    branchId,
    isSynced,
    status,
    resourceLabel,
    secretsOnly,
  } = params;
  if (!isGitSyncEnabled) return;

  const label = resourceLabel || 'resource';
  const onDefaultBranch = !branchId || (defaultBranchId != null && branchId === defaultBranchId);

  if (!isMultiBranchingEnabled) {
    if (!onDefaultBranch) {
      throw new ForbiddenException(
        'Branching is disabled for this workspace. Feature branch operations are not allowed.'
      );
    }
    return;
  }

  const isDraft = status === undefined ? true : status === AppVersionStatus.DRAFT;
  if (onDefaultBranch && isDraft && isSynced === true && !secretsOnly) {
    throw new ForbiddenException(
      `This ${label} is synced with git on the default branch. Create a feature branch to make changes.`
    );
  }
}

/**
 * Guard for CREATE operations (no existing row, so is_synced isn't checked):
 *   - Branching disabled: feature-branch creates rejected; default-branch creates allowed.
 *   - Branching enabled: creating on the DEFAULT branch is rejected — author on a feature branch.
 * No-op when git sync is off.
 */
export function assertGitSyncCreateAllowed(params: Omit<GitSyncEditGuardParams, 'isSynced' | 'status'>): void {
  const { isGitSyncEnabled, isMultiBranchingEnabled, defaultBranchId, branchId, resourceLabel } = params;
  if (!isGitSyncEnabled) return;

  const label = resourceLabel || 'resource';
  const onDefaultBranch = !branchId || (defaultBranchId != null && branchId === defaultBranchId);

  if (!isMultiBranchingEnabled) {
    if (!onDefaultBranch) {
      throw new ForbiddenException(
        'Branching is disabled for this workspace. Feature branch operations are not allowed.'
      );
    }
    return;
  }

  if (onDefaultBranch) {
    throw new ForbiddenException(
      `A ${label} cannot be created on the default branch. Switch to a feature branch to make changes.`
    );
  }
}

// Minimal shape of GitSyncConfigsUtilService needed by the resolve-and-assert helpers.
export interface GitDetailsResolver {
  getDetails(organizationId: string): Promise<{
    isEnabled: boolean;
    isMultiBranchingEnabled: boolean;
    options?: { defaultBranch?: { id: string; name?: string } | null };
  }>;
  isGitEditLocked(organizationId: string): Promise<boolean>;
}

// Reads the workspace's git rules on first use and then reuses them. Create one per request, for one
// workspace; never keep it longer.
export function gitRulesForRequest(resolver: GitDetailsResolver, organizationId: string): GitDetailsResolver {
  const getDetails = once(() => resolver.getDetails(organizationId));
  const isGitEditLocked = once(() => resolver.isGitEditLocked(organizationId));
  return { getDetails, isGitEditLocked };
}

/**
 * Workspace-wide lock: git is configured but the license is inactive (expired/invalid). In this
 * state the whole workspace is read-only — every edit/create is blocked until git sync is turned
 * off. Independent of branch. No-op when git sync is off or licensed.
 */
export async function assertNotGitLicenseLocked(resolver: GitDetailsResolver, organizationId: string): Promise<void> {
  if (await resolver.isGitEditLocked(organizationId)) {
    throw new ForbiddenException('Your plan has expired. Turn off git sync to continue.');
  }
}

// Resolves git details for the org and runs the edit guard. Callers pass only the target row fields.
export async function assertGitSyncEditAllowedForOrg(
  resolver: GitDetailsResolver,
  organizationId: string,
  target: {
    branchId: string | null | undefined;
    isSynced: boolean;
    status?: AppVersionStatus | string;
    secretsOnly?: boolean;
  },
  resourceLabel: string
): Promise<void> {
  await assertNotGitLicenseLocked(resolver, organizationId);
  const details = await resolver.getDetails(organizationId);
  assertGitSyncEditAllowed({
    isGitSyncEnabled: details.isEnabled,
    isMultiBranchingEnabled: details.isMultiBranchingEnabled,
    defaultBranchId: details.options?.defaultBranch?.id ?? null,
    branchId: target.branchId,
    isSynced: target.isSynced,
    status: target.status,
    resourceLabel,
    secretsOnly: target.secretsOnly,
  });
}

// Same as above but for CREATE operations.
export async function assertGitSyncCreateAllowedForOrg(
  resolver: GitDetailsResolver,
  organizationId: string,
  branchId: string | null | undefined,
  resourceLabel: string
): Promise<void> {
  await assertNotGitLicenseLocked(resolver, organizationId);
  const details = await resolver.getDetails(organizationId);
  assertGitSyncCreateAllowed({
    isGitSyncEnabled: details.isEnabled,
    isMultiBranchingEnabled: details.isMultiBranchingEnabled,
    defaultBranchId: details.options?.defaultBranch?.id ?? null,
    branchId,
    resourceLabel,
  });
}
