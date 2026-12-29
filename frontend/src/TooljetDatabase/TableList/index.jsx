import React, { useState, useEffect, useContext } from 'react';
import Skeleton from 'react-loading-skeleton';
import { toast } from 'react-hot-toast';
import { isEmpty } from 'lodash';
import { useTooljetDatabaseContext } from '../TooljetDatabaseContext';
import { tooljetDatabaseService } from '@/_services/tooljetDatabase.service';
import { ListItem } from '../TableListItem';
import { BreadCrumbContext } from '@/App/BreadCrumbContext';
import Search from '../Search';
import SolidIcon from '@/_ui/Icon/SolidIcons';
import { Button } from '@/components/ui/Button/Button';
import { authenticationService } from '@/_services/authentication.service';
import { visibleTables } from '../tableActionState';

const List = () => {
  const {
    organizationId,
    tables,
    searchParam,
    selectedTable,
    setTables,
    setTablesLoaded,
    setSelectedTable,
    loadingState,
    setLoadingState,
  } = useTooljetDatabaseContext();
  const [loading, setLoading] = useState(false);
  const [showInput, setShowInput] = useState(false);
  const { updateSidebarNAV } = useContext(BreadCrumbContext);
  const darkMode = localStorage.getItem('darkMode') === 'true';

  async function fetchTables() {
    setLoading(true);
    setLoadingState(true);
    const { error, data } = await tooljetDatabaseService.findAll(organizationId);
    setLoading(false);
    setLoadingState(false);

    if (error) {
      toast.error(error?.message ?? 'Failed to fetch tables');
      return;
    }

    setTablesLoaded(true);
    const result = data?.result ?? [];
    const shownTables = visibleTables(authenticationService.currentSessionValue, result);
    const [firstVisible] = shownTables;
    setTables(result);
    const storedTable = JSON.parse(localStorage.getItem('tableDetails') ?? 'null');
    localStorage.removeItem('tableDetails');
    if (firstVisible) {
      // The query editor and foreign-key links can store a table this user may not see here.
      if (storedTable && shownTables.some(({ id }) => id === storedTable.id)) {
        setSelectedTable(storedTable);
        updateSidebarNAV(storedTable.table_name);
      } else {
        setSelectedTable({ table_name: firstVisible.table_name, id: firstVisible.id });
        updateSidebarNAV(firstVisible.table_name);
      }
    } else {
      setSelectedTable({});
      updateSidebarNAV(null);
    }
  }

  useEffect(() => {
    fetchTables();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(() => {
    // Merge, don't replace - selectedTable is only ever set as a thin {table_name, id} shape
    // (see every setSelectedTable call site), while a tables[] row also carries `environments`
    // (per-env has_relation, read by EnvironmentSwitcher). A replace here wipes that off the
    // currently open table the moment it's selected.
    const renamedTableList = tables.map((table) =>
      table.id === selectedTable.id ? { ...table, ...selectedTable } : table
    );
    setTables(renamedTableList);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [selectedTable]);

  let filteredTables = visibleTables(authenticationService.currentSessionValue, tables);

  if (!isEmpty(searchParam)) {
    filteredTables = filteredTables.filter(({ table_name }) => table_name.toLowerCase().includes(searchParam));
  }

  return (
    <>
      <div
        className="subheader d-flex justify-content-between align-items-center  tj-text-xsm font-weight-500"
        data-cy="all-tables-subheader"
        style={{ marginBottom: '8px' }}
      >
        {!showInput ? (
          <>
            <span>All tables ({filteredTables.length})</span>

            <Button
              size="medium"
              variant="ghost"
              iconOnly
              ariaLabel="Search for folders"
              onClick={() => {
                setShowInput(true);
              }}
              data-cy="create-new-folder-button"
            >
              <SolidIcon
                name="search"
                width="14"
                fill={darkMode ? '#CFD3D8E6' : '#6A727C'}
                className="tw-relative tw-top-[2px]"
              />
            </Button>
          </>
        ) : (
          <Search
            darkMode={darkMode}
            onClearCallback={() => setShowInput(false)}
            customClass="tj-common-search-input"
            autoFocus={true}
            setShowInput={setShowInput}
          />
        )}
      </div>
      <div className="list-group mb-3">
        {loading && <Skeleton count={3} height={22} />}
        {!loading &&
          filteredTables?.map(({ id, table_name }, index) => (
            <ListItem
              key={index}
              active={id === selectedTable.id}
              text={table_name}
              tableId={id}
              onDeleteCallback={fetchTables}
              onClick={() => {
                setSelectedTable({ table_name, id });
                updateSidebarNAV(table_name);
              }}
            />
          ))}
      </div>
    </>
  );
};

export default List;
