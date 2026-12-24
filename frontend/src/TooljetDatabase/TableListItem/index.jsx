import React, { useState, useCallback, useEffect } from 'react';
import cx from 'classnames';
import { toast } from 'react-hot-toast';
import { tooljetDatabaseService } from '@/_services/tooljetDatabase.service';
import { appsService } from '@/_services/apps.service';
import { ListItemPopover } from './ActionsPopover';
import { useTooljetDatabaseContext } from '../TooljetDatabaseContext';
import { ToolTip } from '@/_components/ToolTip';
import Drawer from '@/_ui/Drawer';
import EditTableForm from '../Forms/TableForm';
import CreateColumnDrawer from '../Drawers/CreateColumnDrawer';
import { dataTypes } from '../constants';
import { useTjdbStore, useTjdbActions, useIsDevelopmentEnvironment } from '../_stores/tjdbStore';
import { tableActionState } from '../tableActionState';
import DeleteTableModal from '../DeleteTableModal';
import ExportCsvModal from '../ExportCsvModal';
import generateFile from '@/_lib/generate-file';

export const ListItem = ({ active, onClick, text = '', tableId, onDeleteCallback }) => {
  const darkMode = localStorage.getItem('darkMode') === 'true';
  const {
    organizationId,
    columns,
    selectedTable,
    setSelectedTable,
    selectedTableData,
    handleRefetchQuery,
    setColumns,
    setForeignKeys,
    setConfigurations,
    canEditTable,
    deleteTableAction,
    tables,
  } = useTooljetDatabaseContext();
  const isDevelopmentEnvironment = useIsDevelopmentEnvironment();
  const editTableAction = tableActionState(canEditTable(tableId), isDevelopmentEnvironment);
  const pageSize = useTjdbStore((state) => state.pageSize);
  const environments = useTjdbStore((state) => state.environments);
  const { fetchTableMetadata, setPageCount, bumpMigrations } = useTjdbActions();
  const [isEditTableDrawerOpen, setIsEditTableDrawerOpen] = useState(false);
  const [isHovered, setIsHovered] = useState(false);
  const [showDropDownMenu, setShowDropDownMenu] = useState(false);
  const [focused, setFocused] = useState(false);
  const [isAddNewColumnDrawerOpen, setIsAddNewColumnDrawerOpen] = useState(false);
  const [referencedColumnDetails, setReferencedColumnDetails] = useState([]);
  const [deleteModalState, setDeleteModalState] = useState({
    isOpen: false,
    loading: false,
    submitting: false,
    dependents: null,
    error: null,
  });
  const [isExportCsvModalOpen, setIsExportCsvModalOpen] = useState(false);

  function updateSelectedTable(tableObj) {
    setSelectedTable(tableObj);
  }

  const handleExportTable = () => {
    appsService
      .exportResource({
        tooljet_database: [{ table_id: selectedTable.id }],
        organization_id: organizationId,
      })
      .then((data) => {
        const tableName = selectedTable.table_name.replace(/\s+/g, '-').toLowerCase();
        const fileName = `${tableName}-export-${new Date().getTime()}`;
        const json = JSON.stringify(data, null, 2);
        generateFile(fileName + '.json', json, 'json');
      })
      .catch(() => {
        toast.error('Could not export table.', {
          position: 'top-center',
        });
      });
  };

  const handleDeleteTable = () => {
    setDeleteModalState({ isOpen: true, loading: true, submitting: false, dependents: null, error: null });
    tooljetDatabaseService.getTableDependents(organizationId, tableId).then(({ data, error }) => {
      setDeleteModalState((prev) => {
        // Modal was cancelled before this resolved - nothing to update.
        if (!prev.isOpen) return prev;
        return {
          ...prev,
          loading: false,
          dependents: error ? null : data?.result,
          error: error ? 'Failed to check if table is in use. Proceed with caution.' : null,
        };
      });
    });
  };

  const closeDeleteModal = () => setDeleteModalState((prev) => ({ ...prev, isOpen: false }));

  const confirmDeleteTable = () => {
    setDeleteModalState((prev) => ({ ...prev, submitting: true, error: null }));
    const migrationName = `Drop table "${text}"`;
    tooljetDatabaseService.deleteTable(organizationId, text, migrationName).then(({ error }) => {
      if (error) {
        setDeleteModalState((prev) => ({
          ...prev,
          submitting: false,
          error: error?.message ?? 'Failed to delete table',
        }));
        return;
      }
      toast.success(`Table "${text}" deleted successfully`);
      bumpMigrations();
      closeDeleteModal();
      onDeleteCallback && onDeleteCallback();
    });
  };

  const deleteModalDependents = deleteModalState.dependents;
  const deleteModalBlocked =
    !deleteModalState.loading &&
    !!deleteModalDependents &&
    (deleteModalDependents.count > 0 || (deleteModalDependents.foreignKeyTables?.length ?? 0) > 0);

  const formColumns = columns.reduce((acc, column, currentIndex) => {
    acc[currentIndex] = { column_name: column.Header, data_type: column.dataType };
    return acc;
  }, {});

  const onMenuToggle = useCallback(
    (status) => {
      setShowDropDownMenu(!!status);
      !status && !isHovered && setFocused(false);
    },
    [isHovered]
  );

  useEffect(() => {
    !showDropDownMenu && setFocused(!!isHovered);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [isHovered]);

  const filterObjectsByDataType = (dataTypes, col) => {
    const filteredDataTypes = dataTypes.filter((dataType) => {
      return col.some((obj) => obj.dataType === dataType.value);
    });

    return filteredDataTypes;
  };

  const isEditTable = (tableName) => {
    fetchTableMetadata(organizationId, tableName).then((metadata) => {
      if (!metadata) return;
      setConfigurations(metadata.configurations);
      if (metadata.columns.length > 0) setColumns(metadata.columns);
      setForeignKeys([...metadata.foreignKeys]);
    });
    handleRefetchQuery({}, {}, 1, pageSize);
    setPageCount(1);
    setIsEditTableDrawerOpen(false);
  };

  const selectedColumnDetails = columns.map((item, index) => {
    const matchedDataTypes = filterObjectsByDataType(dataTypes, [item]); // Get all matched data type objects
    return {
      [index]: {
        column_name: item.Header,
        data_type: item.dataType,
        constraints_type: item.constraints_type,
        dataTypeDetails: matchedDataTypes.length > 0 ? matchedDataTypes : null, // Add matched data types or null if no match found
        column_default: item.column_default,
      },
    };
  });

  const selectedTableDetails = Object.assign({}, ...selectedColumnDetails);

  return (
    <div
      onMouseEnter={() => setIsHovered(true)}
      onMouseLeave={() => setIsHovered(false)}
      className={cx(
        'table-list-item mb-1 rounded-3 d-inline-flex align-items-center justify-content-between h-4 list-group-item cursor-pointer list-group-item-action border-0 py-1',
        {
          'bg-light-indigo': !darkMode && active,
          'bg-dark-indigo': darkMode && active,
        }
      )}
      data-cy={`${String(text).toLowerCase().replace(/\s+/g, '-')}-table`}
      onClick={onClick}
    >
      <ToolTip message={text}>
        <span
          className="table-name tj-text-xsm"
          data-cy={`${String(text).toLowerCase().replace(/\s+/g, '-')}-table-name`}
        >
          {text}
        </span>
      </ToolTip>
      {focused && (
        <div>
          <ListItemPopover
            onEdit={() => {
              setShowDropDownMenu(false);
              setIsEditTableDrawerOpen(true);
            }}
            onDelete={handleDeleteTable}
            darkMode={darkMode}
            handleExportTable={handleExportTable}
            onExportCsv={() => {
              setShowDropDownMenu(false);
              setIsExportCsvModalOpen(true);
            }}
            onMenuToggle={onMenuToggle}
            onAddNewColumnBtnClick={() => {
              setShowDropDownMenu(false);
              setIsAddNewColumnDrawerOpen(true);
            }}
            editTableAction={editTableAction}
            deleteTableAction={deleteTableAction}
          />
        </div>
      )}

      <Drawer
        disableFocus={true}
        isOpen={isEditTableDrawerOpen}
        onClose={() => setIsEditTableDrawerOpen(false)}
        position="right"
        drawerStyle={{ width: '640px' }}
        className="tj-db-drawer"
      >
        <EditTableForm
          selectedColumns={formColumns}
          selectedTable={selectedTable}
          selectedTableData={selectedTableDetails}
          updateSelectedTable={updateSelectedTable}
          onEdit={isEditTable}
          onClose={() => setIsEditTableDrawerOpen(false)}
          initiator="EditTableForm"
        />
      </Drawer>
      <CreateColumnDrawer
        isCreateColumnDrawerOpen={isAddNewColumnDrawerOpen}
        setIsCreateColumnDrawerOpen={setIsAddNewColumnDrawerOpen}
        rows={selectedTableData}
        referencedColumnDetails={referencedColumnDetails}
        setReferencedColumnDetails={setReferencedColumnDetails}
      />
      <DeleteTableModal
        show={deleteModalState.isOpen}
        darkMode={darkMode}
        tableName={text}
        loading={deleteModalState.loading}
        blocked={deleteModalBlocked}
        dependents={deleteModalDependents}
        error={deleteModalState.error}
        submitting={deleteModalState.submitting}
        onConfirm={confirmDeleteTable}
        onCancel={closeDeleteModal}
      />
      <ExportCsvModal
        show={isExportCsvModalOpen}
        darkMode={darkMode}
        tableName={text}
        tableId={tableId}
        organizationId={organizationId}
        environments={environments}
        relationsByEnvironment={tables?.find((table) => table.id === tableId)?.environments ?? []}
        onCancel={() => setIsExportCsvModalOpen(false)}
      />
    </div>
  );
};
