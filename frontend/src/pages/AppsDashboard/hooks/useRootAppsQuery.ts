import { useDashboardTelemetry } from '@/_hooks/useDashboardTelemetry';
import { useLayoutEffect } from 'react';
import { hashKey, useQuery, type UseQueryOptions } from '@tanstack/react-query';

import { useAppsStore } from '@/_stores/appsStore';
import { useSearchStore } from '@/_stores/searchStore';
import { useIsBranchReady } from '@/_hooks/useIsBranchReady';
import { useWorkspaceBranchesStore } from '@/_stores/workspaceBranchesStore';
import { appsV2QueryOptions as untypedAppsV2QueryOptions } from '@/_services/hooks/appsServiceHooks';

import { ROOT_PAGE_SIZE, type TAppType } from '../helper';
import type { IWorkspaceBranchesStore } from '@/_stores/types/workspaceBranchesStore';
import type { ListResponse } from '../dummyData/types';

interface AppsV2Params {
  appType: TAppType;
  folderId?: string;
  searchQuery?: string;
  pageNo?: number;
  pageSize?: number;
  branchId?: string | null;
}

/** The rejection shape of `handleResponse`. */
export interface AppsV2Error {
  error: string;
  data: unknown;
  statusCode?: number;
}

// appsServiceHooks.js is untyped, so `/v2/apps` gets its contract types here, once.
export const appsV2QueryOptions = untypedAppsV2QueryOptions as (
  params: AppsV2Params
) => UseQueryOptions<ListResponse, AppsV2Error>;

function useDashboardScope() {
  const searchQuery = useSearchStore((state) => state.debouncedSearchQuery.trim());
  const branchId = useWorkspaceBranchesStore((state: IWorkspaceBranchesStore) => state.activeBranchId);
  return { searchQuery, branchId };
}

// Only the dashboard shell owns the reset. Mounting another observer (e.g. switching views) keeps the page.
export function useResetDashboardPagination(appType: TAppType) {
  const { searchQuery, branchId } = useDashboardScope();
  const resetPagination = useAppsStore((state) => state.resetPagination);
  useLayoutEffect(() => {
    resetPagination({ appType, searchQuery, branchId });
  }, [appType, searchQuery, branchId, resetPagination]);
}

export function useDashboardPage(appType: TAppType) {
  const { searchQuery, branchId } = useDashboardScope();
  // The query subscribes before the reset effect runs. Never fetch the old page for a new scope.
  const currentPage = useAppsStore(({ pageScope, currentPage }) =>
    pageScope?.appType === appType && pageScope.searchQuery === searchQuery && pageScope.branchId === branchId
      ? currentPage
      : 1
  );

  return { pageNo: currentPage, searchQuery, branchId };
}

// Options for the root page on screen; its `queryKey` lets mutations edit that cache entry.
export function useRootAppsQueryOptions(appType: TAppType) {
  const page = useDashboardPage(appType);
  return appsV2QueryOptions({ appType, pageSize: ROOT_PAGE_SIZE, ...page });
}

// `index.tsx` and `GridView` both call this with the same params, so they share one cache entry and one request.
export function useRootAppsQuery(
  appType: TAppType,
  { enabled = true, trackView = false }: { enabled?: boolean; trackView?: boolean } = {}
) {
  const isBranchReady = useIsBranchReady();

  const page = useDashboardPage(appType);
  const options = appsV2QueryOptions({ appType, pageSize: ROOT_PAGE_SIZE, ...page });
  const active = enabled && isBranchReady;
  const result = useQuery({ ...options, enabled: active });
  // Only the shell reports. Grid and list also subscribe to this cache entry.
  useDashboardTelemetry(
    trackView ? hashKey(options.queryKey) : '',
    appType,
    page.searchQuery ? 'search' : 'root',
    active && trackView,
    trackView && result.isSuccess && !result.isPlaceholderData
  );
  return result;
}
