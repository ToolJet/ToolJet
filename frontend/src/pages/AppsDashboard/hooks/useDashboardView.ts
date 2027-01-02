import { useEffect, useState } from 'react';
import { useAppsStore } from '@/_stores/appsStore';
import { useWorkspaceBranchesStore } from '@/_stores/workspaceBranchesStore';
import { useSearchParams } from 'react-router-dom';
import type { TAppType } from '../helper';
import { useRootAppsQuery } from './useRootAppsQuery';

type TView = 'list' | 'grid';

const getViewStorageKey = (appType: TAppType) => `tj-dashboard-view-${appType}`;

// Storage can throw (private mode, blocked site data) and may hold a stale value, so always fall back to list.
const readStoredView = (appType: TAppType): TView => {
  try {
    const stored = localStorage.getItem(getViewStorageKey(appType));
    return stored === 'grid' ? 'grid' : 'list';
  } catch {
    return 'list';
  }
};

export function useDashboardView(appType: TAppType, isWorkflowSubTab: boolean) {
  const [params] = useSearchParams();
  const setCurrentPage = useAppsStore((state) => state.setCurrentPage);
  const [selectedView, setSelectedView] = useState<TView>(() => readStoredView(appType));

  // The component can stay mounted across appType changes, so re-read the new type's saved view.
  useEffect(() => {
    setSelectedView(readStoredView(appType));
  }, [appType]);

  const handleChangeView = (view: string) => {
    const nextView: TView = view === 'grid' ? 'grid' : 'list';
    // Folder and root use different page sizes. Switching between root views keeps the current page.
    if (params.get('folder') && nextView !== selectedView) setCurrentPage(1);
    setSelectedView(nextView);

    try {
      localStorage.setItem(getViewStorageKey(appType), nextView);
    } catch {
      // Persistence is best-effort; the in-memory selection still applies.
    }
  };

  // A folder owns its pagination. A list tab can still have a folder in the URL.
  const inFolder = appType !== 'workflow' && selectedView === 'grid' && !!params.get('folder');
  const showRoot = !isWorkflowSubTab && !inFolder;
  const { data, isPending, dataUpdatedAt } = useRootAppsQuery(appType, { enabled: showRoot, trackView: true });

  // The header's git status tag is branch-wide; app changes (icon, rename, import) land in the list refetch.
  useEffect(() => {
    if (dataUpdatedAt) useWorkspaceBranchesStore.getState().actions.refreshUncommittedStatus();
  }, [dataUpdatedAt]);

  return {
    view: { selectedView, handleChangeView },
    rootEmpty: showRoot && !isPending && !data?.total,
  };
}

export type DashboardView = ReturnType<typeof useDashboardView>['view'];
