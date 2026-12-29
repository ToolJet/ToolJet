import React, { useState, useEffect, useMemo, useRef } from 'react';
import cx from 'classnames';
import { tooljetDatabaseService, authenticationService } from '@/_services';
import { ToolJetDbOperationsProvider } from './ToolJetDbOperationsContext';
import { ListRows } from './ListRows';
import { CreateRow } from './CreateRow';
import { UpdateRows } from './UpdateRows';
import { DeleteRows } from './DeleteRows';
import { toast } from 'react-hot-toast';
import { querySelectStyle } from '@/_ui/Select/styles';
import { useMounted } from '@/_hooks/use-mount';
import { JoinTable } from './JoinTable';
import { difference } from 'lodash';
import DropDownSelect from './DropDownSelect';
import { getPrivateRoute } from '@/_helpers/routes';
import { useNavigate } from 'react-router-dom';
import { deepClone } from '@/_helpers/utilities/utils.helpers';
import { BulkUploadPrimaryKey } from './BulkUploadPrimaryKey';
import BulkUpsertPrimaryKey from './BulkUpsertPrimaryKey';
import { MissingTableLines, unlistedTableIds } from './MissingTableLines';
import { isSqlModeDisabled } from '@/TooljetDatabase/constants';

import './styles.scss';
import CodeHinter from '@/AppBuilder/CodeEditor';
import QueryCodeLabel from '@/AppBuilder/QueryManager/Components/QueryCodeLabel';
import Select from '@/_ui/Select';
import { getTooljetDbModeControlPresentation, TOOLJET_DB_MODE_OPTIONS } from '@/AppBuilder/panelLayout';
import useStore from '@/AppBuilder/_stores/store';
import { isQueryLibraryMode } from '@/AppBuilder/_stores/slices/queryLibrarySlice';
import { useWorkspaceBranchesStore } from '@/_stores/workspaceBranchesStore';

const ToolJetDbOperations = ({
  optionchanged,
  options,
  darkMode,
  isHorizontalLayout,
  optionsChanged,
  renderCopilot,
  environmentId,
  surface,
  queryName,
}) => {
  const computeSelectStyles = (darkMode, width) => {
    return querySelectStyle(surface, darkMode, width);
  };
  const navigate = useNavigate();
  const { current_organization_id: organizationId } = authenticationService.currentSessionValue;
  const mounted = useMounted();
  const [operation, setOperation] = useState(options['operation'] || '');
  const [columns, setColumns] = useState([]);
  const [tables, setTables] = useState([]);
  const [tablesLoaded, setTablesLoaded] = useState(false);
  const [tableInfo, setTableInfo] = useState({});
  const [activeTab, setActiveTab] = useState(options?.activeTab || 'GUI mode');
  const [selectedTableId, setSelectedTableId] = useState(options['table_id']);
  const [listRowsOptions, setListRowsOptions] = useState(() => options['list_rows'] || {});
  const [updateRowsOptions, setUpdateRowsOptions] = useState(
    options['update_rows'] || { columns: {}, where_filters: {} }
  );
  const [deleteRowsOptions, setDeleteRowsOptions] = useState(
    options['delete_rows'] || {
      limit: 1,
    }
  );
  const [joinTableOptions, setJoinTableOptions] = useState(options['join_table'] || {});
  const [tableForeignKeyInfo, setTableForeignKeyInfo] = useState({});

  const [bulkUpdatePrimaryKey, setBulkUpdatePrimaryKey] = useState(() => options['bulk_update_with_primary_key'] || {});
  const [bulkUpsertPrimaryKey, setBulkUpsertPrimaryKey] = useState(() => options['bulk_upsert_with_primary_key'] || {});

  const skipJoinTableUpdateRef = useRef(false);

  // Nothing is unlisted until the list has loaded: an empty list that is loading or failed says nothing.
  const missingTableIds = tablesLoaded ? unlistedTableIds(options, tables) : [];
  // Workflow and Query Library queries run on the default branch, while the list read here is the active branch's:
  // on another branch it says nothing about their runs.
  const inLibrary = useStore(isQueryLibraryMode);
  const currentBranch = useWorkspaceBranchesStore((state) => state.currentBranch);
  const onOtherBranch = !!currentBranch && !(currentBranch.is_default || currentBranch.isDefault);
  const listIsNotTheRunsBranch = onOtherBranch && (inLibrary || queryName === 'workflowNode');

  const joinOptions = options['join_table']?.['joins'] || [
    { conditions: { conditionsList: [{ leftField: { table: selectedTableId } }] } },
  ];

  const setJoinOptions = (values) => {
    const tableSet = new Set();
    (values || []).forEach((join) => {
      const { table, conditions } = join;
      tableSet.add(table);
      conditions?.conditionsList?.forEach((condition) => {
        const { leftField, rightField } = condition;
        if (leftField?.table) {
          tableSet.add(leftField?.table);
        }
        if (rightField?.table) {
          tableSet.add(rightField?.table);
        }
      });
    });
    tableSet.add(selectedTableId);

    setJoinTableOptions((prevJoinOptions) => {
      const { conditions, order_by = [], joins: currJoins, fields: currFields = [] } = prevJoinOptions;
      const conditionsList = deepClone(conditions?.conditionsList || []);
      const newConditionsList = conditionsList.filter((condition) => {
        const { leftField } = condition || {};
        if (tableSet.has(leftField?.table)) {
          return true;
        }
        return false;
      });
      const newOrderBy = order_by.filter((order) => tableSet.has(order.table));

      //getting old states
      const currTableSet = new Set();
      (currJoins || []).forEach((join) => {
        const { table, conditions } = join;
        currTableSet.add(table);
        conditions?.conditionsList?.forEach((condition) => {
          const { leftField, rightField } = condition;
          if (leftField?.table) {
            currTableSet.add(leftField?.table);
          }
          if (rightField?.table) {
            currTableSet.add(rightField?.table);
          }
        });
      });
      currTableSet.add(selectedTableId);
      const newTables = difference([...tableSet], [...currTableSet]);
      const newFields = newTables.reduce(
        (acc, newTable) => [
          ...acc,
          ...(tableInfo[newTable]
            ? tableInfo[newTable].map((col) => ({
                name: col.Header,
                table: newTable,
              }))
            : []),
        ],
        []
      );

      const updatedFields = [...currFields.filter((field) => tableSet.has(field.table)), ...newFields];
      newTables.forEach((tableId) => tableId && loadTableInformation(tableId, true));

      return {
        ...prevJoinOptions,
        joins: values,
        conditions: {
          ...(conditions?.operator && { operator: conditions.operator }),
          conditionsList: newConditionsList,
        },
        order_by: newOrderBy,
        fields: updatedFields,
      };
    });
  };

  const joinOrderByOptions = options?.['join_table']?.['order_by'] || [];
  const setJoinOrderByOptions = (values) => {
    if (values.length) {
      setJoinTableOptions((prevJoinOptions) => {
        return {
          ...prevJoinOptions,
          order_by: values,
        };
      });
    } else {
      deleteJoinTableOptions('order_by');
    }
  };

  useEffect(() => {
    fetchTables();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(() => {
    const tableSet = new Set();
    if (selectedTableId) {
      tableSet.add(selectedTableId);
    }

    const joinOptions = options['join_table']?.['joins'];
    (joinOptions || []).forEach((join) => {
      const { table, conditions } = join;
      tableSet.add(table);
      conditions?.conditionsList?.forEach((condition) => {
        const { leftField, rightField } = condition;
        if (leftField?.table) {
          tableSet.add(leftField?.table);
        }
        if (rightField?.table) {
          tableSet.add(rightField?.table);
        }
      });
    });

    const tables = [...tableSet];
    tables.forEach((tableId) => tableId && loadTableInformation(tableId));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [options['join_table']?.['joins'], tables, selectedTableId]);

  useEffect(() => {
    if (selectedTableId && tables.length > 0) {
      const tableDetails = findTableDetails(selectedTableId);
      if (tableDetails?.table_name && tableInfo[tableDetails.table_name]) {
        setColumns(tableInfo[tableDetails.table_name]);
      }
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [selectedTableId, tableInfo, tables]);

  useEffect(() => {
    if (mounted) {
      // optionchanged('operation', operation);
      setListRowsOptions({});
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [operation]);

  useEffect(() => {
    if (mounted) {
      optionchanged('list_rows', listRowsOptions);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [listRowsOptions]);

  useEffect(() => {
    mounted && optionchanged('delete_rows', deleteRowsOptions);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [deleteRowsOptions]);

  useEffect(() => {
    mounted && optionchanged('bulk_update_with_primary_key', bulkUpdatePrimaryKey);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [bulkUpdatePrimaryKey]);

  useEffect(() => {
    mounted && optionchanged('bulk_upsert_with_primary_key', bulkUpsertPrimaryKey);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [bulkUpsertPrimaryKey]);

  useEffect(() => {
    mounted && optionchanged('update_rows', updateRowsOptions);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [updateRowsOptions]);

  useEffect(() => {
    // A query on a table that isn't here is left as stored, so it works again once the table arrives.
    if (mounted && operation === 'delete_rows' && columns.length > 0 && missingTableIds.length === 0) {
      const primaryKeyColumn = columns.find((col) => col.isPrimaryKey);
      if (primaryKeyColumn?.accessor) {
        // The same object back when nothing differs: opening a query must not save it.
        setDeleteRowsOptions((prev) =>
          prev.order_column === primaryKeyColumn.accessor && prev.order_column_id === primaryKeyColumn.column_id
            ? prev
            : { ...prev, order_column: primaryKeyColumn.accessor, order_column_id: primaryKeyColumn.column_id }
        );
      }
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [operation, columns, missingTableIds.length === 0]);

  useEffect(() => {
    if (skipJoinTableUpdateRef.current) {
      skipJoinTableUpdateRef.current = false;
      return;
    }
    mounted && optionchanged('join_table', joinTableOptions);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [joinTableOptions]);

  const handleOptionsChange = (optionsChanged, value) => {
    setListRowsOptions((prev) => ({ ...prev, [optionsChanged]: value }));
  };

  const handleDeleteRowsOptionsChange = (optionsChanged, value) => {
    setDeleteRowsOptions((prev) => ({ ...prev, [optionsChanged]: value }));
  };

  const handleUpdateRowsOptionsChange = (optionsChanged, value) => {
    setUpdateRowsOptions((prev) => ({ ...prev, [optionsChanged]: value }));
  };

  const limitOptionChanged = (value) => {
    setListRowsOptions((prev) => ({ ...prev, limit: value }));
  };

  const offsetOptionChanged = (value) => {
    setListRowsOptions((prev) => ({ ...prev, offset: value }));
  };

  const deleteOperationLimitOptionChanged = (limit) => {
    setDeleteRowsOptions((prev) => ({ ...prev, limit: limit }));
  };

  const handleBulkUpdateWithPrimaryKeysRowsUpdateOptionChanged = (value) => {
    setBulkUpdatePrimaryKey((prev) => ({ ...prev, rows_update: value }));
  };

  const handleBulkUpsertRowsOptionChanged = (value) => {
    setBulkUpsertPrimaryKey((prev) => ({ ...prev, rows: value }));
  };

  const handlePrimaryKeyOptionChangedForBulkUpdate = (value, columnIds) => {
    setBulkUpdatePrimaryKey((prev) => ({ ...prev, primary_key: value, primary_key_ids: columnIds }));
  };

  const handlePrimaryKeyOptionChangedForBulkUpsert = (value, columnIds) => {
    setBulkUpsertPrimaryKey((prev) => ({ ...prev, primary_key: value, primary_key_ids: columnIds }));
  };

  const loadTableInformation = async (tableId, isNewTableAdded) => {
    const tableDetails = findTableDetails(tableId);
    if (tableDetails?.table_name && !tableInfo[tableDetails?.table_name]) {
      const { table_name } = tableDetails;
      const { data } = await tooljetDatabaseService.viewTable(organizationId, table_name, environmentId);

      setTableInfo((info) => ({
        ...info,
        [table_name]: data?.result?.columns.map(({ column_name, data_type, keytype, ...rest }) => ({
          Header: column_name,
          accessor: column_name,
          dataType: data_type,
          isPrimaryKey: keytype?.toLowerCase() === 'primary key',
          ...rest,
        })),
      }));

      setTableForeignKeyInfo((fk_info) => ({
        ...fk_info,
        [table_name]: data?.result?.foreign_keys || [],
      }));

      if (isNewTableAdded) {
        setJoinTableOptions((joinOptions) => {
          const { fields } = joinOptions;
          const newFields = deepClone(fields).filter((field) => field.table !== tableId);
          newFields.push(
            ...(data?.result?.columns
              ? data.result.columns.map((col) => ({
                  name: col.column_name,
                  table: tableId,
                  columnId: col.column_id,
                  // alias: `${tableId}_${col.column_name}`,
                }))
              : [])
          );

          return {
            ...joinOptions,
            fields: newFields,
          };
        });
      }
    }
  };

  const joinTableOptionsChange = (optionsChanged, value) => {
    setJoinTableOptions((prev) => ({ ...prev, [optionsChanged]: value }));
  };

  const deleteJoinTableOptions = (optionToDelete) => {
    setJoinTableOptions((prev) => {
      const prevOptions = { ...prev };
      if (prevOptions[optionToDelete]) delete prevOptions[optionToDelete];
      return prevOptions;
    });
  };

  const findTableDetails = (tableId) => {
    return tables.find((table) => table.table_id == tableId);
  };

  const findTableDetailsByName = (tableName) => {
    return tables.find((table) => table.table_name == tableName);
  };

  const value = useMemo(
    () => ({
      organizationId,
      environmentId,
      tables,
      setTables,
      columns,
      setColumns,
      selectedTableId,
      setSelectedTableId,
      listRowsOptions,
      setListRowsOptions,
      limitOptionChanged,
      offsetOptionChanged,
      handleOptionsChange,
      deleteRowsOptions,
      handleDeleteRowsOptionsChange,
      deleteOperationLimitOptionChanged,
      updateRowsOptions,
      handleUpdateRowsOptionsChange,
      joinTableOptions,
      joinTableOptionsChange,
      tableInfo,
      loadTableInformation,
      joinOptions,
      setJoinOptions,
      joinOrderByOptions,
      setJoinOrderByOptions,
      deleteJoinTableOptions,
      findTableDetails,
      findTableDetailsByName,
      tableForeignKeyInfo,
      setTableForeignKeyInfo,
      bulkUpdatePrimaryKey,
      bulkUpsertPrimaryKey,
      handleBulkUpdateWithPrimaryKeysRowsUpdateOptionChanged,
      handleBulkUpsertRowsOptionChanged,
      handlePrimaryKeyOptionChangedForBulkUpdate,
      handlePrimaryKeyOptionChangedForBulkUpsert,
    }),
    [
      organizationId,
      environmentId,
      tables,
      columns,
      listRowsOptions,
      deleteRowsOptions,
      updateRowsOptions,
      joinTableOptions,
      tableInfo,
      loadTableInformation,
      joinOptions,
      joinOrderByOptions,
      selectedTableId,
      bulkUpdatePrimaryKey,
      bulkUpsertPrimaryKey,
    ]
  );

  const triggerTooljetDBStatus = (key) => {
    if (key === 'addTJDBTable') {
      navigate(getPrivateRoute('database'));
    }
  };

  const fetchTables = async () => {
    const { error, data } = await tooljetDatabaseService.findAll(organizationId);

    triggerTooljetDBStatus();
    if (error) {
      toast.error(error?.message ?? 'Failed to fetch tables');
      return;
    }

    if (Array.isArray(data?.result)) {
      const tableList =
        data.result.map((table) => {
          return { table_name: table.table_name, table_id: table.id };
        }) || [];

      setTables(tableList);
      setTablesLoaded(true);
      const selectedTableInfo = data.result.find((table) => table.id === options['table_id']);
      if (selectedTableInfo) {
        setSelectedTableId(selectedTableInfo.id);
      }
    }
  };

  const generateListForDropdown = (tableList) => {
    return tableList.map((tableMap) =>
      Object.fromEntries([
        ['label', tableMap.table_name],
        ['value', tableMap.table_id],
      ])
    );
  };

  const handleTableNameSelect = (tableId) => {
    const newJoinOptions = {
      joins: [
        {
          id: new Date().getTime(),
          conditions: {
            operator: 'AND',
            conditionsList: [
              {
                operator: '=',
                leftField: { table: tableId },
              },
            ],
          },
          joinType: 'INNER',
        },
      ],
      from: {
        name: tableId,
        type: 'Table',
      },
      fields: [],
    };

    optionsChanged({
      table_id: tableId,
      join_table: newJoinOptions,
    });
    skipJoinTableUpdateRef.current = true;
    setSelectedTableId(tableId);
    setJoinTableOptions(newJoinOptions);
  };

  //Following ref is responsible to hold the value of prev operation while shifting between the active tabs
  const handleTabClick = (mode) => {
    const optionsToUpdate = {
      activeTab: mode,
    };
    if (mode === 'SQL mode') {
      optionsToUpdate['prev_operation_selected'] = options?.operation || '';
      setOperation('sql_execution');
      optionsToUpdate['operation'] = 'sql_execution';
      optionsToUpdate['organization_id'] = organizationId;
    } else {
      setOperation(options?.prev_operation_selected || '');
      optionsToUpdate['operation'] = options?.prev_operation_selected || '';
      optionsToUpdate['prev_operation_selected'] = 'sql_execution';
    }
    optionsChanged(optionsToUpdate);
    setActiveTab(mode);
  };

  const getComponent = () => {
    switch (operation) {
      case 'list_rows':
        return ListRows;
      case 'create_row':
        return CreateRow;
      case 'update_rows':
        return UpdateRows;
      case 'delete_rows':
        return DeleteRows;
      case 'join_tables':
        return JoinTable;
      case 'bulk_update_with_primary_key':
        return BulkUploadPrimaryKey;
      case 'bulk_upsert_with_primary_key':
        return BulkUpsertPrimaryKey;
    }
  };

  const tooljetDbOperationList = [
    { label: 'List rows', value: 'list_rows' },
    { label: 'Create row', value: 'create_row' },
    { label: 'Update rows', value: 'update_rows' },
    { label: 'Delete rows', value: 'delete_rows' },
    { label: 'Join tables', value: 'join_tables' },
    { label: 'Bulk update with primary key', value: 'bulk_update_with_primary_key' },
    { label: 'Bulk upsert with primary key', value: 'bulk_upsert_with_primary_key' },
  ];

  const ComponentToRender = getComponent(operation);
  const modeControlPresentation = getTooljetDbModeControlPresentation(surface);

  return (
    <ToolJetDbOperationsProvider value={value}>
      {/* table name dropdown */}

      {/* A query saved in SQL mode keeps the choice, to get back to GUI mode. */}
      {(!isSqlModeDisabled() || activeTab === 'SQL mode') && (
        <div
          className={cx({ 'col-4': !isHorizontalLayout, 'd-flex tooljetdb-worflow-operations': isHorizontalLayout })}
        >
          <label className={cx('form-label', 'flex-shrink-0')} data-cy="tooljetdb-mode-label">
            Mode
          </label>
          <div className="flex-grow-1" data-cy="tooljetdb-mode-dropdown">
            <Select
              key="tooljetdb-mode-dropdown"
              animateMenu={modeControlPresentation.animateMenu}
              customClassPrefix="tooljetdb-mode-select"
              dataCy="tooljetdb-mode"
              darkMode={darkMode}
              height={modeControlPresentation.height}
              options={TOOLJET_DB_MODE_OPTIONS}
              styles={computeSelectStyles(darkMode, '100%')}
              useCustomStyles
              useMenuPortal={modeControlPresentation.useMenuPortal}
              value={activeTab}
              width="100%"
              onChange={handleTabClick}
            />
          </div>
        </div>
      )}

      {activeTab === 'GUI mode' && (
        <>
          <div className={cx({ row: !isHorizontalLayout, 'my-3': isHorizontalLayout })}>
            <div
              className={cx({
                'col-4': !isHorizontalLayout,
                'd-flex tooljetdb-worflow-operations': isHorizontalLayout,
              })}
            >
              <label className={cx('form-label', 'flex-shrink-0')} data-cy="tooljetdb-table-name-label">
                Table name
              </label>
              <div
                className={cx(
                  { 'flex-grow-1': isHorizontalLayout },
                  'tooljetdb-table-picker border rounded overflow-hidden minw-400-w-400'
                )}
              >
                <DropDownSelect
                  customBorder={false}
                  showPlaceHolder
                  options={generateListForDropdown(tables)}
                  darkMode={darkMode}
                  onChange={(value) => {
                    value?.value && handleTableNameSelect(value?.value);
                  }}
                  onAdd={() => navigate(getPrivateRoute('database'))}
                  addBtnLabel={'Add new table'}
                  value={generateListForDropdown(tables).find((val) => val?.value === selectedTableId)}
                />
              </div>
            </div>
          </div>

          <MissingTableLines organizationId={organizationId} tableIds={listIsNotTheRunsBranch ? [] : missingTableIds} />

          {/* operation selection dropdown */}
          <div className={cx('my-3 py-1', { row: !isHorizontalLayout })}>
            <div
              /* className="my-2 col-4"  */
              className={cx({
                'col-4': !isHorizontalLayout,
                'd-flex tooljetdb-worflow-operations': isHorizontalLayout,
              })}
            >
              <label className={cx('form-label', 'flex-shrink-0')} data-cy="tooljetdb-operations-label">
                Operations
              </label>
              <div
                className={cx(
                  { 'flex-grow-1': isHorizontalLayout },
                  'border',
                  'rounded',
                  'overflow-hidden',
                  'minw-400-w-400'
                )}
              >
                <DropDownSelect
                  showPlaceHolder
                  options={tooljetDbOperationList}
                  darkMode={darkMode}
                  onChange={(value) => {
                    if (value?.value) {
                      optionsChanged({ prev_operation_selected: operation, operation: value?.value });
                      setOperation(value?.value);
                    }
                  }}
                  value={tooljetDbOperationList.find((val) => val?.value === operation)}
                />
              </div>
            </div>
          </div>

          {/* component to render based on the operation */}
          {ComponentToRender && (
            <ComponentToRender options={options} optionchanged={optionchanged} darkMode={darkMode} />
          )}
        </>
      )}
      {activeTab === 'SQL mode' && (
        <div
          className={cx('mt-3', { 'col-4': !isHorizontalLayout, 'd-flex': isHorizontalLayout })}
          data-cy="tooljetdb-sql-mode-section"
        >
          <div className="w-100">
            <QueryCodeLabel />
            <CodeHinter
              type="multiline"
              initialValue={options?.sql_execution?.sqlQuery ?? 'SELECT * from users'}
              lang="sql"
              height={150}
              onChange={(value) => {
                optionchanged('sql_execution', { sqlQuery: value });
              }}
              componentName="TooljetDatabase"
              delayOnChange={false}
              className="w-100"
              renderCopilot={renderCopilot}
              cyLabel="tooljetdb-sql-query-input"
              // The "Code" label's button opens the SQL in a new tab instead.
              usePortalEditor={false}
            />
          </div>
        </div>
      )}
    </ToolJetDbOperationsProvider>
  );
};

// Keyed on the App Builder's environment: every table and column cache above describes one
// environment's schema, so a switch remounts the editor instead of invalidating each cache by hand.
const ToolJetDbOperationsForEnvironment = (props) => {
  const environmentId = useStore((state) => state.selectedEnvironment?.id);
  return <ToolJetDbOperations key={environmentId} {...props} environmentId={environmentId} />;
};

export default ToolJetDbOperationsForEnvironment;
