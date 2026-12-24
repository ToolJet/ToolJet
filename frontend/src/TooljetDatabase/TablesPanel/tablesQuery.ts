import { useCallback, useEffect, useRef } from 'react';
import { useQuery, useQueryClient, type QueryClient } from '@tanstack/react-query';
import { useWorkspaceBranchesStore } from '@/_stores/workspaceBranchesStore';
import type { IWorkspaceBranchesStore } from '@/_stores/types/workspaceBranchesStore';
import { tooljetDatabaseService } from '@/_services/tooljetDatabase.service';
import { whenBranchResolved } from '@/_helpers/active-branch';
import type { TjdbTable } from '../TooljetDatabaseContext';

// The workspace's tables: ['tjdb', 'tables', organizationId]. One list, read by the page and patched or invalidated by
// every write (create, rename, delete, a recorded migration); nothing else reads the list from the server.
const TABLES_KEY = ['tjdb', 'tables'] as const;
export const tablesKey = (organizationId: string | null) => [...TABLES_KEY, organizationId] as const;
// The workspace's table quota: ['tjdb', 'tables-limit', organizationId]. Changes only when a table is created or deleted.
export const tablesLimitKey = (organizationId: string | null) => ['tjdb', 'tables-limit', organizationId] as const;

export const EMPTY_TABLES: TjdbTable[] = [];

export const useTablesQuery = (organizationId: string | null) =>
  useQuery<TjdbTable[], Error>({
    queryKey: tablesKey(organizationId),
    queryFn: async () => {
      // After a reload the branch id is resolved a moment later; read before that and the server lists the default
      // branch's tables, and the tabs of tables only this branch has would be dropped.
      await whenBranchResolved();

      const { error, data } = await tooljetDatabaseService.findAll(organizationId);
      if (error) throw new Error(error?.message ?? 'Failed to fetch tables');
      return data?.result ?? [];
    },
    enabled: !!organizationId,
  });

// Marks the list stale and refetches it. A create or a delete also changes the quota, so those ask for it too.
export const useRefreshTables = (organizationId: string | null) => {
  const queryClient = useQueryClient();
  return useCallback(
    ({ limit = false }: { limit?: boolean } = {}) =>
      Promise.all([
        queryClient.invalidateQueries({ queryKey: tablesKey(organizationId) }),
        limit && queryClient.invalidateQueries({ queryKey: tablesLimitKey(organizationId) }),
      ]),
    [queryClient, organizationId]
  );
};

// Writes into the cached list, for a rename or a table the page already knows (a create) before the refetch lands.
// `branchId` is the branch the change was made on: the key names no branch, so after a switch nothing is written.
export const patchCachedTables = (
  queryClient: QueryClient,
  { organizationId, branchId }: { organizationId: string | null; branchId: string | null },
  update: (tables: TjdbTable[]) => TjdbTable[]
) => {
  if (useWorkspaceBranchesStore.getState().activeBranchId !== branchId) return;
  queryClient.setQueryData<TjdbTable[]>(tablesKey(organizationId), (tables) => tables && update(tables));
};

// The App Builder query editor opens this page in a new tab with the table to show left in localStorage.
function takeTableDetailsHandoff(): TjdbTable | null {
  const stored = localStorage.getItem('tableDetails');
  if (!stored) return null;
  localStorage.removeItem('tableDetails');
  try {
    return JSON.parse(stored) as TjdbTable;
  } catch {
    return null;
  }
}

// Hands each new list to the open tabs, which restore or prune themselves against it. The handoff is read on the
// first list only.
export function useApplyTablesToTabs(
  tables: TjdbTable[] | undefined,
  applyTables: (tables: TjdbTable[], opened?: TjdbTable | null) => void
) {
  const handedOff = useRef(false);
  useEffect(() => {
    if (!tables) return;
    const opened = handedOff.current ? null : takeTableDetailsHandoff();
    handedOff.current = true;
    applyTables(tables, opened);
    // `applyTables` is stable per organization; a new list is the only trigger.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [tables]);
}

// Feeds the header's Sync button from the same list the panel shows: it follows the open table, as the App Builder's
// follows the open app. A workspace pull sets `lastPullAt` and can change the tables, so the list is read again then.
export function useTablesGitSyncState(organizationId: string | null, tables: TjdbTable[], selectedTableId?: string) {
  const setIsActiveTableUnsynced = useWorkspaceBranchesStore(
    (state: IWorkspaceBranchesStore) => state.actions.setIsActiveTableUnsynced
  );
  const lastPullAt = useWorkspaceBranchesStore((state: IWorkspaceBranchesStore) => state.lastPullAt);
  const refreshTables = useRefreshTables(organizationId);

  useEffect(() => {
    const open = tables.find((table) => table.id === selectedTableId);
    setIsActiveTableUnsynced(open?.is_synced === false);
  }, [tables, selectedTableId, setIsActiveTableUnsynced]);

  // Leaving the page must not leave a Sync button in the header.
  useEffect(() => () => setIsActiveTableUnsynced(false), [setIsActiveTableUnsynced]);

  const seenPullAt = useRef(lastPullAt);
  useEffect(() => {
    if (seenPullAt.current === lastPullAt) return;
    seenPullAt.current = lastPullAt;
    refreshTables();
  }, [lastPullAt, refreshTables]);
}
