import React from 'react';
import { isoDateLabel } from './isoDateLabel';
import { columnOptionList } from './columnOptions';
import _ from 'lodash';
import moment from 'moment';
import { v4 as uuidv4 } from 'uuid';
import useStore from '@/AppBuilder/_stores/store';
import {
  StringColumn,
  NumberColumn,
  BooleanColumn,
  DatepickerColumn,
  LinkColumn,
  ImageColumn,
  CustomSelectColumn,
  TagsV2Column,
  TextColumn,
  JsonColumn,
  MarkdownColumn,
  HTMLColumn,
  ButtonColumnGroup,
  // Deprecated columns
  TagsColumn,
  RadioColumn,
  ToggleColumn,
  CustomDropdownColumn,
  RatingColumn,
} from '../_components/DataTypes';
import useTableStore from '../_stores/tableStore';
import { normalizeButtonEvent } from './normalizeButtonEvent';
import { buttonDisplayOf } from './rowActionIcon';
import { getDatePlaceholder } from './addNewRowConfig';
import { getTableComponentId } from './tableStoreKey';
import { createTableRowEventOptions } from './tableEventUtils';
import SelectSearch from 'react-select-search';
import { parseDate, getDateTimeFormat } from '@/AppBuilder/Shared/DataTypes/renderers/DatePickerRenderer';

// Module-level singleton for text measurement (avoids creating canvas on every call)
let _measureCanvas = null;
const getMeasureContext = () => {
  if (!_measureCanvas) {
    _measureCanvas = document.createElement('canvas');
  }
  const ctx = _measureCanvas.getContext('2d');
  ctx.font = '500 12px "IBM Plex Sans"';
  return ctx;
};

// Calculate width needed for button column based on button labels/icons
const calculateButtonColumnWidth = (buttons, getResolvedValue, display = 'buttons') => {
  if (!buttons || buttons.length === 0) return 90;
  // The ToolJet UI 2.0 look's compact forms: one "..." button, or a 32px icon button per action (4px apart).
  if (display === 'menu') return 64;
  if (display === 'icons') {
    const shown = buttons.filter((button) => getResolvedValue(button.buttonVisibility) !== false).length;
    return Math.max(64, shown * 32 + Math.max(0, shown - 1) * 4 + 24);
  }

  const context = getMeasureContext();

  let totalWidth = 0;
  const cellPadding = 24; // .has-actions: padding 0 12px (12px each side)
  const buttonGap = 6; // ButtonColumnGroup: gap 6px

  let visibleCount = 0;
  buttons.forEach((button) => {
    // Only skip when explicitly false (matching ButtonColumnGroupAdapter behavior)
    const isVisible = getResolvedValue(button.buttonVisibility);
    if (isVisible === false) return;

    const label = getResolvedValue(button.buttonLabel) || 'Button';
    const textWidth = context.measureText(label).width;

    // Button style: padding 4px 10px = 20px horizontal, border 1px each side = 2px (conservative upper bound)
    const buttonPadding = 20;
    const buttonBorder = 2;
    // Icon: 14px icon + 6px gap (button internal gap) when visible
    const iconVisible = getResolvedValue(button.buttonIconVisibility);
    const iconWidth = iconVisible ? 20 : 0;

    totalWidth += textWidth + buttonPadding + buttonBorder + iconWidth;
    visibleCount++;
  });

  // Add gaps between buttons
  if (visibleCount > 1) totalWidth += buttonGap * (visibleCount - 1);

  totalWidth += cellPadding;
  return Math.max(90, Math.ceil(totalWidth));
};

/**
 * TableCell - Stable element type for every cell in every column.
 *
 *  - flexRender() turns columnDef.cell into the React element *type*.
 *  - Building that as an inline arrow gave every rebuild of generateColumnsData a brand new type,
 *    which React treats as a different component: the whole cell subtree unmounts and remounts.
 *  - That destroys DOM focus and adapter state (e.g. StringColumnAdapter's isEditing) mid-edit,
 *    which is why Tab could not carry a value from one cell to the next in the add-new-row popup.
 *  — focusin/focusout are discrete priority, so the commit triggered by blurring cell A lands between
 *    focusout on A and focusin on B, and B's node is detached before the browser can focus it.
 *
 * Delegating to columnDef.renderCell keeps the type constant while the renderer itself is still
 * replaced on every rebuild, so nothing goes stale. Read through the live Column instance rather
 * than a captured columnDef so the newest renderer is always the one invoked.
 */
const TableCell = (props) => props.cell.column.columnDef.renderCell(props);
TableCell.displayName = 'TableCell';

export default function generateColumnsData({
  columnProperties,
  columnSizes,
  defaultColumn = { width: 150 },
  tableData,
  id,
  darkMode,
  fireEvent,
  setExposedVariables,
  tableRef,
  handleCellValueChange,
  validateDates,
  searchText,
  columnForAddNewRow = false,
  datePickerPortalId,
  moduleId = 'canvas',
}) {
  const _getResolvedValue = useStore.getState().getResolvedValue;
  const getResolvedValue = (value, customVariables = {}) => _getResolvedValue(value, customVariables, moduleId);
  const getEditedFieldsOnIndex = useTableStore.getState().getEditedFieldsOnIndex;
  const getAddNewRowDetailFromIndex = useTableStore.getState().getAddNewRowDetailFromIndex;
  const useDynamicColumn = useTableStore.getState().components?.[id]?.columnDetails?.useDynamicColumn ?? false;
  if (!columnProperties) return [];

  return columnProperties
    .map((column) => {
      if (!column) return null;

      const columnSize = useDynamicColumn
        ? column.columnSize || columnSizes[column?.id] || columnSizes[column?.name]
        : (columnSizes[column?.id] ?? columnSizes[column?.name] ?? column.columnSize);
      const columnType = column?.columnType;

      // Process column options for select types
      let columnOptions = {};
      if (['dropdown', 'multiselect', 'badge', 'badges', 'radio', 'image'].includes(columnType)) {
        const values = getResolvedValue(column.values) || [];
        const labels = getResolvedValue(column.labels) || [];

        columnOptions.selectOptions = labels.map((label, index) => ({
          name: label,
          value: values[index],
        }));
      }

      // Handle disabled dates
      const disabledDates = getResolvedValue(column.disabledDates);
      const parseInUnixTimestamp = getResolvedValue(column.parseInUnixTimestamp);
      const isEditable = getResolvedValue(column.isEditable);
      const isVisible = getResolvedValue(column.columnVisibility) ?? true;
      // const disableSort = getResolvedValue(column.disableSort);
      const autoAssignColors = getResolvedValue(column.autoAssignColors) ?? false;
      let pinPosition = column.pinPosition ?? 'unpinned';
      if (useDynamicColumn && column.freezeColumn !== undefined && column.freezeColumn !== null) {
        const resolvedFreeze = getResolvedValue(column.freezeColumn);
        if (resolvedFreeze === 'left' || resolvedFreeze === 'right') {
          pinPosition = resolvedFreeze;
        } else {
          pinPosition = 'unpinned';
        }
      }

      if (!isVisible) return null;

      const columnDef = {
        id: column.id || uuidv4(),
        accessorKey: column.key || column.name,
        header: String(getResolvedValue(column.name) ?? ''),
        // enableSorting: !disableSort,
        enableResizing: true,
        enableHiding: true,
        enableColumnFilter: true,
        filterFn: 'applyFilters',
        size: columnSize || defaultColumn.width,
        minSize: 60,
        show: isVisible,
        meta: {
          columnType,
          isEditable: isEditable,
          textColor: column.textColor,
          cellBackgroundColor: column.cellBackgroundColor,
          horizontalAlignment: column?.horizontalAlignment ?? 'left',
          transformation: column.transformation,
          validation: column.validation,
          columnVisibility: isVisible,
          ...column,
          pinPosition,
        },

        renderCell: ({ cell, row }) => {
          const changeSet = columnForAddNewRow
            ? getAddNewRowDetailFromIndex(id, row.index)
            : getEditedFieldsOnIndex(id, row.index);
          const accessorKey = cell.column.columnDef?.accessorKey;
          let cellValue =
            changeSet && Object.prototype.hasOwnProperty.call(changeSet, accessorKey)
              ? changeSet[accessorKey]
              : cell.getValue();
          cellValue = cellValue === undefined || cellValue === null ? '' : cellValue;
          const rowData = tableData?.[row.index];
          const isEditable = getResolvedValue(column.isEditable, { cellValue, rowData });
          switch (columnType) {
            case 'string':
            case undefined:
            case 'default':
              return (
                <StringColumn
                  isEditable={isEditable}
                  darkMode={darkMode}
                  handleCellValueChange={handleCellValueChange}
                  textColor={getResolvedValue(column.textColor, { cellValue, rowData })}
                  horizontalAlignment={column?.horizontalAlignment}
                  cellValue={
                    // A read-only ISO date in the shadcn look reads as a date (isoDateLabel); sorting keeps the raw value.
                    (!isEditable && useTableStore.getState().getTableStyles(id)?.tableLook === 'shadcn'
                      ? isoDateLabel(cellValue)
                      : null) ?? cellValue
                  }
                  column={column}
                  containerWidth={columnSize}
                  cell={cell}
                  row={row}
                  id={id}
                  searchText={searchText}
                />
              );

            case 'text':
              return (
                <TextColumn
                  isEditable={isEditable}
                  darkMode={darkMode}
                  handleCellValueChange={handleCellValueChange}
                  textColor={getResolvedValue(column.textColor, { cellValue, rowData })}
                  horizontalAlignment={column?.horizontalAlignment}
                  cellValue={cellValue}
                  column={column}
                  containerWidth={columnSize}
                  cell={cell}
                  row={row}
                  id={id}
                  searchText={searchText}
                />
              );

            case 'number':
              return (
                <NumberColumn
                  isEditable={isEditable}
                  handleCellValueChange={handleCellValueChange}
                  textColor={getResolvedValue(column.textColor, { cellValue, rowData })}
                  horizontalAlignment={column?.horizontalAlignment}
                  cellValue={cellValue}
                  column={column}
                  containerWidth={columnSize}
                  cell={cell}
                  row={row}
                  id={id}
                  searchText={searchText}
                  darkMode={darkMode}
                />
              );

            case 'boolean':
              return (
                <BooleanColumn
                  value={!!cellValue}
                  isEditable={isEditable}
                  onChange={(value) =>
                    handleCellValueChange(cell.row.index, column.key || column.name, value, cell.row.original)
                  }
                  toggleOnBg={column?.toggleOnBg}
                  toggleOffBg={column?.toggleOffBg}
                  horizontalAlignment={column?.horizontalAlignment}
                />
              );

            case 'tags':
              return <TagsColumn tags={Array.isArray(cellValue) ? cellValue : [cellValue]} darkMode={darkMode} />;

            case 'dropdown':
            case 'multiselect':
              return (
                <div className="h-100 d-flex align-items-center custom-select">
                  <SelectSearch
                    printOptions="on-focus"
                    multiple={columnType === 'multiselect'}
                    search={true}
                    placeholder={column?.placeholder ?? ''}
                    options={columnOptions.selectOptions}
                    value={cellValue}
                    onChange={(value) =>
                      handleCellValueChange(row.index, column.key || column.name, value, row.original)
                    }
                    disabled={!isEditable}
                    className={'select-search'}
                  />
                </div>
              );

            case 'select':
            case 'newMultiSelect': {
              // Handle select and multiselect options
              let useDynamicOptions = getResolvedValue(column?.useDynamicOptions);
              if (useDynamicOptions) {
                const dynamicOptions = getResolvedValue(column?.dynamicOptions || [], { cellValue, rowData });
                columnOptions.selectOptions = Array.isArray(dynamicOptions) ? dynamicOptions : [];
              } else {
                columnOptions.selectOptions = columnOptionList(column?.options, (value) =>
                  getResolvedValue(value, { cellValue, rowData })
                );
              }

              return (
                <CustomSelectColumn
                  options={columnOptions.selectOptions}
                  value={cellValue}
                  placeholder={column?.placeholder ?? ''}
                  onChange={(value) => handleCellValueChange(row.index, column.key || column.name, value, row.original)}
                  disabled={!isEditable}
                  darkMode={darkMode}
                  containerWidth={columnSize}
                  defaultOptionsList={column?.defaultOptionsList || []}
                  optionsLoadingState={
                    useDynamicOptions && getResolvedValue(column?.optionsLoadingState) ? true : false
                  }
                  autoAssignColors={autoAssignColors}
                  isEditable={isEditable}
                  isMulti={columnType === 'newMultiSelect'}
                  className="select-search table-select-search"
                  column={column}
                  isNewRow={columnForAddNewRow}
                  horizontalAlignment={column?.horizontalAlignment}
                  textColor={getResolvedValue(column.textColor, { cellValue, rowData })}
                  id={id}
                  rowData={rowData}
                />
              );
            }

            case 'tagsV2': {
              let useDynamicOptions = getResolvedValue(column?.useDynamicOptions);
              if (useDynamicOptions) {
                const dynamicOptions = getResolvedValue(column?.dynamicOptions || [], { cellValue, rowData });
                columnOptions.selectOptions = Array.isArray(dynamicOptions) ? dynamicOptions : [];
              } else {
                columnOptions.selectOptions = columnOptionList(column?.options, (value) =>
                  getResolvedValue(value, { cellValue, rowData })
                );
              }

              const tagsAutoAssignColors = getResolvedValue(column.autoAssignColors) ?? false;
              const sortTags = getResolvedValue(column.sortTags) ?? 'none';
              const allowMultipleSelection = getResolvedValue(column.allowMultipleSelection) ?? false;

              return (
                <TagsV2Column
                  options={columnOptions.selectOptions}
                  value={cellValue}
                  placeholder={column?.placeholder ?? ''}
                  onChange={(value) => handleCellValueChange(row.index, column.key || column.name, value, row.original)}
                  disabled={!isEditable}
                  darkMode={darkMode}
                  containerWidth={columnSize}
                  defaultOptionsList={useDynamicOptions ? [] : column?.defaultOptionsList || []}
                  optionsLoadingState={
                    useDynamicOptions && getResolvedValue(column?.optionsLoadingState) ? true : false
                  }
                  autoAssignColors={tagsAutoAssignColors}
                  isEditable={isEditable}
                  allowMultipleSelection={allowMultipleSelection}
                  sortTags={sortTags}
                  className="select-search table-select-search"
                  column={column}
                  isNewRow={columnForAddNewRow}
                  horizontalAlignment={column?.horizontalAlignment}
                  textColor={getResolvedValue(column.textColor, { cellValue, rowData })}
                  id={id}
                  rowData={rowData}
                />
              );
            }

            case 'badge':
            case 'badges':
              return (
                <CustomDropdownColumn
                  options={columnOptions.selectOptions}
                  value={cellValue}
                  onChange={(value) => handleCellValueChange(row.index, column.key || column.name, value, row.original)}
                  readOnly={!isEditable}
                  darkMode={darkMode}
                  multiple={columnType === 'badges'}
                  width={columnSize}
                  isEditable={isEditable}
                />
              );

            case 'radio':
              return (
                <RadioColumn
                  options={columnOptions.selectOptions}
                  value={cellValue}
                  readOnly={!isEditable}
                  onChange={(value) => handleCellValueChange(row.index, column.key || column.name, value, row.original)}
                  containerWidth={columnSize}
                  horizontalAlignment={column?.horizontalAlignment}
                />
              );

            case 'toggle':
              return (
                <ToggleColumn
                  id={id}
                  value={cellValue}
                  readOnly={!isEditable}
                  activeColor={column.activeColor}
                  onChange={(value, tableColumnEvents) => {
                    handleCellValueChange(row.index, column.key || column.name, value, row.original);
                    fireEvent(
                      'OnTableToggleCellChanged',
                      createTableRowEventOptions(row.index, {
                        column: column,
                        tableColumnEvents: tableColumnEvents.filter((event) => event?.event?.eventId === 'onChange'),
                      })
                    );
                  }}
                  horizontalAlignment={column?.horizontalAlignment}
                />
              );

            case 'datepicker':
              return (
                <DatepickerColumn
                  timeZoneValue={column.timeZoneValue}
                  timeZoneDisplay={column.timeZoneDisplay}
                  dateDisplayFormat={column.dateFormat}
                  isTimeChecked={getResolvedValue(column?.isTimeChecked, { cellValue, rowData }) ?? false}
                  value={cellValue}
                  readOnly={!isEditable}
                  parseDateFormat={column.parseDateFormat}
                  onChange={(value) => handleCellValueChange(row.index, column.key || column.name, value, row.original)}
                  tableRef={tableRef}
                  isDateSelectionEnabled={
                    getResolvedValue(column?.isDateSelectionEnabled, { cellValue, rowData }) ?? true
                  }
                  isTwentyFourHrFormatEnabled={
                    getResolvedValue(column?.isTwentyFourHrFormatEnabled, { cellValue, rowData }) ?? false
                  }
                  darkMode={darkMode}
                  textColor={getResolvedValue(column.textColor, { cellValue, rowData })}
                  column={column}
                  isEditable={isEditable}
                  disabledDates={disabledDates}
                  parseInUnixTimestamp={parseInUnixTimestamp}
                  unixTimestamp={column.unixTimestamp}
                  id={id}
                  containerWidth={columnSize}
                  portalId={columnForAddNewRow ? datePickerPortalId : undefined}
                  placeholder={
                    columnForAddNewRow
                      ? getDatePlaceholder({
                          dateFormat: column.dateFormat,
                          isTimeChecked: getResolvedValue(column?.isTimeChecked, { cellValue, rowData }) ?? false,
                          isDateSelectionEnabled:
                            getResolvedValue(column?.isDateSelectionEnabled, { cellValue, rowData }) ?? true,
                          isTwentyFourHrFormatEnabled:
                            getResolvedValue(column?.isTwentyFourHrFormatEnabled, { cellValue, rowData }) ?? false,
                        })
                      : undefined
                  }
                />
              );

            case 'link':
              return (
                <LinkColumn
                  cellValue={cellValue}
                  linkTarget={getResolvedValue(column?.linkTarget, { cellValue, rowData })}
                  textColor={getResolvedValue(column?.linkColor ?? '#1B1F24', { cellValue, rowData })}
                  underlineColor={getResolvedValue(column?.underlineColor, { cellValue, rowData })}
                  underline={column.underline}
                  displayText={getResolvedValue(column?.displayText, { cellValue, rowData })}
                  darkMode={darkMode}
                  id={id}
                />
              );

            case 'image':
              return (
                <ImageColumn
                  cellValue={cellValue}
                  width={column?.width}
                  height={column?.height ? `${column?.height}px` : '100%'}
                  borderRadius={getResolvedValue(column?.borderRadius, { cellValue, rowData })}
                  objectFit={getResolvedValue(column?.objectFit, { cellValue, rowData })}
                  horizontalAlignment={getResolvedValue(column?.horizontalAlignment, { cellValue, rowData })}
                  altText={getResolvedValue(column?.altText, { cellValue, rowData })}
                />
              );

            case 'json':
              return (
                <JsonColumn
                  isEditable={isEditable}
                  jsonIndentation={getResolvedValue(column?.jsonIndentation, { cellValue, rowData })}
                  darkMode={darkMode}
                  handleCellValueChange={handleCellValueChange}
                  textColor={getResolvedValue(column.textColor, { cellValue, rowData })}
                  horizontalAlignment={column?.horizontalAlignment}
                  cellValue={cellValue}
                  column={column}
                  containerWidth={columnSize}
                  cell={cell}
                  id={id}
                />
              );

            case 'markdown': {
              return (
                <MarkdownColumn
                  isEditable={isEditable}
                  darkMode={darkMode}
                  handleCellValueChange={handleCellValueChange}
                  horizontalAlignment={column?.horizontalAlignment}
                  textColor={getResolvedValue(column.textColor, { cellValue, rowData })}
                  cellValue={cellValue}
                  column={column}
                  containerWidth={columnSize}
                  cell={cell}
                  id={id}
                />
              );
            }
            case 'html': {
              return (
                <HTMLColumn
                  isEditable={isEditable}
                  darkMode={darkMode}
                  handleCellValueChange={handleCellValueChange}
                  horizontalAlignment={column?.horizontalAlignment}
                  textColor={getResolvedValue(column.textColor, { cellValue, rowData })}
                  cellValue={cellValue}
                  column={column}
                  containerWidth={columnSize}
                  cell={cell}
                  id={id}
                />
              );
            }

            case 'rating': {
              return (
                <RatingColumn
                  isEditable={isEditable}
                  darkMode={darkMode}
                  handleCellValueChange={handleCellValueChange}
                  textColor={getResolvedValue(column.textColor, { cellValue, rowData })}
                  horizontalAlignment={column?.horizontalAlignment}
                  cellValue={cellValue}
                  column={column}
                  containerWidth={columnSize}
                  cell={cell}
                  row={row}
                  id={id}
                  isNewRow={columnForAddNewRow}
                />
              );
            }

            case 'button': {
              if (columnForAddNewRow) return <span />;
              const columnKey = column?.key || column?.name;
              const buttons = column.buttons || [];

              return (
                <ButtonColumnGroup
                  id={id}
                  buttons={buttons}
                  display={getResolvedValue(column.buttonDisplay)}
                  cellBackgroundColor={getResolvedValue(column.cellBackgroundColor, { cellValue, rowData })}
                  cellValue={cellValue}
                  rowData={rowData}
                  onClick={(buttonId, tableColumnEvents) => {
                    if (setExposedVariables) {
                      setExposedVariables({
                        selectedRow: rowData ?? {},
                        selectedRowId: row.index,
                      });
                    }

                    const buttonEvents = tableColumnEvents.filter(
                      (event) => event?.event?.ref === `${columnKey}::${buttonId}`
                    );

                    // Dynamic mode: merge inline events from button data
                    const useDynamicColumn =
                      useTableStore.getState().components?.[id]?.columnDetails?.useDynamicColumn ?? false;
                    if (useDynamicColumn) {
                      const button = buttons.find((b) => b.id === buttonId);
                      const inlineEvents = (button?.events || [])
                        .map((evt) => {
                          const normalized = normalizeButtonEvent(evt, buttonId, getTableComponentId(id));
                          if (!normalized) return null;
                          return { event: { ...normalized, ref: `${columnKey}::${buttonId}` } };
                        })
                        .filter(Boolean);
                      buttonEvents.push(...inlineEvents);
                    }

                    fireEvent(
                      'OnTableButtonColumnClicked',
                      createTableRowEventOptions(row.index, {
                        column,
                        buttonId,
                        tableColumnEvents: buttonEvents,
                      })
                    );
                  }}
                />
              );
            }

            default:
              return cellValue || '';
          }
        },
      };

      // Button columns: no sorting/filtering, auto-size to content unless a width is set explicitly
      if (columnType === 'button') {
        columnDef.enableSorting = false;
        columnDef.enableColumnFilter = false;
        const buttons = column.buttons || [];
        const display =
          useTableStore.getState().getTableStyles(id)?.tableLook === 'shadcn'
            ? buttonDisplayOf(getResolvedValue(column.buttonDisplay))
            : 'buttons';
        columnDef.size = columnSize || calculateButtonColumnWidth(buttons, getResolvedValue, display);
        // Icons and the "..." menu keep their column at its width, at the table's right edge (shadcnLook.scss).
        columnDef.meta.compactActions = display !== 'buttons';
      }

      // Add sorting configuration for specific column types
      if (columnType === 'number') {
        columnDef.sortingFn = (rowA, rowB, columnId) => {
          const a = rowA.getValue(columnId);
          const b = rowB.getValue(columnId);
          return a < b ? -1 : a > b ? 1 : 0;
        };
      } else if (columnType === 'date' || columnType === 'datetime') {
        columnDef.sortingFn = (rowA, rowB, columnId) => {
          const a = rowA.getValue(columnId);
          const b = rowB.getValue(columnId);

          if (!a) return 1;
          if (!b) return -1;

          const dateA = moment(a);
          const dateB = moment(b);
          return dateA.isBefore(dateB) ? -1 : dateA.isAfter(dateB) ? 1 : 0;
        };
      } else if (columnType === 'datepicker') {
        // Datepicker cells hold the formatted display string (e.g. "12 May 2026, 5:30 PM"),
        // Parse each value back into a real Date using the same logic the renderer uses to
        // display it, then compare chronologically.
        columnDef.sortingFn = (rowA, rowB, columnId) => {
          const a = rowA.getValue(columnId);
          const b = rowB.getValue(columnId);

          const aIsEmpty = a === null || a === undefined || a === '';
          const bIsEmpty = b === null || b === undefined || b === '';
          if (aIsEmpty && bIsEmpty) return 0;
          if (aIsEmpty) return 1;
          if (bIsEmpty) return -1;

          const isTimeChecked = getResolvedValue(column?.isTimeChecked) ?? false;
          const isDateSelectionEnabled = getResolvedValue(column?.isDateSelectionEnabled) ?? true;
          const isTwentyFourHrFormatEnabled = getResolvedValue(column?.isTwentyFourHrFormatEnabled) ?? false;

          const parseOptions = {
            parseDateFormat: getDateTimeFormat(
              column?.parseDateFormat,
              isTimeChecked,
              isTwentyFourHrFormatEnabled,
              isDateSelectionEnabled
            ),
            timeZoneValue: column?.timeZoneValue,
            timeZoneDisplay: column?.timeZoneDisplay,
            unixTimestamp: column?.unixTimestamp ?? 'seconds',
            parseInUnixTimestamp,
            isTimeChecked,
          };

          const dateA = parseDate({ value: a, ...parseOptions });
          const dateB = parseDate({ value: b, ...parseOptions });

          // If a value can't be parsed into a date, push it to the bottom instead of breaking the sort.
          if (!dateA && !dateB) return 0;
          if (!dateA) return 1;
          if (!dateB) return -1;

          return dateA.getTime() - dateB.getTime();
        };
      }

      // Lets filter/search match the cell's displayed text too, not just its raw stored value.
      if (['select', 'newMultiSelect', 'tagsV2'].includes(columnType)) {
        columnDef.meta.getFilterDisplayValues = (rawValue) => {
          if (rawValue === null || rawValue === undefined || rawValue === '') return [rawValue];
          const options = column?.options ?? [];
          const rawValues = Array.isArray(rawValue) ? rawValue : [rawValue];
          return rawValues.flatMap((item) => {
            const value = item !== null && typeof item === 'object' ? item.value : item;
            const match = options.find((option) => option.value === value);
            return match ? [value, match.label] : [value];
          });
        };
      } else if (columnType === 'datepicker') {
        columnDef.meta.getFilterDisplayValues = (rawValue) => {
          if (rawValue === null || rawValue === undefined || rawValue === '') return [rawValue];

          const isTimeChecked = getResolvedValue(column?.isTimeChecked) ?? false;
          const isDateSelectionEnabled = getResolvedValue(column?.isDateSelectionEnabled) ?? true;
          const isTwentyFourHrFormatEnabled = getResolvedValue(column?.isTwentyFourHrFormatEnabled) ?? false;

          const parsedDate = parseDate({
            value: rawValue,
            parseDateFormat: getDateTimeFormat(
              column?.parseDateFormat,
              isTimeChecked,
              isTwentyFourHrFormatEnabled,
              isDateSelectionEnabled
            ),
            timeZoneValue: column?.timeZoneValue,
            timeZoneDisplay: column?.timeZoneDisplay,
            unixTimestamp: column?.unixTimestamp ?? 'seconds',
            parseInUnixTimestamp,
            isTimeChecked,
          });
          if (!parsedDate) return [rawValue];

          const displayFormat = getDateTimeFormat(
            column?.dateFormat,
            isTimeChecked,
            isTwentyFourHrFormatEnabled,
            isDateSelectionEnabled
          );
          return [rawValue, moment(parsedDate).format(displayFormat)];
        };
      }

      // Keep the element *type* constant across rebuilds; see TableCell.
      columnDef.cell = TableCell;

      return columnDef;
    })
    .filter(Boolean);
}
