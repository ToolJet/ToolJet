import React, { useEffect, useMemo, useCallback, useId, useRef, useState } from 'react';
import { useReactTable, getCoreRowModel, flexRender } from '@tanstack/react-table';
import useTableStore from '../../../_stores/tableStore';
import { shallow } from 'zustand/shallow';
import { cloneDeep, get, set } from 'lodash';
import generateColumnsData from '../../../_utils/generateColumnsData';
import {
  getAddNewRowColumns,
  getColumnSelectOptions,
  getNewRowPayloadColumns,
  hasColumnValidation,
  resolveAddNewRowIn,
  toNewRowSelectValue,
} from '../../../_utils/addNewRowConfig';
import useStore from '@/AppBuilder/_stores/store';
import { cn } from '@/lib/utils';
import { Dialog, DialogContent } from '@/components/ui/Rocket';
import { generateCypressDataCy } from '@/modules/common/helpers/cypressHelpers';
import { useModuleContext } from '@/AppBuilder/_contexts/ModuleContext';
import { validateNewRowField } from '../../../_utils/validateNewRowField';
import { AddNewRowForm, FADE_OUT_MS } from './AddNewRowForm';
import {
  getFieldKind,
  getFieldLayout,
  TextControl,
  TextAreaControl,
  NumberControl,
  SelectControl,
  ChipsControl,
  SwitchControl,
  JsonControl,
  RichTextControl,
  RendererControl,
} from './AddNewRowFields';

const prefersReducedMotion = () =>
  typeof window !== 'undefined' && !!window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;

const FOCUSABLE_SELECTOR = 'input, textarea, [role="combobox"], [role="button"], button';

const coreRowModel = getCoreRowModel();

// The editor's right sidebar sits at z-index 1041; the dialog covers it, and its menus (1060) open above it.
const DIALOG_LAYER_CLASS = 'tw-z-[1050]';

export function AddNewRow({
  id,
  hideAddNewRowPopup,
  darkMode,
  allColumns: allTableColumns,
  fireEvent,
  setExposedVariables,
}) {
  const { moduleId } = useModuleContext();
  const columnProperties = useTableStore((state) => state.getColumnProperties(id), shallow);
  const columnSizes = useTableStore((state) => state.getTableProperties(id)?.columnSizes, shallow);
  const addNewRowDetails = useTableStore((state) => state.getAllAddNewRowDetails(id), shallow);
  const updateAddNewRowDetails = useTableStore((state) => state.updateAddNewRowDetails, shallow);
  const clearAddNewRowDetails = useTableStore((state) => state.clearAddNewRowDetails, shallow);
  const removeAddNewRowDetail = useTableStore((state) => state.removeAddNewRowDetail, shallow);
  const updateShouldPersistAddNewRow = useTableStore((state) => state.updateShouldPersistAddNewRow, shallow);
  const disableAddNewRowSave = useTableStore((state) => state.getTableProperties(id)?.disableAddNewRowSave, shallow);
  const addNewRowColumns = useTableStore((state) => state.getTableProperties(id)?.addNewRowColumns, shallow);
  const placement = resolveAddNewRowIn(useTableStore((state) => state.getTableProperties(id)?.addNewRowIn, shallow));
  const multiRow = !!useTableStore((state) => state.getTableProperties(id)?.allowAddingMultipleRows, shallow);
  // every row carries a key for each of the table's columns, whether or not the form shows it
  const allColumns = useMemo(() => getNewRowPayloadColumns(allTableColumns), [allTableColumns]);
  const baseId = useId();
  // the date calendar renders inside the dialog (see DatePickerRenderer's portalId), here
  const datePortalId = `${baseId}-date-portal`;
  // What had focus when the form opened (the footer's add button). A Radix dialog returns focus only to its own
  // trigger, and this one has none, so the dialog puts it back here when it closes.
  const openerRef = useRef(null);
  if (openerRef.current === null && typeof document !== 'undefined') openerRef.current = document.activeElement;
  // A row's errors stay hidden until Add row has been clicked while the row was in the form; after that they follow
  // the edits. A row added later starts clean. Keyed by row index, so removing a row shifts the ones after it.
  const [attemptedRows, setAttemptedRows] = useState(() => new Set());
  // saving: the event is with the app. closing: fading out. busyRef is set by the first Add row or Cancel click,
  // synchronously, so a second click, Enter or Escape in the same instant cannot start a second send or cancel.
  const [activeRow, setActiveRow] = useState(0);
  // what to focus once the next render is on screen: a field (by its data-cy) or the first one of the row
  const [focusRequest, setFocusRequest] = useState(null);
  const [saving, setSaving] = useState(false);
  const [closing, setClosing] = useState(false);
  const busyRef = useRef(false);
  const mountedRef = useRef(true);
  useEffect(
    () => () => {
      mountedRef.current = false;
    },
    []
  );

  const addNewRowDetailsLength = addNewRowDetails.size;
  // the selection can point past the end for a moment after a row is removed or the draft is cleared
  const activeIndex = multiRow ? Math.max(0, Math.min(activeRow, addNewRowDetailsLength - 1)) : 0;

  const getResolvedValue = useStore.getState().getResolvedValue;

  const getDefaultCellValue = useCallback(
    (meta) => {
      const defaultOptionsList = meta?.defaultOptionsList || [];
      switch (meta?.columnType) {
        case 'rating':
          return getResolvedValue(meta.defaultRating) ?? 0;
        case 'boolean':
          return false;
        case 'select':
          return defaultOptionsList.length ? defaultOptionsList.slice(-1)[0]?.value : '';
        case 'newMultiSelect':
          return defaultOptionsList.length ? defaultOptionsList : '';
        case 'tagsV2': {
          // Dynamic options can't be trusted to stay valid, so tagsV2 drops its default list in that
          // case too (mirrors TagsV2ColumnAdapter's own defaultOptionsList gating).
          const useDynamicOptions = getResolvedValue(meta.useDynamicOptions);
          const options = useDynamicOptions ? [] : defaultOptionsList;
          if (!options.length) return '';
          const allowMultipleSelection = getResolvedValue(meta.allowMultipleSelection) ?? false;
          return allowMultipleSelection ? options : options.slice(-1)[0]?.value;
        }
        default:
          return '';
      }
    },
    [getResolvedValue]
  );

  const newEmptyRow = useMemo(() => {
    return allColumns.reduce((accumulator, column) => {
      if (column.columnDef?.meta?.skipAddNewRow) return accumulator;
      const key = column.columnDef.accessorKey;
      accumulator[key] = getDefaultCellValue(column.columnDef?.meta);
      return accumulator;
    }, {});
  }, [allColumns, getDefaultCellValue]);

  useEffect(() => {
    clearAddNewRowDetails(id);
    updateShouldPersistAddNewRow(id, false);
  }, [updateShouldPersistAddNewRow, clearAddNewRowDetails, id]);

  useEffect(() => {
    function discardNewlyAddedRows() {
      clearAddNewRowDetails(id);
      hideAddNewRowPopup();
    }
    setExposedVariables({ discardNewlyAddedRows });
  }, [clearAddNewRowDetails, setExposedVariables, id, hideAddNewRowPopup]);

  useEffect(() => {
    if (addNewRowDetailsLength === 0) {
      updateAddNewRowDetails(id, addNewRowDetailsLength, newEmptyRow);
    }
  }, [addNewRowDetailsLength, id, newEmptyRow, updateAddNewRowDetails]);

  const handleCellValueChange = useCallback(
    (index, name, value, row) => {
      // a nested column ("metadata.team") lives at that path inside the row, not under a key with a dot in it
      const rowDetails = cloneDeep(addNewRowDetails.get(index) ?? row);
      set(rowDetails, name, value);
      updateAddNewRowDetails(id, index, rowDetails);
    },
    [addNewRowDetails, id, updateAddNewRowDetails]
  );

  const addRowTableRef = useRef();

  const columns = useMemo(
    () =>
      [
        ...generateColumnsData({
          columnProperties: getAddNewRowColumns(columnProperties, addNewRowColumns).map((column) => ({
            ...column,
            isEditable: true,
          })),
          columnSizes: columnSizes ?? {},
          defaultColumn: { width: 150 },
          tableData: addNewRowDetailsLength > 0 ? [...addNewRowDetails.values()] : [newEmptyRow],
          id,
          darkMode,
          fireEvent: () => {},
          tableRef: addRowTableRef,
          handleCellValueChange,
          searchText: '',
          columnForAddNewRow: true,
          datePickerPortalId: placement === 'dialog' ? datePortalId : undefined,
          moduleId,
        }).filter(Boolean),
      ].filter(Boolean),
    [
      id,
      columnProperties,
      addNewRowColumns,
      columnSizes,
      darkMode,
      handleCellValueChange,
      newEmptyRow,
      addNewRowDetails,
      addNewRowDetailsLength,
      moduleId,
      placement,
      datePortalId,
    ]
  );

  // Fresh data or row model on every render makes the table reset its page index, which re-renders this form,
  // which hands it fresh data again, without end. Keep both stable and turn the reset off (nothing paginates here).
  const rowsData = useMemo(() => [...addNewRowDetails.values()], [addNewRowDetails]);
  const table = useReactTable({
    data: rowsData,
    columns: columns,
    getCoreRowModel: coreRowModel,
    autoResetAll: false,
  });

  const tableRows = table.getRowModel().rows;
  const row = tableRows[activeIndex];

  const labelOf = (cell) => {
    const { columnDef } = cell.column;
    return typeof columnDef.header === 'string' ? columnDef.header : String(columnDef.accessorKey ?? cell.column.id);
  };
  const dataCyOf = (cell, rowIndex) => `${generateCypressDataCy(labelOf(cell))}-column-${rowIndex}`;
  const validateCell = (cell, rowIndex) => {
    const { columnDef } = cell.column;
    const { validateWidget, validateDates } = useStore.getState();
    return validateNewRowField(columnDef.meta, get(addNewRowDetails.get(rowIndex), columnDef.accessorKey), {
      validateWidget,
      validateDates,
      moduleId,
    });
  };
  const firstInvalidCell = (tableRow) =>
    tableRow.getVisibleCells().find((cell) => !validateCell(cell, tableRow.index).isValid);

  // rows that failed the last Add rows click, and that still fail after the edits since
  const invalidRows = new Set(
    tableRows
      .filter((tableRow) => attemptedRows.has(tableRow.index) && firstInvalidCell(tableRow))
      .map((tableRow) => tableRow.index)
  );

  const fields = (row?.getVisibleCells() ?? []).map((cell, index) => {
    const { columnDef } = cell.column;
    const key = columnDef.accessorKey;
    const columnType = columnDef.meta?.columnType;
    const label = labelOf(cell);
    const labelId = `${baseId}-label-${index}`;
    const value = get(addNewRowDetails.get(row.index), key);
    const onChange = (newValue) => handleCellValueChange(row.index, key, newValue, row.original);
    const validation = validateCell(cell, row.index);
    const error =
      attemptedRows.has(row.index) && !validation.isValid ? (validation.validationError ?? 'Invalid value') : null;
    const errorId = `${baseId}-error-${index}`;
    const invalid = !!error;
    const columnConfig = columnDef.meta ?? {};
    const resolve = (resolvable) =>
      useStore.getState().getResolvedValue(resolvable, { cellValue: value, rowData: row.original }, moduleId);
    const kind = getFieldKind(columnType, { allowMultipleTags: !!resolve(columnConfig.allowMultipleSelection) });
    const options = kind === 'select' || kind === 'chips' ? getColumnSelectOptions(columnConfig, resolve) : [];
    // what the table's own select cells stored: option objects, {label, value} for tags, the bare value for a select
    const onPick = (picked) =>
      onChange(
        toNewRowSelectValue(
          { columnType, allowMultiple: !!resolve(columnConfig.allowMultipleSelection), options },
          picked
        )
      );
    const defaultOptions =
      columnConfig.useDynamicOptions && resolve(columnConfig.useDynamicOptions)
        ? []
        : (columnConfig.defaultOptionsList ?? []);

    let control;
    if (kind === 'text')
      control = (
        <TextControl
          labelId={labelId}
          value={value}
          onChange={onChange}
          columnType={columnType}
          invalid={invalid}
          errorId={errorId}
        />
      );
    else if (kind === 'textarea')
      control = (
        <TextAreaControl labelId={labelId} value={value} onChange={onChange} invalid={invalid} errorId={errorId} />
      );
    else if (kind === 'number')
      control = (
        <NumberControl labelId={labelId} value={value} onChange={onChange} invalid={invalid} errorId={errorId} />
      );
    else if (kind === 'switch') control = <SwitchControl labelId={labelId} value={value} onChange={onChange} />;
    else if (kind === 'json')
      control = <JsonControl labelId={labelId} value={value} onChange={onChange} invalid={invalid} errorId={errorId} />;
    else if (kind === 'richtext')
      control = (
        <RichTextControl
          labelId={labelId}
          value={value}
          onChange={onChange}
          columnType={columnType}
          darkMode={darkMode}
          invalid={invalid}
          errorId={errorId}
        />
      );
    else if (kind === 'select')
      control = (
        <SelectControl
          labelId={labelId}
          options={options}
          value={value}
          defaultValue={defaultOptions.slice(-1)[0]?.value}
          placeholder={columnConfig.placeholder}
          onChange={onPick}
          darkMode={darkMode}
          invalid={invalid}
          errorId={errorId}
        />
      );
    else if (kind === 'chips')
      control = (
        <ChipsControl
          labelId={labelId}
          options={options}
          value={value}
          defaultValues={defaultOptions.map((option) => option.value)}
          placeholder={columnConfig.placeholder}
          onChange={onPick}
          darkMode={darkMode}
          invalid={invalid}
          errorId={errorId}
        />
      );
    else
      control = (
        <RendererControl invalid={invalid}>
          {flexRender(columnDef.cell, { ...cell.getContext(), isEditable: true })}
        </RendererControl>
      );

    return {
      key: cell.id,
      label,
      labelId,
      dataCy: dataCyOf(cell, row.index),
      headerDataCy: `${generateCypressDataCy(label)}-column-header`,
      layout: getFieldLayout(columnType),
      hasValidation: hasColumnValidation(columnConfig),
      isValid: validation.isValid,
      error,
      errorId,
      control,
    };
  });

  // The form fades out and then closes (at once for users who prefer reduced motion).
  const closeWithFade = (afterClose) => {
    const finish = () => {
      // the app may already have closed it (the discardNewlyAddedRows action)
      if (!mountedRef.current) return;
      hideAddNewRowPopup();
      afterClose?.();
    };
    if (prefersReducedMotion()) {
      finish();
      return;
    }
    setClosing(true);
    setTimeout(finish, FADE_OUT_MS);
  };

  // Cancel, Escape and the dialog closing all do the same: tell the app, fade out, close, drop what was typed.
  // Once a row is on its way to the app it can no longer be cancelled.
  const handleCancel = () => {
    if (busyRef.current) return;
    busyRef.current = true;
    fireEvent('onAddNewRowCancelled');
    closeWithFade(() => {
      clearAddNewRowDetails(id);
      setAttemptedRows(new Set());
    });
  };

  const handleSubmit = async () => {
    if (busyRef.current) return;
    // every row is checked before anything is sent: all rows are added, or none
    const invalidRow = tableRows.find((tableRow) => firstInvalidCell(tableRow));
    if (invalidRow) {
      setAttemptedRows(new Set(tableRows.map((tableRow) => tableRow.index)));
      setActiveRow(invalidRow.index);
      setFocusRequest({ dataCy: dataCyOf(firstInvalidCell(invalidRow), invalidRow.index) });
      return;
    }
    busyRef.current = true;
    setSaving(true);
    try {
      // settles when the app's handlers (queries and so on) have finished
      await fireEvent('onNewRowsAdded');
    } catch {
      // what to do when a handler fails is up to the app; the form closes either way
    }
    closeWithFade();
  };

  const addRow = () => {
    updateAddNewRowDetails(id, addNewRowDetailsLength, newEmptyRow);
    setActiveRow(addNewRowDetailsLength);
    setFocusRequest({ dataCy: null });
  };

  const removeRow = () => {
    removeAddNewRowDetail(id, activeIndex);
    setAttemptedRows(
      (attempted) =>
        new Set([...attempted].filter((rowIndex) => rowIndex !== activeIndex).map((i) => (i > activeIndex ? i - 1 : i)))
    );
    setActiveRow(Math.min(activeIndex, addNewRowDetailsLength - 2));
  };

  useEffect(() => {
    if (!focusRequest) return;
    const body = addRowTableRef.current;
    const target = focusRequest.dataCy ? body?.querySelector(`[data-cy="${focusRequest.dataCy}"]`) : body;
    target?.querySelector(FOCUSABLE_SELECTOR)?.focus();
  }, [focusRequest]);

  // a different row starts at its first field
  useEffect(() => {
    if (addRowTableRef.current) addRowTableRef.current.scrollTop = 0;
  }, [activeIndex]);

  const form = (variant) => (
    <AddNewRowForm
      variant={variant}
      saving={saving}
      saveDisabled={!!disableAddNewRowSave}
      closing={closing}
      fields={fields}
      rows={
        multiRow
          ? {
              count: addNewRowDetailsLength,
              active: activeIndex,
              invalidRows,
              onSelect: setActiveRow,
              onAdd: addRow,
              onRemove: removeRow,
            }
          : null
      }
      darkMode={darkMode}
      bodyRef={addRowTableRef}
      onSubmit={handleSubmit}
      onCancel={handleCancel}
      onEscape={handleCancel}
    />
  );

  if (placement === 'dialog') {
    return (
      <Dialog open={!closing} onOpenChange={(open) => !open && handleCancel()}>
        <DialogContent
          showCloseButton={false}
          aria-describedby={undefined}
          // a click on the backdrop must not throw away a half-filled form; Escape and Cancel still close it
          onInteractOutside={(event) => event.preventDefault()}
          onCloseAutoFocus={() => openerRef.current?.focus?.()}
          // above the editor's right sidebar (z-index 1041), which the default z-50 leaves undimmed
          overlayClassName={DIALOG_LAYER_CLASS}
          className={cn(
            DIALOG_LAYER_CLASS,
            'tj-widget-overlay tw-max-h-[min(80vh,720px)] tw-max-w-[500px] tw-overflow-hidden',
            darkMode && 'dark-theme theme-dark'
          )}
        >
          {form('dialog')}
          <div id={datePortalId} />
        </DialogContent>
      </Dialog>
    );
  }

  return form('popover');
}
