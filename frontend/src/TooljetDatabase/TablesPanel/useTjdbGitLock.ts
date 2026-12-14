import { useWorkspaceBranchesStore } from '@/_stores/workspaceBranchesStore';
import type { IWorkspaceBranchesStore } from '@/_stores/types/workspaceBranchesStore';
import { GIT_LOCK_CREATE_REASON, GIT_LOCK_EDIT_REASON, GIT_LOCK_LICENSE_REASON } from '../constants';
import type { TjdbTable } from '../TooljetDatabaseContext';

export interface TjdbGitLock {
  // Why creating a table is locked, or null when it is allowed.
  createLockReason: string | null;
  // Why changing this table's schema (edit, drop, columns, foreign keys) is locked, or null when it is allowed.
  editLockReason: (table: Pick<TjdbTable, 'is_synced'> | undefined) => string | null;
}

// Mirrors the server's git sync guards on schema authoring. Row edits, seed data and the proxy are never locked.
export function useTjdbGitLock(): TjdbGitLock {
  const isGitSyncConfigured = useWorkspaceBranchesStore((state: IWorkspaceBranchesStore) => state.isGitSyncConfigured);
  const isGitSyncLicensed = useWorkspaceBranchesStore((state: IWorkspaceBranchesStore) => state.isGitSyncLicensed);
  const isMultiBranchingEnabled = useWorkspaceBranchesStore(
    (state: IWorkspaceBranchesStore) => state.isMultiBranchingEnabled
  );
  const currentBranch = useWorkspaceBranchesStore((state: IWorkspaceBranchesStore) => state.currentBranch);

  const licenseLocked = isGitSyncConfigured && isGitSyncLicensed === false;
  const onDefaultBranchWithBranching =
    isGitSyncConfigured && isMultiBranchingEnabled && !!(currentBranch?.is_default || currentBranch?.isDefault);

  return {
    createLockReason: licenseLocked
      ? GIT_LOCK_LICENSE_REASON
      : onDefaultBranchWithBranching
        ? GIT_LOCK_CREATE_REASON
        : null,
    editLockReason: (table) =>
      licenseLocked
        ? GIT_LOCK_LICENSE_REASON
        : onDefaultBranchWithBranching && table?.is_synced === true
          ? GIT_LOCK_EDIT_REASON
          : null,
  };
}
