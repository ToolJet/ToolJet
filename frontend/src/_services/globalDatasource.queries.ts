import { infiniteQueryOptions, queryOptions, replaceEqualDeep } from '@tanstack/react-query';

import { dataSourceFolderService } from '@/_services/dataSourceFolder.service';
import { globalDatasourceService } from '@/_services/globalDatasource.service';

import type { DataSourceSessionScope } from '@/_hooks/useDataSourceSessionScope';
import type { DataSourceListResponse, DataSourcesQueryParams } from './types/globalDatasource.types';

type ListTiming = { started: number; received: number };
const fetchedPages = new WeakMap<object, ListTiming>();
const committedResults = new WeakMap<object, ListTiming>();
export const getListTiming = (result?: object) => result && committedResults.get(result);

// React Query may reuse the previous result or assemble a new one from shared rows.
// Associate the latest fetch with that exact result, leaving its shape and row identities intact.
function shareListResult(previous: unknown, incoming: unknown) {
  if (!incoming || typeof incoming !== 'object') return incoming;
  const shared = replaceEqualDeep(previous, incoming);
  // Infinite refreshes fetch pages in sequence. Only newly fetched pages contribute to this update.
  const pages: object[] = 'pages' in incoming && Array.isArray(incoming.pages) ? incoming.pages : [incoming];
  let timing: ListTiming | undefined;
  for (const page of pages) {
    const fetched = fetchedPages.get(page);
    if (!fetched) continue;
    fetchedPages.delete(page);
    timing = { started: timing?.started ?? fetched.started, received: fetched.received };
  }
  if (timing) committedResults.set(shared, timing);
  return shared;
}

async function fetchPage(params: DataSourcesQueryParams, signal: AbortSignal | undefined, workspaceId: string | null) {
  const started = performance.now();
  const page: DataSourceListResponse = await globalDatasourceService.getAllV2(params, { signal, workspaceId });
  if (!signal?.aborted && page && typeof page === 'object')
    fetchedPages.set(page, { started, received: performance.now() });
  return page;
}

// One page of the root list, a search, or a folder. Rows are actionable only for the requested page.
export const dataSourcesQueryOptions = (
  { pageNo = 1, pageSize = 50, folderId, search, branchId }: DataSourcesQueryParams,
  scope: DataSourceSessionScope
) => {
  const queryParams = { branchId, pageSize, pageNo, folderId, search: search?.trim() || undefined };

  return queryOptions<DataSourceListResponse>({
    structuralSharing: shareListResult,
    queryKey: ['dataSourcesV2', { ...queryParams, ...scope }],
    queryFn: ({ signal }) => fetchPage(queryParams, signal, scope.workspaceId),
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
    structuralSharing: shareListResult,
    queryKey: ['dataSourcesV2', { ...queryParams, ...scope }, 'infinite'],
    queryFn: ({ pageParam, signal }): Promise<DataSourceListResponse> =>
      fetchPage({ ...queryParams, pageNo: pageParam }, signal, scope.workspaceId),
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
