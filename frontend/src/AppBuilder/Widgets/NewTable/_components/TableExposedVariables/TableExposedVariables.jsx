import { useEffect, useCallback, useMemo, useRef } from 'react';
import moment from 'moment';
import useTableStore from '../../_stores/tableStore';
import { shallow } from 'zustand/shallow';
import useStore from '@/AppBuilder/_stores/store';
import { exportToCSV, exportToExcel, exportToPDF } from '@/AppBuilder/Widgets/NewTable/_utils/exportData';
import { filterFunctions } from '../Header/_components/Filter/filterUtils';
import { isArray, debounce } from 'lodash';
import { useMounted } from '@/_hooks/use-mount';
import { usePrevious } from '@dnd-kit/utilities';
import { useModuleContext } from '@/AppBuilder/_contexts/ModuleContext';
import { useTableRefresh } from '../../_hooks/useTableRefresh';
import { isEditedFieldsMapValid } from '../../_utils/columnValidity';
import { createTableRowEventOptions } from '../../_utils/tableEventUtils';
import { getTableComponentId } from '../../_utils/tableStoreKey';
// Component to expose variables & fire events from the table
// It might miss some variables which are tightly coupled with the component state
export const TableExposedVariables = ({
  id,
  data,
  setExposedVariables,
  fireEvent,
  table,
  componentName,
  pageIndex = 1,
  lastClickedRowRef,
  hasDataChanged,
  paginationBtnClicked,
}) => {
  const { moduleId } = useModuleContext();
  const editedRows = useTableStore((state) => state.getAllEditedRows(id), shallow);
  const editedFields = useTableStore((state) => state.getAllEditedFields(id), shallow);
  const addNewRowDetails = useTableStore((state) => state.getAllAddNewRowDetails(id), shallow);
  const columnProperties = useTableStore((state) => state.getColumnProperties(id), shallow);
  const allowSelection = useTableStore((state) => state.getTableProperties(id)?.allowSelection, shallow);
  const showBulkSelector = useTableStore((state) => state.getTableProperties(id)?.showBulkSelector, shallow);
  const clientSidePagination = useTableStore((state) => state.getTableProperties(id)?.clientSidePagination, shallow);
  const defaultSelectedRow = useTableStore((state) => state.getTableProperties(id)?.defaultSelectedRow, shallow);
  const defaultSortColumn = useTableStore((state) => state.getTableProperties(id)?.defaultSortColumn, shallow);
  const defaultSortDirection = useTableStore((state) => state.getTableProperties(id)?.defaultSortDirection, shallow);
  const columnSizes = useTableStore((state) => state.getTableProperties(id)?.columnSizes, shallow);
  const clearEditedRows = useTableStore((state) => state.clearEditedRows, shallow);

  const setComponentProperty = useStore((state) => state.setComponentProperty, shallow);
  const { handleRefresh } = useTableRefresh(id, fireEvent);
  const componentId = getTableComponentId(id);

  const mounted = useMounted();

  const lastClickedRow = lastClickedRowRef.current;

  const {
    selectedRows,
    sorting,
    currentPageData,
    filteredData,
    searchText,
    appliedFilters,
    toggleAllRowsSelected,
    setPageIndex,
    setRowSelection,
    setColumnFilters,
    columns,
    columnSizing,
    resetRowSelection,
  } = {
    selectedRows: table.getFilteredSelectedRowModel()?.rows,
    sorting: table.getState()?.sorting,
    currentPageData: table.getPaginationRowModel()?.rows,
    filteredData: table.getFilteredRowModel()?.rows,
    searchText: table.getState().globalFilter ?? '',
    appliedFilters: table.getState().columnFilters,
    toggleAllRowsSelected: table.toggleAllRowsSelected,
    setPageIndex: table.setPageIndex,
    setRowSelection: table.setRowSelection,
    setColumnFilters: table.setColumnFilters,
    columns: table.getAllColumns(),
    columnSizing: table.getState().columnSizing,
    resetRowSelection: table.resetRowSelection,
  };

  const prevSortingLength = useRef(null);
  const selectedRowIdsKeyRef = useRef(null);
  const rowSelection = table.getState().rowSelection ?? {};
  const selectedRowIdsKey = JSON.stringify(
    Object.keys(rowSelection)
      .filter((rowId) => rowSelection[rowId])
      .sort()
  );

  const getColumnName = useCallback(
    (columnId) => {
      const column = table.getColumn(columnId);
      return column.columnDef.header;
    },
    [table]
  );

  const getColumnKey = useCallback(
    (columnId) => {
      const column = table.getColumn(columnId);
      return column.columnDef.accessorKey;
    },
    [table]
  );

  useEffect(() => {
    setExposedVariables({
      currentData: data,
    });
  }, [data, setExposedVariables]);

  useEffect(() => {
    if (editedRows.size > 0) {
      fireEvent('onCellValueChanged');
    }
  }, [editedRows, editedFields, fireEvent]);

  useEffect(() => {
    let updatedData = [...data];
    editedRows.forEach((value, key) => {
      updatedData[key] = value;
    });

    setExposedVariables({
      changeSet: Object.fromEntries(editedFields),
      dataUpdates: Object.fromEntries(editedRows),
      updatedData: updatedData,
    });
  }, [data, editedRows, editedFields, setExposedVariables]);

  // isValid is true only while every currently-edited cell - both the existing-row
  // changeSet and any in-progress add-new-row draft - passes its column's own
  // validation (the same check each column adapter already runs for its own
  // .is-invalid styling, see columnValidity.js).
  const isValid = useMemo(
    () =>
      isEditedFieldsMapValid(editedFields, columnProperties) &&
      isEditedFieldsMapValid(addNewRowDetails, columnProperties),
    [editedFields, addNewRowDetails, columnProperties]
  );

  useEffect(() => {
    setExposedVariables({ isValid });
  }, [isValid, setExposedVariables]);

  useEffect(() => {
    if (addNewRowDetails) {
      setExposedVariables({
        newRows: [...addNewRowDetails.values()],
      });
    }
  }, [addNewRowDetails, setExposedVariables]);

  useEffect(() => {
    if (!allowSelection) {
      return table.toggleAllRowsSelected(false);
    }
    if (allowSelection && !showBulkSelector) {
      return table.toggleAllRowsSelected(false);
    }
  }, [allowSelection, showBulkSelector, table, setExposedVariables]);

  // Expose selected rows
  useEffect(() => {
    if (allowSelection && showBulkSelector) {
      setExposedVariables({
        selectedRows: selectedRows.map((row) => row.original),
        selectedRowsId: selectedRows.map((row) => row.id),
      });
    } else {
      setExposedVariables({
        selectedRows: [],
        selectedRowsId: [],
      });
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [selectedRows, allowSelection, setExposedVariables, fireEvent, lastClickedRow, showBulkSelector]); // Didn't add mounted as it's not a dependency

  // Expose page index
  useEffect(() => {
    setExposedVariables({ pageIndex });

    // Fire page events only when the page was changed using pagination buttons and input in table footer,
    // not when using setPage CSA to maintain backward compatibility
    if (paginationBtnClicked.current && mounted) {
      fireEvent('onPageChanged');
      if (paginationBtnClicked.current === 'nextPage') {
        fireEvent('onNextPageClicked');
      } else if (paginationBtnClicked.current === 'previousPage') {
        fireEvent('onPreviousPageClicked');
      }
    }
    paginationBtnClicked.current = false; // reset the flag

    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [pageIndex, setExposedVariables, fireEvent]); // Didn't add mounted as it's not a dependency

  // Expose sort applied
  useEffect(() => {
    if (sorting.length > 0) {
      const sortApplied = [
        {
          column: getColumnName(sorting[0].id),
          columnKey: getColumnKey(sorting[0].id),
          direction: sorting[0].desc ? 'desc' : 'asc',
        },
      ];
      setExposedVariables({ sortApplied });
      fireEvent('onSort');
      prevSortingLength.current = sorting.length;
    } else {
      setExposedVariables({ sortApplied: [] });
      prevSortingLength.current && fireEvent('onSort');
      prevSortingLength.current = null;
    }
  }, [sorting, getColumnName, getColumnKey, setExposedVariables, fireEvent]);

  //   // Expose current page data
  useEffect(() => {
    setExposedVariables({ currentPageData: currentPageData.map((row) => row.original) });
  }, [currentPageData, setExposedVariables]);

  //   Expose filtered data
  useEffect(() => {
    setExposedVariables({ filteredData: filteredData.map((row) => row.original) });
  }, [filteredData, setExposedVariables, fireEvent]);

  // Expose search text
  useEffect(() => {
    setExposedVariables({ searchText });
    mounted && fireEvent('onSearch');
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [searchText, setExposedVariables, fireEvent]); // Didn't add mounted as it's not a dependency

  // Expose applied filters
  useEffect(() => {
    setExposedVariables({ filters: appliedFilters.map((filter) => filter.value) });
    mounted && fireEvent('onFilterChanged');
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [appliedFilters, setExposedVariables, fireEvent]); // Didn't add mounted as it's not a dependency

  // CSA for select & deselect all rows in table
  useEffect(() => {
    function selectAllRows() {
      if (showBulkSelector) {
        toggleAllRowsSelected(true);
      }
    }
    function deselectAllRows() {
      if (showBulkSelector) {
        toggleAllRowsSelected(false);
      }
    }
    setExposedVariables({
      selectAllRows,
      deselectAllRows,
    });
  }, [setExposedVariables, showBulkSelector, toggleAllRowsSelected]);

  // CSA to set page index
  useEffect(() => {
    function setPage(targetPageIndex = 1) {
      const numericTarget = Number(targetPageIndex);
      const isPositiveInteger = Number.isInteger(numericTarget) && numericTarget >= 1;
      // Server-side pagination doesn't hand the widget enough rows to compute a real
      // page count, so only reject an out-of-range target when it's actually knowable.
      const pageCount = table.getPageCount();
      const knowsUpperBound = !table.options.manualPagination && Number.isFinite(pageCount) && pageCount > 0;
      const isInRange = !knowsUpperBound || numericTarget <= pageCount;

      if (!isPositiveInteger || !isInRange) {
        useStore.getState().debugger.log({
          logLevel: 'error',
          type: 'component',
          kind: 'component',
          key: `Table "${componentName}" - setPage called with an invalid page`,
          componentId,
          strace: 'page_level',
          message: knowsUpperBound
            ? `setPage() was called with ${JSON.stringify(
                targetPageIndex
              )}, which is not a valid page number. Expected an integer between 1 and ${pageCount}.`
            : `setPage() was called with ${JSON.stringify(
                targetPageIndex
              )}, which is not a valid page number. Expected a positive integer.`,
          error: { componentId, value: targetPageIndex },
          errorTarget: 'Component Property',
          timestamp: moment().toISOString(),
        });
        return;
      }

      setExposedVariables({ pageIndex: numericTarget });
      setPageIndex(numericTarget - 1);
    }
    setExposedVariables({ setPage });
  }, [setPageIndex, setExposedVariables, table, componentName, componentId]);

  useEffect(() => {
    if (selectedRows.length === 0 && allowSelection && !showBulkSelector) {
      setExposedVariables({
        selectedRow: {},
        selectedRowId: null,
      });
    } else if (Object.keys(lastClickedRow).length > 0) {
      setExposedVariables({
        selectedRow: lastClickedRow?.row ?? {},
        selectedRowId: isNaN(lastClickedRow?.index) ? String(lastClickedRow?.index) : lastClickedRow?.index,
      });
    } else if (selectedRows.length > 0 && allowSelection && !showBulkSelector) {
      // A selection made without a click (defaultSelectedRow, selectRow CSA) can be wiped by the reset branch
      // above in a render that still holds the pre-selection state; re-sync from the real selection.
      const [{ original, index }] = selectedRows;
      setExposedVariables({
        selectedRow: original,
        selectedRowId: isNaN(index) ? String(index) : index,
      });
    }
  }, [allowSelection, lastClickedRow, selectedRows, setExposedVariables, showBulkSelector]);

  // Declared after the selectedRow(s) exposing effects and before the data-change effect below: the event must
  // see fresh selectedRow(s), and the data-change effect re-bases selectedRowIdsKeyRef after this one has run.
  useEffect(() => {
    const previousKey = selectedRowIdsKeyRef.current;
    selectedRowIdsKeyRef.current = selectedRowIdsKey;
    if (previousKey !== null && previousKey !== selectedRowIdsKey) {
      fireEvent('onRowSelectionChanged');
    }
  }, [selectedRowIdsKey, fireEvent]);

  // Clear dataUpdates & changeSet when data is changed
  useEffect(() => {
    if (!hasDataChanged) return;
    clearEditedRows(id);
    setExposedVariables({ dataUpdates: [], changeSet: {}, updatedData: data });
  }, [hasDataChanged, clearEditedRows, id, setExposedVariables, data]);

  useEffect(() => {
    if (!hasDataChanged) return;
    resetRowSelection();
    // A data change resets the selection (or applies defaultSelectedRow); that is not a user selection change.
    selectedRowIdsKeyRef.current = JSON.stringify([]);
    function selectRow(key, value) {
      const index = data.findIndex((item) => item[key] == value);
      const item = index !== -1 ? data[index] : null;
      if (item) {
        setRowSelection({ [index]: true });
        selectedRowIdsKeyRef.current = JSON.stringify([String(index)]);
      }
      setExposedVariables({
        selectedRow: item === null ? {} : item,
        selectedRowId: item === null ? item : isNaN(index) ? String(index) : index,
      });
    }
    if (defaultSelectedRow) {
      lastClickedRowRef.current = {};
      const key = Object?.keys(defaultSelectedRow)[0] ?? '';
      const value = defaultSelectedRow?.[key] ?? undefined;
      if (key && (value !== undefined || value !== null)) {
        selectRow(key, value);
      }
    } else {
      setExposedVariables({
        selectedRow: {},
        selectedRowId: null,
      });
    }
  }, [
    data,
    defaultSelectedRow,
    setExposedVariables,
    setRowSelection,
    resetRowSelection,
    hasDataChanged,
    lastClickedRowRef,
  ]);

  useEffect(() => {
    // onRowClicked event will be fired when a row is clicked
    // it should be triggered even when allowSelection is false which is handled in the handleRowClick()
    if (allowSelection && Object.keys(lastClickedRow).length > 0) {
      fireEvent('onRowClicked', createTableRowEventOptions(lastClickedRow.index));
    }
  }, [lastClickedRow, fireEvent, allowSelection]);

  useEffect(() => {
    function selectRow(key, value) {
      const index = data.findIndex((item) => item[key] == value);
      if (index === -1) {
        useStore.getState().debugger.log({
          logLevel: 'error',
          type: 'component',
          kind: 'component',
          key: `Table "${componentName}" - selectRow called with no matching row`,
          componentId,
          strace: 'page_level',
          message: `selectRow() was called with key ${JSON.stringify(key)} and value ${JSON.stringify(
            value
          )}, which matched no row. The current selection was left unchanged.`,
          error: { componentId, key, value },
          errorTarget: 'Component Property',
          timestamp: moment().toISOString(),
        });
        return;
      }
      const item = data[index];
      setRowSelection({ [index]: true });
      lastClickedRowRef.current = {};
      setExposedVariables({
        selectedRow: item,
        selectedRowId: isNaN(index) ? String(index) : index,
      });
    }

    function deselectRow(key, value) {
      const index = data.findIndex((item) => item[key] == value);
      const item = index !== -1 ? data[index] : null;
      if (item) {
        setRowSelection({ [index]: false });
      }
      setExposedVariables({
        selectedRow: {},
        selectedRowId: null,
      });
    }

    function selectRows(key, values) {
      const valueArray = Array.isArray(values) ? values : [values];

      const currentSelection = table.getState().rowSelection || {};
      const newSelection = { ...currentSelection };

      valueArray.forEach((value) => {
        const index = data.findIndex((item) => item[key] == value);
        if (index !== -1) {
          newSelection[index] = true;
        }
      });

      setRowSelection(newSelection);
    }

    function deselectRows(key, values) {
      const valueArray = Array.isArray(values) ? values : [values];

      const currentSelection = table.getState().rowSelection || {};
      const newSelection = { ...currentSelection };

      valueArray.forEach((value) => {
        const index = data.findIndex((item) => item[key] == value);
        if (index !== -1) {
          newSelection[index] = false;
        }
      });

      setRowSelection(newSelection);
    }

    setExposedVariables({ selectRow, deselectRow, selectRows, deselectRows });
  }, [data, lastClickedRowRef, setExposedVariables, setRowSelection, fireEvent, table]);

  // CSA to set & clear filters
  useEffect(() => {
    function setFilters(_filters) {
      if (!isArray(_filters)) return;
      const filterArr = [];
      const invalidFilters = [];
      _filters.forEach((_filter) => {
        const { column = '', value = '', condition = '' } = _filter;
        const columnId = columns.find((col) => col.columnDef?.header === column)?.id;
        if (columnId && filterFunctions[condition]) {
          filterArr.push({ id: columnId, value: { column, condition, value } });
        } else {
          invalidFilters.push(_filter);
        }
      });
      if (invalidFilters.length > 0) {
        useStore.getState().debugger.log({
          logLevel: 'error',
          type: 'component',
          kind: 'component',
          key: `Table "${componentName}" - setFilters called with an invalid filter`,
          componentId,
          strace: 'page_level',
          message: `setFilters() was called with ${JSON.stringify(
            invalidFilters
          )}, which references a column or condition not found on this table. Expected a configured column name and one of the supported filter conditions.`,
          error: { componentId, value: invalidFilters },
          errorTarget: 'Component Property',
          timestamp: moment().toISOString(),
        });
        return;
      }
      setColumnFilters(filterArr);
    }
    function clearFilters() {
      setColumnFilters([]);
    }
    setExposedVariables({ clearFilters, setFilters });
  }, [setColumnFilters, setExposedVariables, columns, componentName, componentId]);

  // CSA to set sort programmatically
  const setSort = useCallback(
    (columnKey, direction) => {
      if (columnKey === undefined && direction === undefined) {
        table.setSorting([]);
        return;
      }
      if (direction !== 'asc' && direction !== 'desc' && direction !== 'auto') {
        // eslint-disable-next-line no-console
        console.warn(`setSort: invalid direction "${direction}" — expected 'asc', 'desc' or 'auto'`);
        return;
      }
      const tanstackId = columns.find((col) => col.columnDef?.accessorKey === columnKey)?.id;
      if (!tanstackId) {
        // eslint-disable-next-line no-console
        console.warn(`setSort: column key "${columnKey}" not found`);
        return;
      }
      let desc;
      if (direction === 'auto') {
        const currentSort = table.getState().sorting?.find((s) => s.id === tanstackId);
        desc = currentSort ? !currentSort.desc : false;
      } else {
        desc = direction === 'desc';
      }
      table.setSorting([{ id: tanstackId, desc }]);
    },
    [columns, table]
  );

  useEffect(() => {
    setExposedVariables({ setSort });
  }, [setExposedVariables, setSort]);

  useEffect(() => {
    if (!defaultSortColumn || !defaultSortDirection || defaultSortDirection === 'auto') return;
    setSort(defaultSortColumn, defaultSortDirection);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [defaultSortColumn, defaultSortDirection]);

  // CSA to download table data
  useEffect(() => {
    function downloadTableData(format) {
      switch (format) {
        case 'csv':
          exportToCSV(table, componentName);
          break;
        case 'xlsx':
          exportToExcel(table, componentName);
          break;
        case 'pdf':
          exportToPDF(table, componentName);
          break;
      }
    }
    setExposedVariables({ downloadTableData });
  }, [componentName, setExposedVariables, table]);

  // Create debounced function using useRef to persist between renders
  const debouncedSetProperty = useRef(
    debounce((sizing) => {
      setComponentProperty(componentId, 'columnSizes', sizing, 'properties', 'value', false, moduleId);
    }, 300)
  ).current;

  useEffect(() => {
    if (Object.keys(columnSizing).length > 0) {
      debouncedSetProperty({ ...columnSizes, ...columnSizing });
    }

    // Cleanup debounced function on unmount
    return () => {
      debouncedSetProperty.cancel();
    };
  }, [columnSizing, columnSizes, debouncedSetProperty, componentId]);

  useEffect(() => {
    function discardChanges() {
      setExposedVariables({ dataUpdates: [], changeSet: {} });
      clearEditedRows(id);
    }
    setExposedVariables({ discardChanges });
  }, [clearEditedRows, id, setExposedVariables]);

  // CSA to refresh table data — reruns the query(ies) the table's data depends on
  useEffect(() => {
    setExposedVariables({ refreshTable: handleRefresh });
  }, [handleRefresh, setExposedVariables]);

  return null;
};
