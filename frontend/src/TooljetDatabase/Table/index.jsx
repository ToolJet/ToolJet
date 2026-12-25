import React, { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { isEmpty } from 'lodash';
import { useTooljetDatabaseContext } from '../TooljetDatabaseContext';
import TableFooter from './Footer';
import { isSqlModeDisabled, isTableMissingFromEnvironment } from '../constants';
import TjdbTableHeader from './Header';
import { AddDataMenu } from './AddDataMenu';
import { TableGrid } from './Grid/TableGrid';
import { useTjdbGitLock } from '../TablesPanel/useTjdbGitLock';
import { LinkButton } from '@/components/ui/Rocket/LinkButton/LinkButton';
import { EmptyAndNoResultsState } from '@/components/ui/Rocket/EmptyAndNoResultsState/EmptyAndNoResultsState';
import {
  convertDateToTimeZoneFormatted,
  getLocalTimeZone,
} from '@/AppBuilder/QueryManager/QueryEditors/TooljetDatabase/util';
import { useTjdbStore, useTjdbActions, selectView } from '../_stores/tjdbStore';
import { useTableMetadata } from '../metadata/useTableMetadata';
import './styles.scss';

const TIMESTAMP_TYPE = 'timestamp with time zone';

const Table = () => {
  const {
    organizationId,
    tables,
    columns,
    selectedTable,
    selectedTableData,
    setColumns,
    rowsLoading,
    rowsRefetching,
    rowsError,
    setForeignKeys,
    configurations,
    setConfigurations,
    getConfigurationProperty,
    canEditTjdb,
    canEditSchema,
    totalRecords,
  } = useTooljetDatabaseContext();
  const { editLockReason } = useTjdbGitLock();
  // Read the open table from the list, which a pull or push keeps fresh; the selection is a copy from when it opened.
  const isSchemaLockedByGit = !!editLockReason(tables.find((table) => table.id === selectedTable.id));
  const selectedEnvironment = useTjdbStore((state) => state.selectedEnvironment);
  const developmentEnvironment = useTjdbStore((state) => state.environments.find((env) => env.priority === 1));
  const hasQueryFilters = useTjdbStore((state) => Object.keys(selectView(state).queryFilters).length > 0);
  const selectedTableMissingFromEnvironment = isTableMissingFromEnvironment(
    tables,
    selectedTable.id,
    selectedEnvironment
  );
  const { setQueryFilters, openTableView, setScrollTop, switchEnvironment, dropViewRulesForMissingColumns } =
    useTjdbActions();

  // Read, not subscribed to: the grid uses it once, when its rows first render, and its own reports would otherwise
  // re-render this page after every scroll pause.
  const initialScrollTop = useTjdbStore.getState().views[selectedTable.id]?.scrollTop ?? 0;
  const tableId = selectedTable.id;
  const handleScrollEnd = useCallback((scrollTop) => setScrollTop(tableId, scrollTop), [setScrollTop, tableId]);

  const [isCreateRowDrawerOpen, setIsCreateRowDrawerOpen] = useState(false);
  const [isBulkUploadDrawerOpen, setIsBulkUploadDrawerOpen] = useState(false);
  const [isSeedDataDrawerOpen, setIsSeedDataDrawerOpen] = useState(false);
  const [isCreateColumnDrawerOpen, setIsCreateColumnDrawerOpen] = useState(false);
  const [filterEnable, setFilterEnable] = useState(false);

  const prevSelectedTableRef = useRef({});

  // A table staging lacks cannot load there; the fallback effect below moves to Development and loads it.
  const metadata = useTableMetadata(organizationId, selectedTable, {
    enabled: !selectedTableMissingFromEnvironment,
  });
  const metadataFor = `${selectedEnvironment?.id ?? ''}|${selectedTable.id}`;
  // The environment and table the context's columns were read for. Rows are cached per table and can arrive before
  // the columns, and rendered against another table's columns every cell reads NULL.
  const [columnsFor, setColumnsFor] = useState(null);
  const rulesCheckedFor = useRef(null);
  // A table opened from the cache gets its view one effect later; rules it carries must be checked once it exists.
  const hasView = useTjdbStore((state) => !!state.views[selectedTable.id]);

  // A layout effect, so a table whose metadata is already cached gets its columns before anything is painted.
  useLayoutEffect(() => {
    const data = metadata.data;
    if (!data) return;
    // Once per environment and table: later reads of the same table (after a schema edit) must not undo a filter the
    // user has set since.
    const checkedKey = `${metadataFor}|${hasView}`;
    if (rulesCheckedFor.current !== checkedKey) {
      rulesCheckedFor.current = checkedKey;
      // Before the columns are set, so the one render that follows has no rule naming a column this environment lacks.
      dropViewRulesForMissingColumns(
        selectedTable.id,
        data.columns.map((column) => column.accessor)
      );
    }
    setConfigurations(data.configurations);
    setColumns(data.columns);
    setForeignKeys([...data.foreignKeys]);
    setColumnsFor(metadataFor);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [metadata.data, metadataFor, hasView]);

  useEffect(() => {
    if (prevSelectedTableRef.current.id !== selectedTable.id && !isEmpty(selectedTable)) {
      openTableView(selectedTable.id);
    }
    prevSelectedTableRef.current = selectedTable;

    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [selectedTable]);

  // Development itself lacks a table that git dropped: there is nowhere further to fall back to.
  const droppedInDevelopment = selectedTableMissingFromEnvironment && selectedEnvironment?.priority === 1;

  useEffect(() => {
    if (selectedTableMissingFromEnvironment && !droppedInDevelopment && developmentEnvironment)
      switchEnvironment(developmentEnvironment);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [selectedTableMissingFromEnvironment, selectedTable.id]);

  // Primary keys first, as the grid pins the first of them next to the checkbox column.
  const gridColumns = useMemo(
    () =>
      [
        ...columns.filter((column) => column.constraints_type?.is_primary_key),
        ...columns.filter((column) => !column.constraints_type?.is_primary_key),
      ].map((column) => {
        if (column.dataType !== TIMESTAMP_TYPE) return column;
        const timeZone = getConfigurationProperty(column.Header, 'timezone', getLocalTimeZone());
        return {
          ...column,
          timezone: timeZone,
          formatValue: (value) => convertDateToTimeZoneFormatted(value, timeZone),
        };
      }),
    // getConfigurationProperty is rebuilt every render and only reads `configurations`.
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [columns, configurations]
  );

  // The grid works on raw rows: row ids and the delete filter come from them. Timestamps are shown in the time zone
  // configured for their column, which is data the grid knows nothing about, so the column carries the formatter.
  const gridRows = selectedTableData;

  if (!selectedTable) return null;

  if (droppedInDevelopment) {
    return (
      <div className="tw-flex tw-justify-center tw-py-16">
        <EmptyAndNoResultsState
          variant="empty"
          title="This table was dropped in git"
          description="Development no longer has it. Switch environments to see the copy that is left, or delete it."
        />
      </div>
    );
  }

  // Until this table's columns are read, the rows are not shown: they would sit under another table's columns.
  const metadataFailed = metadata.isError && !metadata.data;
  // A failed read of the rows is not an empty table: it says why, and offers to read again.
  const rowsFailed = !!rowsError && !metadataFailed;
  const gridLoading = rowsLoading || columnsFor !== metadataFor;
  const isEmptyTable = gridRows.length === 0 && !gridLoading && !rowsFailed;
  // Only a table with no rows at all loses the add row. A filter with no match, or a page emptied by a delete while the
  // table has more, keeps it mounted: unmounting would drop an inline draft.
  const hasNoRowsAtAll = isEmptyTable && !hasQueryFilters && !totalRecords;

  return (
    <div>
      <TjdbTableHeader
        isCreateColumnDrawerOpen={isCreateColumnDrawerOpen}
        setIsCreateColumnDrawerOpen={setIsCreateColumnDrawerOpen}
        isCreateRowDrawerOpen={isCreateRowDrawerOpen}
        setIsCreateRowDrawerOpen={setIsCreateRowDrawerOpen}
        setIsBulkUploadDrawerOpen={setIsBulkUploadDrawerOpen}
        isBulkUploadDrawerOpen={isBulkUploadDrawerOpen}
        isSeedDataDrawerOpen={isSeedDataDrawerOpen}
        setIsSeedDataDrawerOpen={setIsSeedDataDrawerOpen}
        setFilterEnable={setFilterEnable}
      />
      {/* 48px navbar + 48px toolbar + the 48px page footer, plus whatever the page puts above the table (the tab strip). */}
      <div
        className="tw-flex tw-flex-col"
        style={{ height: 'calc(100vh - 144px - var(--tjdb-above-table, 0px))' }}
        data-cy="tjdb-table-area"
      >
        {metadataFailed || rowsFailed ? (
          <div className="tw-flex tw-flex-1 tw-items-center tw-justify-center">
            {/* The design has no error state; its text-and-link layout is the no-results one. */}
            <EmptyAndNoResultsState
              variant="no-results"
              title="Could not load this table"
              description={metadataFailed ? 'Its columns could not be read.' : rowsError.message}
              action={
                <LinkButton onClick={() => (metadataFailed ? metadata.refetch() : rowsError.retry())}>
                  Try again
                </LinkButton>
              }
            />
          </div>
        ) : (
          <div className={isEmptyTable ? 'tw-shrink-0' : 'tw-min-h-0 tw-flex-1'}>
            <TableGrid
              key={selectedTable.id}
              initialScrollTop={initialScrollTop}
              onScrollEnd={handleScrollEnd}
              columns={gridColumns}
              rows={gridRows}
              isLoading={gridLoading}
              isRefetching={rowsRefetching}
              canEditSchema={canEditSchema && !isSchemaLockedByGit}
              canSelectRows={canEditTjdb}
              canEditCells={canEditTjdb}
              canAddRows={canEditTjdb && !hasNoRowsAtAll}
              onAddColumn={() => setIsCreateColumnDrawerOpen(true)}
            />
          </div>
        )}
        {isEmptyTable && !metadataFailed && (
          <div className="tw-flex tw-flex-1 tw-items-center tw-justify-center">
            {filterEnable ? (
              <EmptyAndNoResultsState
                variant="no-results"
                action={<LinkButton onClick={() => setQueryFilters({})}>Clear filters</LinkButton>}
              />
            ) : (
              <EmptyAndNoResultsState
                variant="empty"
                action={
                  <AddDataMenu
                    onAddRow={() => setIsCreateRowDrawerOpen(true)}
                    onBulkUpload={() => setIsBulkUploadDrawerOpen(true)}
                    onSeedData={() => setIsSeedDataDrawerOpen(true)}
                    hideSeedDataOption={isSqlModeDisabled()}
                  />
                }
              />
            )}
          </div>
        )}
      </div>
      <TableFooter dataLoading={rowsLoading || rowsRefetching} />
    </div>
  );
};

export default Table;
