import { useEffect, useMemo } from 'react';
import { useDashboardTelemetry } from './hooks/useDashboardTelemetry';
import { hashKey, useQuery } from '@tanstack/react-query';

import { useIsBranchReady } from '@/_hooks/useIsBranchReady';
import { useWorkspaceBranchesStore } from '@/_stores/workspaceBranchesStore';

import { appsV2QueryOptions, useDashboardPage } from './hooks/useRootAppsQuery';
import { isAppItem } from './items';
import { FOLDER_PAGE_SIZE, type TAppType } from './helper';

import type { AppItem, ListResponse } from './dummyData/types';

export type FolderViewStatus = 'loading' | 'success' | 'error' | 'notFound';

interface FolderView {
  status: FolderViewStatus;
  apps: AppItem[];
  folderName: string | undefined;
  meta: ListResponse | undefined;
}

// The apps of one folder, scoped to the current search and page.
export function useFolderView(folderId: string, appType: TAppType): FolderView {
  const { pageNo, branchId } = useDashboardPage(appType);
  const isBranchReady = useIsBranchReady();
  const options = appsV2QueryOptions({ appType, folderId, pageNo, pageSize: FOLDER_PAGE_SIZE, branchId });
  const { data, error, isPending, isSuccess, isPlaceholderData, dataUpdatedAt } = useQuery({
    ...options,
    enabled: isBranchReady,
  });
  useDashboardTelemetry(hashKey(options.queryKey), appType, 'folder', isBranchReady, isSuccess && !isPlaceholderData);

  // The root list isn't loaded while a folder is open, so the folder refreshes the header's git status tag.
  useEffect(() => {
    if (dataUpdatedAt) useWorkspaceBranchesStore.getState().actions.refreshUncommittedStatus();
  }, [dataUpdatedAt]);

  const apps = useMemo(() => data?.items.filter(isAppItem) ?? [], [data]);
  const view = { apps, folderName: data?.folder?.name, meta: data };

  if (!isBranchReady || isPending) return { ...view, status: 'loading' };
  // A 4xx means the id is malformed, deleted or not visible to this user.
  if (error) {
    const isClientError = (error.statusCode ?? 0) >= 400 && (error.statusCode ?? 0) < 500;
    return { ...view, status: isClientError ? 'notFound' : 'error' };
  }
  // `folder` is null while searching: the backend runs a workspace-wide search and ignores `folder_id`.
  return { ...view, status: 'success' };
}
