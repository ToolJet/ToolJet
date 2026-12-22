import { BreadCrumbContext } from '@/App/BreadCrumbContext';
import React, { useState, useEffect, useContext } from 'react';
import TooljetDatabasePage from './TooljetDatabasePage';
import { usePostgrestQueryBuilder } from './usePostgrestQueryBuilder';
import { authenticationService } from '../_services/authentication.service';
import { useNavigate, useOutletContext } from 'react-router-dom';
import { pageTitles, fetchAndSetWindowTitle } from '@white-label/whiteLabelling';
import { canAccessTooljetDbDashboard } from '@/_helpers/utils';
import { TooljetDatabaseContext } from './context';
import { TooljetDatabaseProvider } from './TooljetDatabaseContext';
import { HeaderSlotPortal } from './HeaderSlotPortal';
import EnvironmentSwitcher from './EnvironmentSwitcher';
import { useTjdbActions, useTjdbStore, useIsDevelopmentEnvironment, tableNameInEnvironment } from './_stores/tjdbStore';
import './styles/styles.scss';

export { TooljetDatabaseContext };

const TooljetDatabase = () => {
  const [organizationId, setOrganizationId] = useState(
    authenticationService?.currentSessionValue?.current_organization_id
  );
  const [columns, setColumns] = useState([]);
  const [tables, setTables] = useState([]);
  // `tables` starts empty, so "no tables yet" and "workspace has none" look the same until the first list fetch succeeds.
  const [tablesLoaded, setTablesLoaded] = useState(false);
  const [searchParam, setSearchParam] = useState('');
  const [selectedTable, setSelectedTable] = useState({});
  const [selectedTableData, setSelectedTableData] = useState([]);

  const [totalRecords, setTotalRecords] = useState(0);
  const [loadingState, setLoadingState] = useState(false);

  const [configurations, setConfigurations] = useState({});
  const [foreignKeys, setForeignKeys] = useState([]);
  const { loadEnvironments, resetStore, setTables: setStoreTables } = useTjdbActions();

  const { collapseSidebar, setCollapseSidebar, setEnableCollapsibleSidebar } = useOutletContext();
  const navigate = useNavigate();
  const { admin, user_permissions } = authenticationService.currentSessionValue;
  const canEditTjdb = admin || !!user_permissions?.tjdb_c_r_u_d;
  const isDevelopmentEnvironment = useIsDevelopmentEnvironment();
  const canEditSchema = canEditTjdb && isDevelopmentEnvironment;

  if (!canAccessTooljetDbDashboard()) {
    navigate('/');
  }

  const {
    handleBuildFilterQuery,
    handleBuildSortQuery,
    buildPaginationQuery,
    resetSortQuery,
    resetFilterQuery,
    resetAll,
    handleRefetchQuery,
  } = usePostgrestQueryBuilder({
    organizationId,
    selectedTable,
    setSelectedTableData,
    setTotalRecords,
    setLoadingState,
  });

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
    searchParam,
    setSearchParam,
    organizationId,
    setOrganizationId,
    tables,
    setTables,
    tablesLoaded,
    setTablesLoaded,
    columns,
    setColumns,
    selectedTable,
    setSelectedTable,
    selectedTableData,
    setSelectedTableData,
    totalRecords,
    setTotalRecords,
    handleBuildFilterQuery,
    handleBuildSortQuery,
    buildPaginationQuery,
    resetSortQuery,
    resetFilterQuery,
    resetAll,
    handleRefetchQuery,
    loadingState,
    setLoadingState,
    foreignKeys,
    setForeignKeys,
    configurations,
    setConfigurations,
    getConfigurationProperty,
  };

  useEffect(() => {
    setEnableCollapsibleSidebar(true);

    return () => {
      setCollapseSidebar(false);
      setEnableCollapsibleSidebar(false);
    };
  }, []);

  useEffect(() => {
    loadEnvironments();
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
        <HeaderSlotPortal>
          <EnvironmentSwitcher />
        </HeaderSlotPortal>
        <TooljetDatabasePage totalTables={tables.length || 0} collapseSidebar={collapseSidebar} />
      </TooljetDatabaseProvider>
    </div>
  );
};

export default TooljetDatabase;
