import { useEffect, useRef } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';

import { authenticationService } from '@/_services/authentication.service';
import { allDataSourcesQueryOptions } from '@/_services/globalDatasource.queries';
import { ALL_DATA_SOURCES_QUERY_KEY } from '@/_services/globalDatasource.queryKeys';
import { useLicenseStore } from '@/_stores/licenseStore';
import { useWorkspaceBranchesStore } from '@/_stores/workspaceBranchesStore';
import { isOnDefaultBranch } from '@/_helpers/gitSyncBranch';

import type { ILicenseStore } from '@/_stores/types/licenseStore';
import type { IWorkspaceBranchesStore } from '@/_stores/types/workspaceBranchesStore';

// Feeds the header's Sync button (`hasUnsyncedDatasources`). The v2 list is paginated, so this reads the legacy
// unpaginated list to cover the whole branch. It runs only where the button can show: git sync on, default branch.
// `listUpdatedAt` is the v2 list's `dataUpdatedAt`; a reload there (create, edit, delete, push, pull) re-reads this too.
export function useHasUnsyncedDatasources(listUpdatedAt: number): void {
  const queryClient = useQueryClient();
  const featureAccess = useLicenseStore((state: ILicenseStore) => state.featureAccess);
  const isGitSyncConfigured = useWorkspaceBranchesStore((state: IWorkspaceBranchesStore) => state.isGitSyncConfigured);
  const orgGitConfig = useWorkspaceBranchesStore((state: IWorkspaceBranchesStore) => state.orgGitConfig);
  const currentBranch = useWorkspaceBranchesStore((state: IWorkspaceBranchesStore) => state.currentBranch);
  const branchId = useWorkspaceBranchesStore((state: IWorkspaceBranchesStore) => state.activeBranchId);

  // Same conditions as the Sync button in `WorkspaceGitCTA`.
  const isSyncButtonPossible =
    Boolean(featureAccess?.gitSync || isGitSyncConfigured) &&
    Boolean(orgGitConfig) &&
    isOnDefaultBranch(currentBranch, orgGitConfig);

  const { current_organization_id: organizationId } = authenticationService.currentSessionValue ?? {};
  const { data } = useQuery({
    ...allDataSourcesQueryOptions(organizationId ?? '', branchId),
    enabled: isSyncButtonPossible && Boolean(organizationId),
  });

  // The first v2 load is skipped: this query is already fetching alongside it.
  const lastListUpdatedAtRef = useRef(0);
  const isSyncButtonPossibleRef = useRef(isSyncButtonPossible);
  isSyncButtonPossibleRef.current = isSyncButtonPossible;
  useEffect(() => {
    const isFirstLoad = lastListUpdatedAtRef.current === 0;
    lastListUpdatedAtRef.current = listUpdatedAt;
    if (isFirstLoad || !isSyncButtonPossibleRef.current) return;
    queryClient.invalidateQueries({ queryKey: ALL_DATA_SOURCES_QUERY_KEY });
  }, [listUpdatedAt, queryClient]);

  useEffect(() => {
    if (!data?.data_sources) return;
    const hasUnsynced = data.data_sources.some((ds) => ds?.is_synced === false || ds?.isSynced === false);
    useWorkspaceBranchesStore.getState().actions.setHasUnsyncedDatasources(hasUnsynced);
  }, [data]);
}
