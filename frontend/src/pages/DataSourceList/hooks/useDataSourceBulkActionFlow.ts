import { useState } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import { useWorkspaceBranchesStore } from '@/_stores/workspaceBranchesStore';

import type { DataSourceBulkResponse } from '@/_services/types/globalDatasource.types';
import type { IWorkspaceBranchesStore } from '@/_stores/types/workspaceBranchesStore';

import { getIdFromRowId, getLoadedDataSourceItems, type LoadedDataSourceItem } from '../selection';

type SendBulkAction = (ids: string[], options: { onSuccess: (response: DataSourceBulkResponse) => void }) => void;

interface DataSourceBulkActionFlow {
  /** Items the last call blocked; empty until a call comes back blocked. */
  blockedItems: LoadedDataSourceItem[];
  /** How many ids the last call sent, the "of N" in "3 of 5 can't be deleted". */
  attemptedCount: number;
  /** How many ids the next submit sends. */
  remainingCount: number;
  submit: () => void;
}

// The bulk calls are all or nothing: if anything is blocked, nothing happens.
// The first submit sends every id; after a blocked response, the next one resends the rest.
// `selectedRowIds` may shrink while the dialog is open (a row dropped from the dialog's list).
export function useDataSourceBulkActionFlow(
  selectedRowIds: string[],
  send: SendBulkAction,
  onDone: (doneCount: number) => void
): DataSourceBulkActionFlow {
  const queryClient = useQueryClient();
  const branchId = useWorkspaceBranchesStore((state: IWorkspaceBranchesStore) => state.activeBranchId);
  const [blockedIds, setBlockedIds] = useState<string[]>([]);
  const [excludedIds, setExcludedIds] = useState<string[]>([]);
  const [sentCount, setSentCount] = useState(0);

  const remainingIds = selectedRowIds.map(getIdFromRowId).filter((id) => !excludedIds.includes(id));

  const submit = () => {
    send(remainingIds, {
      onSuccess: ({ blocked_ids: blocked = [] }) => {
        if (blocked.length) {
          setSentCount(remainingIds.length);
          setBlockedIds(blocked);
          setExcludedIds((excluded) => [...excluded, ...blocked]);
        } else {
          onDone(remainingIds.length);
        }
      },
    });
  };

  return {
    blockedItems: blockedIds.length ? getLoadedDataSourceItems(queryClient, blockedIds, branchId) : [],
    attemptedCount: sentCount,
    remainingCount: remainingIds.length,
    submit,
  };
}
