import React, { useState } from 'react';
import { PanelLeftClose, Plus, TriangleAlert } from 'lucide-react';
import { Button } from '@/components/ui/Rocket/Button/Button';
import { SearchInput } from '@/components/ui/Rocket/SearchInput/SearchInput';
import { Skeleton } from '@/components/ui/Rocket/Skeleton/Skeleton';
import {
  SidePanel,
  SidePanelBody,
  SidePanelHeader,
  SidePanelSection,
} from '@/components/ui/Rocket/SidePanel/SidePanel';
import Tooltip from '@/components/ui/Rocket/Tooltip';
import TruncatedText from '@/components/ui/Rocket/Tooltip/TruncatedText';
import { authenticationService } from '@/_services/authentication.service';
import posthogHelper from '@/modules/common/helpers/posthogHelper';
import { SCHEMA_ENV_TOOLTIP } from '../constants';
import { useTjdbGitLock } from './useTjdbGitLock';
import CreateTableDrawer from '../Drawers/CreateTableDrawer';
import { useTooljetDatabaseContext } from '../TooljetDatabaseContext';
import { TableRow } from './TableRow';
import { useTableActions } from './TableActionsHost';
import { useMissingTablesQuery, useRefreshTables } from './tablesQuery';
import type { TjdbTable } from '../TooljetDatabaseContext';
import { useTableDisplayName } from '../_stores/tjdbStore';

export interface TablesPanelProps {
  /** Hides the panel. Showing it again is the page's job. */
  onCollapse: () => void;
}

// The left panel of the database page: lists the workspace's tables, searches them, creates one, and carries each
// table's row menu.
export function TablesPanel({ onCollapse }: TablesPanelProps) {
  const { openTable, canEditTjdb, canEditSchema, tablesLimitReached, organizationId, loadingState, ...page } =
    useTooljetDatabaseContext();
  const tables = page.tables as TjdbTable[];
  const loading = loadingState;
  const refreshTables = useRefreshTables(organizationId);
  // After a delete the open tabs drop the deleted table on their own.
  const { run, host } = useTableActions({ refetchTables: () => refreshTables({ limit: true }) });
  const [query, setQuery] = useState('');
  const [createOpen, setCreateOpen] = useState(false);

  const displayName = useTableDisplayName();
  const needle = query.trim().toLowerCase();
  const visible = needle
    ? tables.filter((table) => displayName(table.table_name).toLowerCase().includes(needle))
    : tables;
  // Only the tables that never arrived: one that is on another branch needs no notice here. Nothing on error.
  const missingQuery = useMissingTablesQuery(organizationId);
  const missing = (missingQuery.isError ? [] : (missingQuery.data ?? []))
    .filter((table) => table.is_dummy)
    .map((table) => ({ id: table.co_relation_id, apps: table.used_by.map((user) => user.name).join(', ') }))
    .filter(({ id, apps }) => `${id} ${apps}`.toLowerCase().includes(needle));
  // Only an environment block explains itself (it replaces the button's name as the tooltip); a missing permission is a
  // different reason.
  const { createLockReason } = useTjdbGitLock();
  const createTooltip = canEditTjdb
    ? !canEditSchema
      ? SCHEMA_ENV_TOOLTIP
      : (createLockReason ?? undefined)
    : undefined;

  const handleCreate = () => {
    // `currentUserValue` is a getter the service's inferred type does not list.
    const { currentUserValue } = authenticationService as { currentUserValue?: { organization_id?: string } };
    posthogHelper?.captureEvent('click_add_tooljet_table_button', {
      workspace_id:
        currentUserValue?.organization_id || authenticationService?.currentSessionValue?.current_organization_id,
      datasource: 'tooljet_db',
    });
    setCreateOpen(true);
  };

  return (
    <SidePanel aria-label="Tables" data-cy="all-table-column">
      <SidePanelHeader
        title="Database"
        actions={
          <>
            <Tooltip content={createTooltip ?? 'Create new table'} isTooltipForInteractiveDisabledElement>
              <Button
                variant="ghost"
                size="medium"
                iconOnly
                aria-label="Create new table"
                data-cy="add-table-button"
                disabled={!canEditSchema || !!createLockReason || tablesLimitReached}
                onClick={handleCreate}
              >
                <Plus />
              </Button>
            </Tooltip>
            <Button
              variant="ghost"
              size="medium"
              iconOnly
              aria-label="Collapse tables panel"
              data-cy="collapse-tables-panel"
              onClick={onCollapse}
            >
              <PanelLeftClose />
            </Button>
          </>
        }
      />
      <SidePanelSection label="All tables" count={visible.length} data-cy="all-tables-subheader" />
      <div className="tw-px-3">
        <SearchInput
          aria-label="Search tables"
          placeholder="Search tables"
          value={query}
          onValueChange={setQuery}
          data-cy="tables-search-bar"
        />
      </div>
      <SidePanelBody>
        {loading && tables.length === 0 && (
          <>
            <Skeleton className="tw-h-8 tw-w-full" />
            <Skeleton className="tw-h-8 tw-w-full" />
            <Skeleton className="tw-h-8 tw-w-full" />
          </>
        )}
        {visible.map((table) => (
          <TableRow
            key={table.id}
            table={table}
            onSelect={openTable}
            onAction={run}
            canEditTjdb={canEditTjdb}
            canEditSchema={canEditSchema}
          />
        ))}
        {!needle && !loading && tables.length === 0 && (
          <div
            className="tw-flex tw-flex-col tw-items-center tw-gap-0.5 tw-px-2 tw-py-4 tw-text-center"
            data-cy="tables-panel-empty"
          >
            <p className="tw-m-0 tw-font-title-default tw-text-text-default">No tables yet</p>
            <p className="tw-m-0 tw-font-body-small tw-text-text-placeholder">Tables you create will appear here.</p>
          </div>
        )}
        {needle && visible.length === 0 && missing.length === 0 && (
          <p className="tw-m-0 tw-px-2 tw-py-1.5 tw-font-body-default tw-text-text-placeholder">
            {`No tables match "${query.trim()}"`}
          </p>
        )}
        {!loading && missing.length > 0 && (
          <div data-cy="missing-tables">
            <SidePanelSection className="tw-px-2" label="Missing tables" count={missing.length} />
            {missing.map(({ id, apps }) => (
              <div key={id} className="tw-flex tw-gap-2 tw-px-2 tw-py-1.5" data-cy="missing-table">
                <TriangleAlert className="tw-mt-0.5 tw-size-4 tw-shrink-0 tw-text-icon-warning" aria-hidden />
                <div className="tw-min-w-0 tw-flex-1">
                  <TruncatedText content={id} className="tw-m-0 tw-font-body-default tw-text-text-default">
                    {id}
                  </TruncatedText>
                  <TruncatedText content={apps} className="tw-m-0 tw-font-body-small tw-text-text-placeholder">
                    {apps}
                  </TruncatedText>
                </div>
              </div>
            ))}
          </div>
        )}
      </SidePanelBody>
      <CreateTableDrawer isOpen={createOpen} onClose={() => setCreateOpen(false)} />
      {host}
    </SidePanel>
  );
}
