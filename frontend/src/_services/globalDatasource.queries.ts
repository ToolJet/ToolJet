import { infiniteQueryOptions, queryOptions } from '@tanstack/react-query';

import { dataSourceFolderService } from '@/_services/dataSourceFolder.service';
import { globalDatasourceService } from '@/_services/globalDatasource.service';

import type { DataSourceSessionScope } from '@/_hooks/useDataSourceSessionScope';
import type { DataSourceListResponse, DataSourcesQueryParams } from './types/globalDatasource.types';

// One page of the root list, a search, or a folder. Rows are actionable only for the requested page.
export const dataSourcesQueryOptions = (
  { pageNo = 1, pageSize = 50, folderId, search, branchId }: DataSourcesQueryParams,
  scope: DataSourceSessionScope
) => {
  const queryParams = { branchId, pageSize, pageNo, folderId, search: search?.trim() || undefined };

  return queryOptions<DataSourceListResponse>({
    queryKey: ['dataSourcesV2', { ...queryParams, ...scope }],
    queryFn: ({ signal }) => globalDatasourceService.getAllV2(queryParams, { signal, workspaceId: scope.workspaceId }),
  });
};

// A folder's data sources loaded page by page, for the list's expanded folders.
// The `'infinite'` suffix keeps it apart from a `useQuery` entry with the same params; the prefix keeps `dataSourcesV2` invalidation covering it.
export const dataSourcesInfiniteQueryOptions = (
  { pageSize = 20, folderId, branchId }: Omit<DataSourcesQueryParams, 'pageNo' | 'search'>,
  scope: DataSourceSessionScope
) => {
  const queryParams = { branchId, pageSize, folderId };

  return infiniteQueryOptions({
    queryKey: ['dataSourcesV2', { ...queryParams, ...scope }, 'infinite'],
    queryFn: ({ pageParam, signal }): Promise<DataSourceListResponse> =>
      globalDatasourceService.getAllV2(
        { ...queryParams, pageNo: pageParam },
        { signal, workspaceId: scope.workspaceId }
      ),
    initialPageParam: 1,
    getNextPageParam: (lastPage) =>
      lastPage.page * lastPage.page_size < lastPage.total ? lastPage.page + 1 : undefined,
  });
};

export interface DataSourceFolderOption {
  label: string;
  value: string;
}

// Folder picker options from the v1 `GET /folder-data-sources`.
// Kept off the `dataSourcesV2` prefix so lookups over the list cache only ever see list responses.
export const dataSourceFolderOptionsQueryOptions = (branchId: string | null, scope: DataSourceSessionScope) =>
  queryOptions({
    queryKey: ['dataSourceFolders', { branchId, ...scope }],
    queryFn: ({ signal }): Promise<{ folders?: { id: string; name: string }[] }> =>
      dataSourceFolderService.getFolders('', { branchId, workspaceId: scope.workspaceId, signal }),
    select: (data): DataSourceFolderOption[] =>
      (data?.folders ?? []).map((folder) => ({ label: folder.name, value: folder.id })),
  });
