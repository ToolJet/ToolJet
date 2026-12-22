import '@/test/setupMsw';
import React from 'react';
import { http, HttpResponse } from 'msw';
import { server } from '@/test/msw/server';
import { Outlet, Route, Routes } from 'react-router-dom';
import { render, screen, waitFor, fireEvent, userEvent, act } from '@/test/test-utils';
import TooljetDatabase, { TooljetDatabaseContext } from '@/TooljetDatabase';
import { BreadCrumbContext } from '@/App/BreadCrumbContext';
import { useTjdbStore } from '@/TooljetDatabase/_stores/tjdbStore';
import { authenticationService } from '@/_services/authentication.service';
import Table from '@/TooljetDatabase/Table';
import { ListItem } from '@/TooljetDatabase/TableListItem';
import { ListItemPopover } from '@/TooljetDatabase/TableListItem/ActionsPopover';
import {
  canEditTooljetDbTable,
  tableEditChecker,
  canUseTooljetDbTable,
  canBuildWithTooljetDbQuery,
  linkableTables,
  visibleTables,
  withCreatedTable,
  tableActionState,
  DISABLED_TABLE_ACTION,
} from '@/TooljetDatabase/tableActionState';

jest.mock(
  'focus-trap-react',
  () =>
    ({ children }) =>
      children
);
jest.mock('@/_components/ToolTip', () => ({ ToolTip: ({ children }) => children }));

describe('Permission helpers', () => {
  const TABLE_A = { id: 'table-a', created_by: 'someone-else' };
  const TABLE_B = { id: 'table-b', created_by: null };

  const editSession = (overrides = {}) => ({
    admin: false,
    current_user: { id: 'me' },
    tooljet_db_group_permissions: { is_all_editable: false, editable_tables_id: [] },
    ...overrides,
  });

  describe('canEditTooljetDbTable', () => {
    it('should let an admin edit any table', () => {
      expect(canEditTooljetDbTable(editSession({ admin: true, tooljet_db_group_permissions: null }), TABLE_B)).toBe(
        true
      );
    });

    it('should let a user with Edit on all tables edit any table', () => {
      const allTables = editSession({
        tooljet_db_group_permissions: { is_all_editable: true, editable_tables_id: [] },
      });
      expect(canEditTooljetDbTable(allTables, TABLE_B)).toBe(true);
    });

    it('should let a user edit only the tables picked for Edit', () => {
      const picked = editSession({
        tooljet_db_group_permissions: { is_all_editable: false, editable_tables_id: ['table-a'] },
      });
      expect(canEditTooljetDbTable(picked, TABLE_A)).toBe(true);
      expect(canEditTooljetDbTable(picked, TABLE_B)).toBe(false);
    });

    it('should let the creator edit a table the session does not list yet', () => {
      expect(canEditTooljetDbTable(editSession(), { id: 'new-table', created_by: 'me' })).toBe(true);
    });

    it('should refuse without a table or without permissions in the session', () => {
      expect(canEditTooljetDbTable(editSession(), undefined)).toBe(false);
      expect(canEditTooljetDbTable(editSession({ tooljet_db_group_permissions: undefined }), TABLE_A)).toBe(false);
    });
  });

  describe('tableEditChecker', () => {
    const picked = editSession({
      tooljet_db_group_permissions: { is_all_editable: false, editable_tables_id: ['table-a'] },
    });

    it('should check a table by its id against the listed tables', () => {
      const canEditTable = tableEditChecker(picked, [TABLE_A, TABLE_B]);
      expect(canEditTable('table-a')).toBe(true);
      expect(canEditTable('table-b')).toBe(false);
    });

    it('should refuse a table that is not listed or no table at all', () => {
      const canEditTable = tableEditChecker(editSession({ admin: true }), [TABLE_B]);
      expect(canEditTable('table-a')).toBe(false);
      expect(canEditTable(undefined)).toBe(false);
    });
  });

  const useSession = (overrides = {}) => ({
    admin: false,
    tooljet_db_group_permissions: { is_all_usable: false, usable_tables_id: ['students'] },
    ...overrides,
  });

  const joinOptions = (joinedTableId) => ({
    operation: 'join_tables',
    table_id: 'students',
    join_table: {
      from: { name: 'students', type: 'Table' },
      joins: [
        {
          table: joinedTableId,
          conditions: {
            conditionsList: [{ leftField: { table: 'students' }, rightField: { table: joinedTableId } }],
          },
        },
      ],
    },
  });

  describe('visibleTables', () => {
    const TABLES = [TABLE_A, TABLE_B, { id: 'table-mine', created_by: 'me' }];

    it('should show only the tables the user can edit or created', () => {
      const session = editSession({
        tooljet_db_group_permissions: { is_all_editable: false, editable_tables_id: ['table-b'] },
      });
      expect(visibleTables(session, TABLES).map(({ id }) => id)).toEqual(['table-b', 'table-mine']);
    });

    it('should show every table to an admin or to a group with Delete', () => {
      expect(visibleTables(editSession({ admin: true }), TABLES)).toEqual(TABLES);
      expect(visibleTables(editSession({ user_permissions: { tjdb_delete: true } }), TABLES)).toEqual(TABLES);
    });
  });

  describe('canUseTooljetDbTable', () => {
    it('should let an admin use any table', () => {
      expect(canUseTooljetDbTable(useSession({ admin: true, tooljet_db_group_permissions: null }), 'courses')).toBe(
        true
      );
    });

    it('should let a user with Build with on all tables use any table', () => {
      const allTables = useSession({ tooljet_db_group_permissions: { is_all_usable: true, usable_tables_id: [] } });
      expect(canUseTooljetDbTable(allTables, 'courses')).toBe(true);
    });

    it('should let a user use only the tables picked for Build with', () => {
      expect(canUseTooljetDbTable(useSession(), 'students')).toBe(true);
      expect(canUseTooljetDbTable(useSession(), 'courses')).toBe(false);
    });

    it('should refuse without permissions in the session', () => {
      expect(canUseTooljetDbTable(useSession({ tooljet_db_group_permissions: undefined }), 'students')).toBe(false);
    });
  });

  describe('withCreatedTable', () => {
    it('should add a table the user just created to the tables it can edit and build with', () => {
      const permissions = {
        is_all_editable: false,
        editable_tables_id: ['a'],
        is_all_usable: false,
        usable_tables_id: ['b'],
      };
      expect(withCreatedTable(permissions, 'new')).toEqual({
        is_all_editable: false,
        editable_tables_id: ['a', 'new'],
        is_all_usable: false,
        usable_tables_id: ['b', 'new'],
      });
    });

    it('should leave a session without permissions as it is', () => {
      expect(withCreatedTable(undefined, 'new')).toBeUndefined();
    });
  });

  describe('linkableTables', () => {
    const tables = [
      { id: 'students', table_name: 'students' },
      { id: 'courses', table_name: 'courses' },
      { id: 'mine', table_name: 'mine', created_by: 'me' },
    ];

    it('should offer only other tables the user can build with or created', () => {
      const session = { ...useSession(), current_user: { id: 'me' } };
      expect(linkableTables(session, tables, 'mine').map(({ id }) => id)).toEqual(['students']);
      expect(linkableTables(session, tables, 'students').map(({ id }) => id)).toEqual(['mine']);
    });

    it('should offer every other table to an admin', () => {
      const admin = useSession({ admin: true });
      expect(linkableTables(admin, tables, 'mine').map(({ id }) => id)).toEqual(['students', 'courses']);
    });
  });

  describe('canBuildWithTooljetDbQuery', () => {
    it('should allow a query on a usable table', () => {
      expect(canBuildWithTooljetDbQuery(useSession(), { operation: 'list_rows', table_id: 'students' })).toBe(true);
    });

    it('should lock a query on a table the user cannot use', () => {
      expect(canBuildWithTooljetDbQuery(useSession(), { operation: 'list_rows', table_id: 'courses' })).toBe(false);
    });

    it('should lock a join query when a joined table is not usable', () => {
      expect(canBuildWithTooljetDbQuery(useSession(), joinOptions('courses'))).toBe(false);
      expect(canBuildWithTooljetDbQuery(useSession(), joinOptions('students'))).toBe(true);
    });

    it('should ignore join tables left over when the operation is not a join', () => {
      expect(canBuildWithTooljetDbQuery(useSession(), { ...joinOptions('courses'), operation: 'list_rows' })).toBe(
        true
      );
    });

    it('should not lock a SQL mode query, whose tables the editor does not know', () => {
      expect(canBuildWithTooljetDbQuery(useSession(), { activeTab: 'SQL mode', table_id: 'courses' })).toBe(true);
    });

    it('should allow a new query with no table yet', () => {
      expect(canBuildWithTooljetDbQuery(useSession(), {})).toBe(true);
      expect(canBuildWithTooljetDbQuery(useSession(), undefined)).toBe(true);
    });

    it('should let an admin build with any query', () => {
      expect(canBuildWithTooljetDbQuery(useSession({ admin: true }), joinOptions('courses'))).toBe(true);
    });
  });
});

describe('Table rows', () => {
  const COLUMNS = [
    {
      Header: 'id',
      accessor: 'id',
      dataType: 'integer',
      constraints_type: { is_primary_key: true, is_not_null: true, is_unique: true },
    },
    {
      Header: 'name',
      accessor: 'name',
      dataType: 'character varying',
      constraints_type: { is_primary_key: false, is_not_null: false, is_unique: false },
    },
  ];

  function renderTable({ canEditTjdb, rows = [{ id: 7, name: 'old' }] }) {
    server.use(
      http.get('*/tooljet-db/organizations/:organizationId/table/:tableName', () =>
        HttpResponse.json({ result: { columns: [], foreign_keys: [], configurations: {} } })
      ),
      http.get('*/tooljet-db/proxy/:tableId', () => HttpResponse.json([], { headers: { 'content-range': '*/0' } }))
    );
    return render(
      <TooljetDatabaseContext.Provider
        value={{
          organizationId: 'org-1',
          tables: [],
          columns: COLUMNS,
          selectedTable: { id: 'table-1', table_name: 'orders' },
          selectedTableData: rows,
          setSelectedTableData: () => {},
          setColumns: () => {},
          setConfigurations: () => {},
          setForeignKeys: () => {},
          foreignKeys: [],
          configurations: {},
          getConfigurationProperty: (_header, _property, fallback) => fallback,
          resetAll: () => {},
          handleRefetchQuery: () => {},
          loadingState: false,
          canEditTable: () => canEditTjdb,
          canEditTjdb,
          canEditSchema: canEditTjdb,
        }}
      >
        <Table collapseSidebar={false} />
      </TooljetDatabaseContext.Provider>
    );
  }

  async function selectFirstRow(container) {
    const rowCheckbox = await waitFor(() => {
      const checkbox = container.querySelectorAll('tbody input[type="checkbox"]')[0];
      expect(checkbox).toBeTruthy();
      return checkbox;
    });
    await userEvent.click(rowCheckbox);
  }

  async function openNameCellEditor(container) {
    const cell = await waitFor(() => {
      const nameCell = container.querySelector('[data-cy="id-7-column-name-table-cell"] .cell-text');
      expect(nameCell).toBeTruthy();
      return nameCell;
    });
    await userEvent.click(cell);
    fireEvent.keyDown(document, { key: 'Enter', keyCode: 13 });
  }

  describe.each([
    { canEditTjdb: true, expectation: 'enabled' },
    { canEditTjdb: false, expectation: 'disabled' },
  ])('Rows of a table the user can edit: $canEditTjdb', ({ canEditTjdb, expectation }) => {
    test(`should have Add new data ${expectation}`, async () => {
      renderTable({ canEditTjdb });

      const button = await screen.findByRole('button', { name: /Add new data/ });
      expect(button.disabled).toBe(!canEditTjdb);
    });

    test(`should have Delete row and Edit row ${expectation} for a selected row`, async () => {
      const { container } = renderTable({ canEditTjdb });

      await selectFirstRow(container);

      expect(container.querySelector('[data-cy="delete-row-records-button"]').disabled).toBe(!canEditTjdb);
      expect(container.querySelector('[data-cy="edit-row-button-"]').disabled).toBe(!canEditTjdb);
    });

    test(`should ${canEditTjdb ? '' : 'not '}open Create row from the + below the rows`, async () => {
      const { container } = renderTable({ canEditTjdb });

      const addRow = await waitFor(() => {
        const plus = container.querySelector('.add-icon-row');
        expect(plus).toBeTruthy();
        return plus;
      });
      await userEvent.click(addRow);

      if (canEditTjdb) expect(await screen.findByText('Create row')).toBeInTheDocument();
      else expect(screen.queryByText('Create row')).not.toBeInTheDocument();
    });

    test(`should ${canEditTjdb ? '' : 'not '}open the cell editor on Enter`, async () => {
      const { container } = renderTable({ canEditTjdb });

      await openNameCellEditor(container);

      if (canEditTjdb) expect(await screen.findByText('Save Changes')).toBeInTheDocument();
      else expect(screen.queryByText('Save Changes')).not.toBeInTheDocument();
    });

    test(`should ${canEditTjdb ? '' : 'not '}offer the row expand control`, async () => {
      const { container } = renderTable({ canEditTjdb });

      await waitFor(() => expect(container.querySelector('tbody input[type="checkbox"]')).toBeTruthy());
      expect(!!container.querySelector('[data-cy="edit-cell-expand"]')).toBe(canEditTjdb);
    });

    test(`should have Add new data ${expectation} on an empty table`, async () => {
      const { container } = renderTable({ canEditTjdb, rows: [] });

      const emptyState = await waitFor(() => {
        const text = container.querySelector('[data-cy="do-not-have-records-text"]');
        expect(text).toBeTruthy();
        return text.parentElement;
      });
      const button = emptyState.querySelector('button');
      expect(button).toHaveTextContent('Add new data');
      expect(button.disabled).toBe(!canEditTjdb);
    });
  });
});

describe('Table list', () => {
  const TABLES = [
    { id: 'editable-id', table_name: 'editable_tbl' },
    { id: 'other-id', table_name: 'other_tbl' },
  ];

  function renderList() {
    return render(
      <TooljetDatabaseContext.Provider
        value={{
          organizationId: 'org-1',
          columns: [],
          tables: TABLES,
          selectedTable: TABLES[1],
          canEditTable: (tableId) => tableId === 'editable-id',
          deleteTableAction: DISABLED_TABLE_ACTION,
          setSelectedTable: () => {},
          handleRefetchQuery: () => {},
          setColumns: () => {},
          setForeignKeys: () => {},
          setConfigurations: () => {},
        }}
      >
        {TABLES.map((table) => (
          <ListItem key={table.id} tableId={table.id} text={table.table_name} onClick={() => {}} />
        ))}
      </TooljetDatabaseContext.Provider>
    );
  }

  async function editRowOf(tableName) {
    const item = document.querySelector(`[data-cy="${tableName}-table"]`);
    await userEvent.hover(item);
    await userEvent.click(item.querySelector('[data-cy="table-kebab-icon"]'));
    const [editOption] = screen.getAllByText('Edit table');
    return editOption.closest('.row');
  }

  describe('ListItem | table menu', () => {
    it('should enable Edit table only in the menu of the table the user can edit', async () => {
      renderList();

      expect(await editRowOf('editable_tbl')).not.toHaveClass('tj-disabled-row');
      await userEvent.click(document.body);
      await userEvent.unhover(document.querySelector('[data-cy="editable_tbl-table"]'));
      expect(screen.queryByText('Edit table')).not.toBeInTheDocument();

      expect(await editRowOf('other_tbl')).toHaveClass('tj-disabled-row');
    });
  });
});

describe('Table menu', () => {
  function openMenu({ canEdit, canDelete }) {
    const onDelete = jest.fn();
    const onEdit = jest.fn();
    const { container } = render(
      <ListItemPopover
        editTableAction={tableActionState(canEdit, true)}
        deleteTableAction={tableActionState(canDelete, true)}
        onDelete={onDelete}
        onEdit={onEdit}
        onMenuToggle={() => {}}
      />
    );
    return { onDelete, onEdit, open: () => userEvent.click(container.querySelector('[data-cy="table-kebab-icon"]')) };
  }

  describe('ListItemPopover | Delete table', () => {
    it('should delete when the group has Delete, even without table edits', async () => {
      const { onDelete, onEdit, open } = openMenu({ canEdit: false, canDelete: true });
      await open();

      await userEvent.click(screen.getByText('Edit table'));
      await userEvent.click(screen.getByText('Delete table'));

      expect(onEdit).not.toHaveBeenCalled();
      expect(onDelete).toHaveBeenCalledTimes(1);
    });

    it('should not delete when the group has table edits but not Delete', async () => {
      const { onDelete, onEdit, open } = openMenu({ canEdit: true, canDelete: false });
      await open();

      await userEvent.click(screen.getByText('Delete table'));
      await userEvent.click(screen.getByText('Edit table'));

      expect(onDelete).not.toHaveBeenCalled();
      expect(onEdit).toHaveBeenCalledTimes(1);
    });
  });
});

describe('Database page | tables without Edit', () => {
  const ORG_ID = 'org-1';
  const DEVELOPMENT = { id: 'env-development', name: 'development', priority: 1, enabled: true };
  const environments = [{ environment_id: DEVELOPMENT.id, has_relation: true }];
  // The hidden table comes first, so the page must also skip it when it picks the open table.
  const TABLES = [
    { id: 'hidden-id', table_name: 'hidden_tbl', environments },
    { id: 'editable-id', table_name: 'editable_tbl', environments },
  ];

  function servePage() {
    const rowReads = [];
    server.use(
      http.get('*/license/organizations/limits', () => HttpResponse.json({})),
      http.get('*/organizations', () => HttpResponse.json({ organizations: [] })),
      http.get('*/white-labelling', () => HttpResponse.json({})),
      http.get('*/app-environments', () => HttpResponse.json({ environments: [DEVELOPMENT] })),
      http.get('*/tooljet-db/tables/limits/:org', () => HttpResponse.json({})),
      http.get('*/tooljet-db/rows/limits/:org', () => HttpResponse.json({})),
      http.get('*/tooljet-db/organizations/:org/tables', () => HttpResponse.json({ result: TABLES })),
      http.get('*/tooljet-db/organizations/:org/table/:tableId/migrations', () =>
        HttpResponse.json({ result: { migrations: [], environments: [] } })
      ),
      http.get('*/tooljet-db/organizations/:org/table/:tableName', () =>
        HttpResponse.json({ result: { columns: [], foreign_keys: [], configurations: {} } })
      ),
      http.get('*/tooljet-db/proxy/:tableId', ({ params }) => {
        rowReads.push(params.tableId);
        return HttpResponse.json([], { headers: { 'content-range': '*/0' } });
      })
    );
    return rowReads;
  }

  function renderPage(session) {
    authenticationService.updateCurrentSession({
      admin: false,
      role: { name: 'builder' },
      current_organization_id: ORG_ID,
      current_user: { id: 'me' },
      tooljet_db_group_permissions: { is_all_editable: false, editable_tables_id: ['editable-id'] },
      ...session,
    });
    return render(
      <Routes>
        <Route
          element={
            <Outlet
              context={{ collapseSidebar: false, setCollapseSidebar: () => {}, setEnableCollapsibleSidebar: () => {} }}
            />
          }
        >
          <Route
            path="*"
            element={
              <BreadCrumbContext.Provider value={{ updateSidebarNAV: () => {} }}>
                <TooljetDatabase />
              </BreadCrumbContext.Provider>
            }
          />
        </Route>
      </Routes>
    );
  }

  beforeEach(() => {
    window.public_config = { TOOLJET_HOST: 'http://localhost:8082' };
    window.sessionStorage.clear();
    window.localStorage.clear();
    act(() => useTjdbStore.getState().actions.resetStore());
  });

  it('should hide a table the builder cannot edit and open the first table it can', async () => {
    const rowReads = servePage();
    renderPage();

    expect(await screen.findByText('All tables (1)')).toBeInTheDocument();
    expect(document.querySelector('[data-cy="editable_tbl-table"]')).toBeInTheDocument();
    expect(document.querySelector('[data-cy="hidden_tbl-table"]')).not.toBeInTheDocument();
    await waitFor(() => expect(rowReads).toContain('editable-id'));
    expect(rowReads).not.toContain('hidden-id');
  });

  it('should show every table to a builder whose group has Delete', async () => {
    servePage();
    renderPage({ user_permissions: { tjdb_delete: true } });

    expect(await screen.findByText('All tables (2)')).toBeInTheDocument();
    expect(document.querySelector('[data-cy="hidden_tbl-table"]')).toBeInTheDocument();
  });

  it('should not open a hidden table remembered from the query editor', async () => {
    window.localStorage.setItem('tableDetails', JSON.stringify({ id: 'hidden-id', table_name: 'hidden_tbl' }));
    const rowReads = servePage();
    renderPage();

    await waitFor(() => expect(rowReads).toContain('editable-id'));
    expect(rowReads).not.toContain('hidden-id');
    expect(window.localStorage.getItem('tableDetails')).toBeNull();
  });

  it('should open a remembered table the builder can see', async () => {
    window.localStorage.setItem('tableDetails', JSON.stringify({ id: 'hidden-id', table_name: 'hidden_tbl' }));
    const rowReads = servePage();
    renderPage({ user_permissions: { tjdb_delete: true } });

    await waitFor(() => expect(rowReads).toContain('hidden-id'));
  });

  it('should show the empty page when the builder can edit no table', async () => {
    servePage();
    renderPage({ tooljet_db_group_permissions: { is_all_editable: false, editable_tables_id: [] } });

    expect(await screen.findByText('All tables (0)')).toBeInTheDocument();
    expect(document.querySelector('[data-cy="hidden_tbl-table"]')).not.toBeInTheDocument();
    expect(await screen.findByText('Create a table to get started!')).toBeInTheDocument();
  });
});
