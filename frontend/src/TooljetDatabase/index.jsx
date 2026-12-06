import React, { useState, useMemo, useEffect } from 'react';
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
import { useTjdbActions, useIsDevelopmentEnvironment } from './_stores/tjdbStore';
import { tableActionState, tableEditChecker } from './tableActionState';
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
  const { loadEnvironments, resetStore } = useTjdbActions();

  const { collapseSidebar, setCollapseSidebar, setEnableCollapsibleSidebar } = useOutletContext();
  const navigate = useNavigate();
  const session = authenticationService.currentSessionValue;
  const { admin, user_permissions } = session;
  const isDevelopmentEnvironment = useIsDevelopmentEnvironment();
  const canEditTable = useMemo(() => tableEditChecker(session, tables), [session, tables]);
  // The selected table: rows change on every environment, the schema only on Development.
  const canEditTjdb = canEditTable(selectedTable?.id);
  const canEditSchema = canEditTjdb && isDevelopmentEnvironment;
  const createTableAction = tableActionState(admin || !!user_permissions?.tjdb_create, isDevelopmentEnvironment);
  const deleteTableAction = tableActionState(admin || !!user_permissions?.tjdb_delete, isDevelopmentEnvironment);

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

  const value = useMemo(
    () => ({
      canEditTable,
      canEditTjdb,
      canEditSchema,
      createTableAction,
      deleteTableAction,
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
    }),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [
      searchParam,
      organizationId,
      tables,
      tablesLoaded,
      columns,
      selectedTable,
      selectedTableData,
      totalRecords,
      foreignKeys,
      configurations,
      canEditTable,
      canEditTjdb,
      canEditSchema,
      isDevelopmentEnvironment,
    ]
  );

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
    fetchAndSetWindowTitle({ page: `${selectedTable?.table_name || pageTitles.DATABASE}` });
  }, [selectedTable]);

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
