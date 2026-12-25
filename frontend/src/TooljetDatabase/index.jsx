import { BreadCrumbContext } from '@/App/BreadCrumbContext';
import React, { useState, useEffect, useContext, useRef } from 'react';
import TooljetDatabasePage from './TooljetDatabasePage';
import { useTableRows, useInvalidateTableRows } from './rows/useTableRows';
import { isTableMissingFromEnvironment } from './constants';
import { authenticationService } from '../_services/authentication.service';
import { useNavigate } from 'react-router-dom';
import { pageTitles, fetchAndSetWindowTitle } from '@white-label/whiteLabelling';
import { canAccessTooljetDbDashboard } from '@/_helpers/utils';
import { TooljetDatabaseContext } from './context';
import { TooljetDatabaseProvider } from './TooljetDatabaseContext';
import TjdbHeaderEnvironment from './HeaderEnvironment';
import { UnsavedChangesGuard } from './_components/UnsavedChangesGuard';
import { useOpenTabs } from './TablesPanel/useOpenTabs';
import { useTablesLimit } from './TablesPanel/useTablesLimit';
import {
  EMPTY_TABLES,
  useApplyTablesToTabs,
  useRefreshAfterPull,
  useTablesGitSyncState,
  useTablesQuery,
} from './TablesPanel/tablesQuery';
import { useEnvironmentUrl } from './HeaderEnvironment/useEnvironmentUrl';
import { useHeaderSearchConfig } from '@/_hooks/useHeaderSearchConfig';
import { useTjdbStore, useTjdbActions, useIsDevelopmentEnvironment, tableNameInEnvironment } from './_stores/tjdbStore';
import { useWorkspaceBranchesStore } from '@/_stores/workspaceBranchesStore';
import './styles/styles.scss';

export { TooljetDatabaseContext };

const TooljetDatabase = ({ isBranchSwitch }) => {
  const [organizationId, setOrganizationId] = useState(
    authenticationService?.currentSessionValue?.current_organization_id
  );
  const [columns, setColumns] = useState([]);
  // The workspace's tables, from the query cache: a return to the page paints the cached list and refreshes it behind.
  // `tables` is empty until the first read, so `tablesLoaded` tells "not read yet" from "the workspace has none".
  const tablesQuery = useTablesQuery(organizationId);
  const tables = tablesQuery.data ?? EMPTY_TABLES;
  const tablesLoaded = tablesQuery.isSuccess;
  const [selectedTable, setSelectedTable] = useState({});
  const { reached: tablesLimitReached } = useTablesLimit(organizationId, tablesLoaded);
  const { openTabIds, openTable, closeTab, closeOtherTabs, closeAllTabs, applyTables } = useOpenTabs({
    organizationId,
    tables,
    selectedTable,
    setSelectedTable,
    ignoreLinkedTable: isBranchSwitch,
  });
  useApplyTablesToTabs(tablesQuery.data, applyTables);
  useTablesGitSyncState(tables, selectedTable.id);
  useRefreshAfterPull(organizationId);
  // The tables list is being read. Rows have their own loading state (rowsLoading).
  const loadingState = tablesQuery.isFetching;

  const [configurations, setConfigurations] = useState({});
  const [foreignKeys, setForeignKeys] = useState([]);
  const { loadEnvironments, resetStore, setTables: setStoreTables } = useTjdbActions();
  const urlEnvironmentId = useEnvironmentUrl();

  const navigate = useNavigate();
  // The design has no global search in the header: tables are searched in the tables panel.
  useHeaderSearchConfig({ hidden: true });

  const { admin, user_permissions } = authenticationService.currentSessionValue;
  const canEditTjdb = admin || !!user_permissions?.tjdb_c_r_u_d;
  const isDevelopmentEnvironment = useIsDevelopmentEnvironment();
  const canEditSchema = canEditTjdb && isDevelopmentEnvironment;

  if (!canAccessTooljetDbDashboard()) {
    navigate('/');
  }

  const selectedEnvironment = useTjdbStore((state) => state.selectedEnvironment);
  // A table this environment lacks is moved to development by Table/index.jsx; reading it here first would be a 4xx.
  const {
    rows: selectedTableData,
    total: totalRecords,
    isLoading: rowsLoading,
    isFetching: rowsFetching,
    error: rowsError,
  } = useTableRows(selectedTable.id, {
    enabled: !isTableMissingFromEnvironment(tables, selectedTable.id, selectedEnvironment),
  });
  const rowsRefetching = rowsFetching && !rowsLoading;
  // Kept under its old name for the drawers and forms that refetch after a write; any arguments are ignored,
  // since the view to refetch is whatever the store holds.
  const handleRefetchQuery = useInvalidateTableRows();

  const getConfigurationProperty = (header, property, fallback) => {
    const columnUuid = configurations?.columns?.column_names?.[header];
    const columnConfig = configurations?.columns?.configurations?.[columnUuid] || {};
    if (!columnConfig[property]) return fallback;
    return columnConfig[property];
  };

  // Not memoized: the value carries closures that are new every render, and a dependency list that
  // leaves a field out hands consumers a stale copy of it.
  const value = {
    canEditTjdb,
    canEditSchema,
    organizationId,
    setOrganizationId,
    tables,
    tablesLoaded,
    tablesLimitReached,
    columns,
    setColumns,
    selectedTable,
    setSelectedTable,
    openTabIds,
    openTable,
    closeTab,
    closeOtherTabs,
    closeAllTabs,
    applyTables,
    selectedTableData,
    totalRecords,
    rowsLoading,
    rowsRefetching,
    rowsError,
    handleRefetchQuery,
    loadingState,
    foreignKeys,
    setForeignKeys,
    configurations,
    setConfigurations,
    getConfigurationProperty,
  };

  useEffect(() => {
    loadEnvironments(urlEnvironmentId);
    // Store is a module-level singleton, not scoped to this route - reset it on unmount so the
    // selected environment doesn't leak into App Builder's TJDB query editor after navigating away.
    return () => resetStore();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(() => {
    setStoreTables(tables);
  }, [tables, setStoreTables]);

  const selectedEnvironmentId = useTjdbStore((state) => state.selectedEnvironment?.id);
  const { updateSidebarNAV } = useContext(BreadCrumbContext);
  // Declared after setStoreTables above: the lookup reads the store's table list.
  useEffect(() => {
    const name = selectedTable?.table_name && tableNameInEnvironment(selectedTable.table_name, selectedEnvironmentId);
    if (name) updateSidebarNAV?.(name);
    fetchAndSetWindowTitle({ page: `${name || pageTitles.DATABASE}` });
  }, [selectedTable, selectedEnvironmentId, tables]);

  return (
    <div className="page-wrapper tooljet-database">
      <TooljetDatabaseProvider value={value}>
        <TjdbHeaderEnvironment />
        <UnsavedChangesGuard />
        <TooljetDatabasePage totalTables={tables.length || 0} />
      </TooljetDatabaseProvider>
    </div>
  );
};

// Remounted per branch: the open table, columns and drawers all belong to the branch they were read on. The saved tabs
// are then restored against the new branch's tables.
const TooljetDatabaseForBranch = () => {
  const activeBranchId = useWorkspaceBranchesStore((state) => state.activeBranchId);
  // A switch leaves one branch for another; the first resolution after a reload (none, then an id) does not.
  const lastBranchId = useRef(activeBranchId);
  const isBranchSwitch = useRef(false);
  if (lastBranchId.current && lastBranchId.current !== activeBranchId) isBranchSwitch.current = true;
  lastBranchId.current = activeBranchId;
  return <TooljetDatabase key={activeBranchId ?? ''} isBranchSwitch={isBranchSwitch.current} />;
};

export default TooljetDatabaseForBranch;
