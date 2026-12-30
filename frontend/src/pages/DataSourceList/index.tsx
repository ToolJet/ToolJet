import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import type { ExpandedState, Row } from '@tanstack/react-table';
import { Database, SearchX } from 'lucide-react';

import { Button } from '@/components/ui/Button/Button';
import { Separator } from '@/components/ui/Rocket/Separator/Separator';
import Layout from '@/_ui/Layout';
import { useWorkspaceBranchesStore } from '@/_stores/workspaceBranchesStore';
import { subscribeLiveNotifications } from '@/_stores/notificationsStore';
import {
  canCreateDataSource,
  canDeleteDataSource,
  canReadDataSource,
  canUpdateDataSource,
} from '@/_helpers/global-datasources';
import { useDataSourceAccessGuard } from '@/_hooks/useDataSourceAccessGuard';
import { fetchAndSetWindowTitle, pageTitles } from '@white-label/whiteLabelling';
import type { IWorkspaceBranchesStore } from '@/_stores/types/workspaceBranchesStore';
import { useHeaderSearchConfig } from '@/_hooks/useHeaderSearchConfig';
import { useIsBranchReady } from '@/_hooks/useIsBranchReady';
import { useOnDatasourcePush } from '@/_hooks/useOnDatasourcePush';
import { dataSourcesQueryOptions } from '@/_services/globalDatasource.queries';
import type { DataSourceListItem } from '@/_services/types/globalDatasource.types';
import { useDataSourcesDashboardStore } from '@/_stores/dataSourcesDashboardStore';
import { useSearchStore } from '@/_stores/searchStore';
import Tooltip from '@/components/ui/Rocket/Tooltip';
import { DOCKED_SEPARATOR_CLASS } from '@/pages/components/DataTable/constants';
import { DataTable } from '@/pages/components/DataTable/DataTable';
import PageFooter from '@/pages/components/PageFooter';
import PageHeader from '@/pages/components/PageHeader';
import EmptyState from '@/pages/components/EmptyState';
import WorkspaceLockedBanner from '@/_ui/WorkspaceLockedBanner';
import { ROOT_PAGE_SIZE } from '@/pages/AppsDashboard/helper';

import { dataSourceColumns, getDataSourceRowId } from './columns';
import { useDataSourcePinReorder } from './hooks/useDataSourcePinReorder';
import { useHasUnsyncedDatasources } from './hooks/useHasUnsyncedDatasources';
import { useDataSourceRowSelection } from './hooks/useDataSourceRowSelection';
import { countPageRowsOfKind, getSelectedKind } from './selection';
import AddFolderButton from './components/AddFolderButton';
import AddNewDataSourceButton from './components/AddNewDataSourceButton';
import DataSourceSelectionBar from './components/DataSourceSelectionBar';
import Dialogs from './Dialogs';
import FolderChildren from './FolderChildren';
import SortableDataSourceRow from './SortableDataSourceRow';

const EMPTY_ITEMS: DataSourceListItem[] = [];

const classes = { contentContainer: 'tw-h-dvh tw-flex tw-flex-col', contentBody: 'tw-pt-0' };

const VIEW_ACTIONS = [
  // { label: 'Filter', icon: 'funnel' },
  // { label: 'Sort', icon: 'arrow-down-wide-narrow' },
  { id: 'collapse-folder', label: 'Collapse folders', icon: 'list-collapse' },
];

interface TDataSourceListProps {
  darkMode: boolean;
  switchDarkMode: () => void;
}

export default function DataSourceList({ darkMode, switchDarkMode }: TDataSourceListProps) {
  const [expanded, setExpanded] = useState<ExpandedState>({});

  const handleCollapseFolder = () => setExpanded({});

  const [currentPage, setCurrentPage] = useState(1);

  useHeaderSearchConfig({ placeholder: 'Search data sources' });
  const search = useSearchStore((state) => state.debouncedSearchQuery);
  const branchId = useWorkspaceBranchesStore((state: IWorkspaceBranchesStore) => state.activeBranchId);
  const isSearching = search !== '';

  const queryClient = useQueryClient();
  // Same gate as the detail page: a user with no data source permission is sent home.
  useDataSourceAccessGuard(
    Boolean(canReadDataSource(null) || canUpdateDataSource(null) || canCreateDataSource() || canDeleteDataSource())
  );

  useEffect(() => {
    fetchAndSetWindowTitle({ page: pageTitles.DATA_SOURCES });
  }, []);

  // A git pull only enqueues a job and keeps the same branch id, so refetch when its completion notification arrives.
  useEffect(() => {
    const unsubscribe = subscribeLiveNotifications(
      (n: { type?: string; metadata?: { source?: string; action?: string } }) => {
        const meta = n?.metadata;

        if (n?.type !== 'success' || meta?.source !== 'git-sync' || meta.action !== 'git-pull-branch') return;

        queryClient.invalidateQueries({ queryKey: ['dataSourcesV2'] });
        queryClient.invalidateQueries({ queryKey: ['dataSourceFolders'] });
      }
    );

    return () => {
      unsubscribe();
    };
  }, [queryClient]);

  useOnDatasourcePush(() => {
    queryClient.invalidateQueries({ queryKey: ['dataSourcesV2'] });
    queryClient.invalidateQueries({ queryKey: ['dataSourceFolders'] });
  });

  // A new search or branch starts from the first page.
  useEffect(() => {
    setCurrentPage(1);
  }, [search, branchId]);

  // A search can drop folders from the page, so open folders collapse.
  useEffect(() => {
    setExpanded({});
  }, [search]);

  const rootQueryOptions = dataSourcesQueryOptions({ pageNo: currentPage, pageSize: ROOT_PAGE_SIZE, search, branchId });
  // A request sent before the branch resolves would load the default branch, flashing it on a feature-branch reload.
  const isBranchReady = useIsBranchReady();
  // `isPending` (not `isLoading`) also covers the query waiting on the branch, so the empty state doesn't flash meanwhile.
  const { data, isPending: isLoading, dataUpdatedAt } = useQuery({ ...rootQueryOptions, enabled: isBranchReady });

  // The header's git status tag is branch-wide; re-read it whenever the list reloads (create, edit, delete, pull).
  useEffect(() => {
    if (dataUpdatedAt) useWorkspaceBranchesStore.getState().actions.refreshUncommittedStatus();
  }, [dataUpdatedAt]);

  const items = data?.items ?? EMPTY_ITEMS;

  useHasUnsyncedDatasources(dataUpdatedAt);
  const reorder = useDataSourcePinReorder({
    items,
    pinnedTotal: data?.counts.pinned ?? 0,
    currentPage,
    search,
    rootQueryKey: rootQueryOptions.queryKey,
  });
  const clearSelection = useDataSourcesDashboardStore((state) => state.clearSelection);
  const { rowSelection, onRowSelectionChange, enableRowSelection } = useDataSourceRowSelection();
  const selectedKind = getSelectedKind(rowSelection);
  const selectedRowIds = Object.keys(rowSelection);
  const pageRowCountOfKind = useMemo(
    () => countPageRowsOfKind(items, expanded, selectedKind),
    [items, expanded, selectedKind]
  );
  const isPageFullySelected = pageRowCountOfKind > 0 && selectedRowIds.length === pageRowCountOfKind;

  // Selection is page-scoped, so any change to what the page shows clears it. The store outlives the page,
  // so the cleanup also clears it on leaving.
  useEffect(() => {
    clearSelection();
    return clearSelection;
  }, [currentPage, search, branchId, clearSelection]);

  const totalCount = data?.total ?? 0;
  // While loading, or searching with no match, the table (or its no-results state) stays instead of the first-run empty state.
  const hasItems = isLoading || isSearching || totalCount > 0;

  // Deleting the last row of the last page leaves an empty page; fall back to the new last page.
  useEffect(() => {
    if (!isLoading && currentPage > 1 && items.length === 0) {
      setCurrentPage(Math.max(1, Math.ceil(totalCount / ROOT_PAGE_SIZE)));
    }
  }, [isLoading, currentPage, items.length, totalCount]);

  // Search results still list the matching folders, so they expand too (to all their data sources).
  const getRowCanExpand = useCallback((row: Row<DataSourceListItem>) => row.original.kind === 'folder', []);

  return (
    <Layout
      showNewHeader
      classes={classes}
      shouldWrapContentBody={false}
      darkMode={darkMode}
      switchDarkMode={switchDarkMode}
    >
      <WorkspaceLockedBanner showNewBanner pageContext="data sources" />

      <main className="tw-flex tw-min-h-0 tw-flex-1 tw-flex-col tw-gap-4 tw-pt-10">
        <PageHeader
          title="Data sources"
          description="Connect, organize, and manage the data sources in your workspace."
          actions={
            <>
              {hasItems && <AddNewDataSourceButton />}
              <AddFolderButton />
            </>
          }
        />

        {hasItems ? (
          <div className="tw-flex tw-flex-col tw-min-h-0 tw-flex-1 tw-gap-2.5">
            <div className="tw-mx-[4.375rem] tw-h-10 tw-flex tw-items-center tw-justify-end tw-border-0 tw-border-b tw-border-solid tw-border-border-weak">
              <div role="group" aria-label="View options" className="tw-flex tw-items-center tw-gap-1">
                {VIEW_ACTIONS.map(({ id, label, icon }) => {
                  return (
                    <Tooltip arrow key={label} content={label}>
                      <Button
                        variant="ghost"
                        size="medium"
                        isLucid
                        iconOnly
                        leadingIcon={icon}
                        aria-label={label}
                        onClick={id === 'collapse-folder' ? handleCollapseFolder : undefined}
                      />
                    </Tooltip>
                  );
                })}
              </div>
            </div>

            <DataTable
              columns={dataSourceColumns}
              data={items}
              getRowId={getDataSourceRowId}
              isLoading={isLoading}
              emptyState={
                items.length === 0 && !isLoading ? (
                  <EmptyState
                    title="No results found"
                    description="Try a different search term."
                    icon={<SearchX size={20} />}
                  />
                ) : undefined
              }
              ariaLabel="Data sources and folders"
              dataCy="data-sources-list"
              rowSelection={rowSelection}
              onRowSelectionChange={onRowSelectionChange}
              enableRowSelection={enableRowSelection}
              getRowCanExpand={getRowCanExpand}
              expanded={expanded}
              onExpandedChange={setExpanded}
              renderExpandedRow={(row) =>
                row.original.kind === 'folder' ? <FolderChildren folder={row.original} /> : null
              }
              scrollResetKey={currentPage}
              renderRow={(row) => <SortableDataSourceRow key={row.id} row={row} />}
              reorder={reorder}
              // Pinned rows come first, so the divider goes after the last one (and its open children).
              renderRowSeparator={(row, nextRow) =>
                row.original.pinned && nextRow && !nextRow.original.pinned ? (
                  <Separator decorative className={DOCKED_SEPARATOR_CLASS} />
                ) : null
              }
              overlay={
                selectedKind && (
                  <DataSourceSelectionBar
                    kind={selectedKind}
                    selectedRowIds={selectedRowIds}
                    pageState={isPageFullySelected ? 'all' : 'some'}
                    className="tw-absolute tw-bottom-4 tw-left-1/2 tw-z-20 -tw-translate-x-1/2"
                  />
                )
              }
              footer={
                <PageFooter
                  page={currentPage}
                  pageSize={ROOT_PAGE_SIZE}
                  totalCount={totalCount}
                  onPageChange={setCurrentPage}
                  singularItemLabel="item"
                />
              }
            />
          </div>
        ) : (
          <>
            <Separator className="tw-mx-[4.375rem] tw-w-auto" />

            <EmptyState
              title="No data sources yet"
              description={`Connect a data source to start managing\nyour workspace data.`}
              icon={<Database size={20} />}
              classes={{ description: 'tw-whitespace-pre-line' }}
            >
              <AddNewDataSourceButton />
            </EmptyState>
          </>
        )}
      </main>
      <Dialogs />
    </Layout>
  );
}
