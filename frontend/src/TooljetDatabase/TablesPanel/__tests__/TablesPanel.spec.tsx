// The Tables panel replaces the legacy sidebar list. Row actions work on the row's table, not on the open one.
import '@/test/setupMsw';
import React, { useState } from 'react';
import { http, HttpResponse } from 'msw';
import { server } from '@/test/msw/server';
import { render, screen, waitFor, within, userEvent, act } from '@/test/test-utils';
import {
  TooljetDatabaseProvider,
  type TjdbTable,
  type TooljetDatabaseContextValue,
} from '@/TooljetDatabase/TooljetDatabaseContext';
import { GIT_LOCK_CREATE_REASON, GIT_LOCK_EDIT_REASON, SCHEMA_ENV_TOOLTIP } from '@/TooljetDatabase/constants';
import { useWorkspaceBranchesStore } from '@/_stores/workspaceBranchesStore';
import { DEFAULT_VIEW, useTjdbStore } from '@/TooljetDatabase/_stores/tjdbStore';
import { useOpenTabs } from '../useOpenTabs';
import { useTablesLimit } from '../useTablesLimit';
import { EMPTY_TABLES, useApplyTablesToTabs, useTablesQuery } from '../tablesQuery';
import { TablesPanel } from '../TablesPanel';

// jsdom has no layout, so focus-trap finds no tabbable node and throws. External adapter, not product logic.
jest.mock(
  'focus-trap-react',
  () =>
    ({ children }: { children: React.ReactNode }) =>
      children
);

// The confirmation modal has its own specs: here it confirms at once, so an edit runs through to what the drawer does
// once the table is saved.
jest.mock('@/TooljetDatabase/MigrationConfirmModal/useMigrationModal', () => ({
  __esModule: true,
  default: () => ({
    modal: null,
    runMigration: (options: { run: (name: string) => Promise<unknown>; onSuccess: () => void }) => {
      Promise.resolve(options.run('migration')).then(() => options.onSuccess());
    },
  }),
}));

const ORDERS: TjdbTable = { id: 'orders-id', table_name: 'orders' };
const USERS: TjdbTable = { id: 'users-id', table_name: 'users' };
// Mixed case on purpose: search must ignore case on the table name too.
const INVOICES: TjdbTable = { id: 'invoices-id', table_name: 'Invoices' };

type Requests = {
  deleted: Array<{ name: string; migration: string | null }>;
  exported: object[];
  metadata: string[];
  leftoversDeleted: string[];
};

function serve({
  tablesLimit = { current: 1, total: 10 },
  list = [ORDERS, USERS, INVOICES],
  missing = () => HttpResponse.json({ result: [] }),
}: {
  tablesLimit?: { current: number; total: number };
  list?: TjdbTable[];
  missing?: () => Response | Promise<Response>;
} = {}) {
  const tables = [...list];
  const requests: Requests = { deleted: [], exported: [], metadata: [], leftoversDeleted: [] };
  server.use(
    http.get('*/tooljet-db/organizations/:organizationId/tables/missing', missing),
    http.get('*/tooljet-db/organizations/:organizationId/tables', () => HttpResponse.json({ result: [...tables] })),
    http.get('*/tooljet-db/tables/limits/:organizationId', () => HttpResponse.json({ tablesCount: tablesLimit })),
    http.get('*/tooljet-db/organizations/:organizationId/table/:tableId/dependents', () =>
      HttpResponse.json({ result: { count: 0, foreignKeyTables: [] } })
    ),
    http.delete('*/tooljet-db/organizations/:organizationId/tables/:tableId/leftover', ({ params }) => {
      requests.leftoversDeleted.push(params.tableId as string);
      return HttpResponse.json({});
    }),
    http.delete('*/tooljet-db/organizations/:organizationId/table/:tableName', ({ params, request }) => {
      requests.deleted.push({
        name: params.tableName as string,
        migration: new URL(request.url).searchParams.get('migration_name'),
      });
      tables.splice(
        tables.findIndex((table) => table.table_name === params.tableName),
        1
      );
      return HttpResponse.json({});
    }),
    http.get('*/tooljet-db/organizations/:organizationId/table/:tableName', ({ params }) => {
      requests.metadata.push(params.tableName as string);
      return HttpResponse.json({
        result: {
          columns: [
            {
              column_name: 'id',
              data_type: 'integer',
              column_default: "nextval('x_id_seq'::regclass)",
              constraints_type: { is_primary_key: true, is_not_null: true, is_unique: false },
            },
          ],
          foreign_keys: [],
          configurations: {},
        },
      });
    }),
    http.patch('*/tooljet-db/organizations/:organizationId/table/:tableName', () => HttpResponse.json({ result: {} })),
    http.get('*/tooljet-db/proxy/:tableId', () => HttpResponse.json([], { headers: { 'content-range': '0-0/0' } })),
    http.post('*/v2/resources/export', async ({ request }) => {
      requests.exported.push((await request.json()) as object);
      return HttpResponse.json({ tooljet_database: [] });
    })
  );
  return requests;
}

type HarnessProps = { canEditTjdb?: boolean; canEditSchema?: boolean; onCollapse?: () => void };

function Harness({ canEditTjdb = true, canEditSchema = true, onCollapse = () => {} }: HarnessProps) {
  const tablesQuery = useTablesQuery('org-1');
  const tables = tablesQuery.data ?? EMPTY_TABLES;
  const [selectedTable, setSelectedTable] = useState<Partial<TjdbTable>>({});
  const tablesLoaded = tablesQuery.isSuccess;
  const loadingState = tablesQuery.isFetching;
  const tabs = useOpenTabs({ organizationId: 'org-1', tables, selectedTable, setSelectedTable });
  useApplyTablesToTabs(tablesQuery.data, tabs.applyTables);
  const { reached: tablesLimitReached } = useTablesLimit('org-1', tablesLoaded);
  const value = {
    organizationId: 'org-1',
    canEditTjdb,
    canEditSchema,
    tables,
    selectedTable,
    setSelectedTable,
    ...tabs,
    tablesLimitReached,
    tablesLoaded,
    loadingState,
    columns: [],
    setColumns: () => {},
    foreignKeys: [],
    setForeignKeys: () => {},
    configurations: {},
    setConfigurations: () => {},
    selectedTableData: [],
    handleRefetchQuery: () => {},
  };
  return (
    <TooljetDatabaseProvider value={value as unknown as TooljetDatabaseContextValue}>
      <TablesPanel onCollapse={onCollapse} />
      <output data-testid="open-table">{selectedTable.table_name ?? ''}</output>
    </TooljetDatabaseProvider>
  );
}

const row = (name: string) => screen.getByRole('button', { name });
const openTable = () => screen.getByTestId('open-table');
const openMenuOf = async (name: string) => {
  await userEvent.click(screen.getByRole('button', { name: `${name} actions` }));
  return screen.findByRole('menu');
};

// The tabs a previous visit left in this browser.
const saveTabs = (ids: string[], activeId: string | null) =>
  window.localStorage.setItem('tjdb-open-tabs:org-1', JSON.stringify({ ids, activeId }));

beforeEach(() => {
  window.localStorage.clear();
  // Most tests start with orders open; the ones about a fresh visit clear it.
  saveTabs([ORDERS.id], ORDERS.id);
  window.URL.createObjectURL = jest.fn(() => 'blob:export');
  window.URL.revokeObjectURL = jest.fn();
  useTjdbStore.setState({ migrationsVersion: 0 });
});

describe('TablesPanel | list', () => {
  it('shows the title, the tables and their count, with the saved tab open', async () => {
    serve();
    render(<Harness />);

    expect(screen.getByRole('heading', { name: 'Database' })).toBeInTheDocument();
    await screen.findByRole('button', { name: 'orders' });
    expect(row('users')).toBeInTheDocument();
    expect(row('Invoices')).toBeInTheDocument();
    expect(screen.getByText('3')).toBeInTheDocument();
    await waitFor(() => expect(openTable()).toHaveTextContent('orders'));
  });

  it('opens the first table of the list on a first visit', async () => {
    window.localStorage.clear();
    serve();
    render(<Harness />);
    await screen.findByRole('button', { name: 'orders' });

    await waitFor(() => expect(openTable()).toHaveTextContent('orders'));
  });

  it('keeps every tab closed after a reload when the user closed them all', async () => {
    saveTabs([], null);
    serve();
    render(<Harness />);
    await screen.findByRole('button', { name: 'orders' });

    expect(openTable()).toHaveTextContent('');
  });

  it('opens the table the link names, on top of the saved tabs', async () => {
    serve();
    render(<Harness />, { route: `/workspace/database?table=${USERS.id}` });

    await waitFor(() => expect(openTable()).toHaveTextContent('users'));
  });

  it('drops a saved tab whose table no longer exists', async () => {
    saveTabs(['gone-id', USERS.id], 'gone-id');
    serve();
    render(<Harness />);

    await waitFor(() => expect(openTable()).toHaveTextContent('users'));
  });

  it('opens the table App Builder handed over, and clears the handoff', async () => {
    serve();
    window.localStorage.setItem('tableDetails', JSON.stringify(USERS));
    render(<Harness />);

    await waitFor(() => expect(openTable()).toHaveTextContent('users'));
    expect(window.localStorage.getItem('tableDetails')).toBeNull();
  });

  it('opens a table when its row is clicked', async () => {
    serve();
    render(<Harness />);
    await screen.findByRole('button', { name: 'users' });

    await userEvent.click(row('users'));

    expect(openTable()).toHaveTextContent('users');
  });

  it('filters by name ignoring case and surrounding spaces, and updates the count', async () => {
    serve();
    render(<Harness />);
    await screen.findByRole('button', { name: 'users' });

    await userEvent.type(screen.getByRole('textbox', { name: 'Search tables' }), '  INV');

    expect(row('Invoices')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'orders' })).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'users' })).not.toBeInTheDocument();
    expect(screen.getByText('1')).toBeInTheDocument();
  });

  it('says so when no table matches the search', async () => {
    serve();
    render(<Harness />);
    await screen.findByRole('button', { name: 'users' });

    await userEvent.type(screen.getByRole('textbox', { name: 'Search tables' }), 'zzz');

    expect(screen.getByText('No tables match "zzz"')).toBeInTheDocument();
  });

  it('collapses through the collapse action', async () => {
    serve();
    const onCollapse = jest.fn();
    render(<Harness onCollapse={onCollapse} />);

    await userEvent.click(screen.getByRole('button', { name: 'Collapse tables panel' }));

    expect(onCollapse).toHaveBeenCalledTimes(1);
  });
});

describe('TablesPanel | create table', () => {
  it('is enabled when the user can edit the schema', async () => {
    serve();
    render(<Harness />);

    expect(await screen.findByRole('button', { name: 'Create new table' })).toBeEnabled();
  });

  it('is disabled at the tables limit', async () => {
    serve({ tablesLimit: { current: 10, total: 10 } });
    render(<Harness />);

    await waitFor(() => expect(screen.getByRole('button', { name: 'Create new table' })).toBeDisabled());
  });

  it('explains the Development-only rule when the environment is the blocker', async () => {
    serve();
    render(<Harness canEditTjdb canEditSchema={false} />);
    const create = await screen.findByRole('button', { name: 'Create new table' });

    expect(create).toBeDisabled();
    // A disabled button swallows mouse events, so the hover target is its wrapper.
    await userEvent.hover(create.parentElement as HTMLElement);

    expect(await screen.findAllByText(SCHEMA_ENV_TOOLTIP)).not.toHaveLength(0);
  });

  it('does not show the environment tooltip when the user lacks the TJDB permission', async () => {
    serve();
    render(<Harness canEditTjdb={false} canEditSchema={false} />);
    const create = await screen.findByRole('button', { name: 'Create new table' });

    await userEvent.hover(create.parentElement as HTMLElement);
    await act(() => new Promise((resolve) => setTimeout(resolve, 300)));

    expect(screen.queryByText(SCHEMA_ENV_TOOLTIP)).not.toBeInTheDocument();
  });
});

describe('TablesPanel | row menu', () => {
  it('lists the five actions with Delete table last', async () => {
    serve();
    render(<Harness />);
    await screen.findByRole('button', { name: 'users' });

    const menu = await openMenuOf('users');

    expect(
      within(menu)
        .getAllByRole('menuitem')
        .map((item) => item.textContent)
    ).toEqual(['Edit table', 'Add new column', 'Export schema', 'Export data as CSV', 'Delete table']);
  });

  it('is available on a row that is not open, without opening that table', async () => {
    serve();
    render(<Harness />);
    await waitFor(() => expect(openTable()).toHaveTextContent('orders'));

    await openMenuOf('users');

    expect(openTable()).toHaveTextContent('orders');
  });

  it('disables the schema actions outside Development but keeps the exports', async () => {
    serve();
    render(<Harness canEditSchema={false} />);
    await screen.findByRole('button', { name: 'users' });

    const menu = await openMenuOf('users');

    expect(within(menu).getByRole('menuitem', { name: 'Edit table' })).toHaveAttribute('aria-disabled', 'true');
    expect(within(menu).getByRole('menuitem', { name: 'Add new column' })).toHaveAttribute('aria-disabled', 'true');
    expect(within(menu).getByRole('menuitem', { name: 'Delete table' })).toHaveAttribute('aria-disabled', 'true');
    expect(within(menu).getByRole('menuitem', { name: 'Export schema' })).not.toHaveAttribute('aria-disabled');
    expect(within(menu).getByRole('menuitem', { name: 'Export data as CSV' })).not.toHaveAttribute('aria-disabled');
  });

  it('exports the schema of the row it was opened on, not the open table', async () => {
    const requests = serve();
    render(<Harness />);
    await waitFor(() => expect(openTable()).toHaveTextContent('orders'));

    await openMenuOf('users');
    await userEvent.click(screen.getByRole('menuitem', { name: 'Export schema' }));

    await waitFor(() => expect(requests.exported).toHaveLength(1));
    expect(requests.exported[0]).toMatchObject({ tooljet_database: [{ table_id: 'users-id' }] });
  });

  it('loads the schema of the row it was opened on when editing', async () => {
    const requests = serve();
    render(<Harness />);
    await waitFor(() => expect(openTable()).toHaveTextContent('orders'));

    await openMenuOf('users');
    await userEvent.click(screen.getByRole('menuitem', { name: 'Edit table' }));

    await waitFor(() => expect(requests.metadata).toContain('users'));
    expect(requests.metadata).not.toContain('orders');
    expect(openTable()).toHaveTextContent('orders');
  });
});

describe('TablesPanel | edit table', () => {
  // Renames the table in the open drawer and saves it.
  const saveEdit = async () => {
    await userEvent.type(await screen.findByPlaceholderText('Enter table name'), '_2');
    await userEvent.click(screen.getByRole('button', { name: /Save changes/ }));
  };
  const FILTER = { 0: { column: 'status', operator: 'eq', value: 'open' } };

  it('forgets the saved view of the edited table, open or not, because the edit may drop the column it filters on', async () => {
    serve();
    render(<Harness />);
    await waitFor(() => expect(openTable()).toHaveTextContent('orders'));
    act(() =>
      useTjdbStore.setState({
        views: {
          [ORDERS.id]: { ...DEFAULT_VIEW, queryFilters: FILTER },
          [USERS.id]: { ...DEFAULT_VIEW, queryFilters: FILTER, pageCount: 3 },
        },
      })
    );

    await openMenuOf('users');
    await userEvent.click(screen.getByRole('menuitem', { name: 'Edit table' }));
    await saveEdit();

    await waitFor(() => expect(useTjdbStore.getState().views[USERS.id]).toBeUndefined());
    expect(useTjdbStore.getState().views[ORDERS.id]).toBeDefined();
  });

  it('puts the open table back on its first page and default view', async () => {
    serve();
    render(<Harness />);
    await waitFor(() => expect(openTable()).toHaveTextContent('orders'));
    act(() => {
      useTjdbStore.getState().actions.openTableView(ORDERS.id);
      useTjdbStore.getState().actions.setQueryFilters(FILTER);
      useTjdbStore.getState().actions.setPageCount(4);
    });

    await openMenuOf('orders');
    await userEvent.click(screen.getByRole('menuitem', { name: 'Edit table' }));
    await saveEdit();

    await waitFor(() => expect(useTjdbStore.getState().views[ORDERS.id]).toBeUndefined());
  });
});

describe('TablesPanel | delete table', () => {
  it('deletes the row it was opened on, records the migration, and keeps the open table', async () => {
    const requests = serve();
    render(<Harness />);
    await waitFor(() => expect(openTable()).toHaveTextContent('orders'));
    // Not the first table, so "keeps the open table" cannot pass by falling back to the first one.
    await userEvent.click(row('Invoices'));
    expect(openTable()).toHaveTextContent('Invoices');

    await openMenuOf('users');
    await userEvent.click(screen.getByRole('menuitem', { name: 'Delete table' }));
    await userEvent.click(await screen.findByRole('button', { name: /delete/i }));

    await waitFor(() => expect(requests.deleted).toEqual([{ name: 'users', migration: 'Drop table "users"' }]));
    await waitFor(() => expect(screen.queryByRole('button', { name: 'users' })).not.toBeInTheDocument());
    expect(openTable()).toHaveTextContent('Invoices');
    expect(useTjdbStore.getState().migrationsVersion).toBe(1);
  });

  it('moves to the neighbouring tab when the open table is the one deleted', async () => {
    saveTabs([ORDERS.id, USERS.id], ORDERS.id);
    serve();
    render(<Harness />);
    await waitFor(() => expect(openTable()).toHaveTextContent('orders'));

    await openMenuOf('orders');
    await userEvent.click(screen.getByRole('menuitem', { name: 'Delete table' }));
    await userEvent.click(await screen.findByRole('button', { name: /delete/i }));

    await waitFor(() => expect(openTable()).toHaveTextContent('users'));
  });

  it('opens the first remaining table when the only open table is the one deleted', async () => {
    serve();
    render(<Harness />);
    await waitFor(() => expect(openTable()).toHaveTextContent('orders'));

    await openMenuOf('orders');
    await userEvent.click(screen.getByRole('menuitem', { name: 'Delete table' }));
    await userEvent.click(await screen.findByRole('button', { name: /delete/i }));

    await waitFor(() => expect(screen.queryByRole('button', { name: 'orders' })).not.toBeInTheDocument());
    await waitFor(() => expect(openTable()).toHaveTextContent('users'));
  });
});

describe('TablesPanel | git sync lock', () => {
  const SYNCED_USERS: TjdbTable = { ...USERS, is_synced: true };
  const UNSYNCED_ORDERS: TjdbTable = { ...ORDERS, is_synced: false };
  const initialBranchState = useWorkspaceBranchesStore.getState();

  const lockWorkspace = (overrides: Record<string, unknown> = {}) =>
    useWorkspaceBranchesStore.setState({
      isGitSyncConfigured: true,
      isGitSyncLicensed: true,
      isMultiBranchingEnabled: true,
      currentBranch: { id: 'main', name: 'main', is_default: true },
      ...overrides,
    } as never);

  afterEach(() => useWorkspaceBranchesStore.setState(initialBranchState, true));

  it('disables create table on the default branch in multi-branch mode and says why', async () => {
    serve();
    lockWorkspace();
    render(<Harness />);
    const create = await screen.findByRole('button', { name: 'Create new table' });

    expect(create).toBeDisabled();
    await userEvent.hover(create.parentElement as HTMLElement);
    expect(await screen.findAllByText(GIT_LOCK_CREATE_REASON)).not.toHaveLength(0);
  });

  it('keeps create table enabled on a feature branch', async () => {
    serve();
    lockWorkspace({ currentBranch: { id: 'feat', name: 'feat', is_default: false } });
    render(<Harness />);

    expect(await screen.findByRole('button', { name: 'Create new table' })).toBeEnabled();
  });

  it('locks the schema actions of a synced table, explains why, and keeps its exports', async () => {
    serve({ list: [UNSYNCED_ORDERS, SYNCED_USERS] });
    lockWorkspace();
    render(<Harness />);
    await screen.findByRole('button', { name: 'users' });

    const menu = await openMenuOf('users');

    for (const name of ['Edit table', 'Add new column', 'Delete table']) {
      expect(within(menu).getByRole('menuitem', { name })).toHaveAttribute('aria-disabled', 'true');
    }
    expect(within(menu).getByRole('menuitem', { name: 'Export schema' })).not.toHaveAttribute('aria-disabled');
    await userEvent.hover(within(menu).getByRole('menuitem', { name: 'Edit table' }));
    expect(await screen.findAllByText(GIT_LOCK_EDIT_REASON)).not.toHaveLength(0);
  });

  it('leaves the schema actions of an unsynced table enabled', async () => {
    serve({ list: [UNSYNCED_ORDERS, SYNCED_USERS] });
    lockWorkspace();
    render(<Harness />);
    await screen.findByRole('button', { name: 'orders' });

    const menu = await openMenuOf('orders');

    expect(within(menu).getByRole('menuitem', { name: 'Edit table' })).not.toHaveAttribute('aria-disabled');
    expect(within(menu).getByRole('menuitem', { name: 'Delete table' })).not.toHaveAttribute('aria-disabled');
  });
});

describe('TablesPanel | delete a table git dropped', () => {
  it('names the environments that have it and uses the leftover route', async () => {
    const leftover = {
      ...USERS,
      dropped_in_git: true,
      environments: [
        { environment_id: 'dev', environment_name: 'development', has_relation: false },
        { environment_id: 'stg', environment_name: 'staging', has_relation: true },
        { environment_id: 'prd', environment_name: 'production', has_relation: true },
      ],
    };
    const requests = serve({ list: [ORDERS, leftover] });
    render(<Harness />);
    await screen.findByRole('button', { name: 'users' });

    const menu = await openMenuOf('users');
    await userEvent.click(within(menu).getByRole('menuitem', { name: 'Delete table' }));
    const dialog = await screen.findByRole('dialog');
    await waitFor(() => expect(dialog).toHaveTextContent('permanently deleted from staging and production'));
    await userEvent.click(within(dialog).getByRole('button', { name: 'Delete table' }));

    await waitFor(() => expect(requests.leftoversDeleted).toEqual([USERS.id]));
    expect(requests.deleted).toEqual([]);
  });
});

describe('TablesPanel | missing tables', () => {
  const app = (name: string) => ({ id: `${name}-id`, name, type: 'front-end' });
  const table = (id: string, isDummy: boolean, apps: string[]) => ({
    id: `local-${id}`,
    co_relation_id: id,
    name: isDummy ? id : id.replace('co-', ''),
    is_dummy: isDummy,
    used_by: apps.map(app),
  });
  const answer = () =>
    HttpResponse.json({
      result: [table('co-dummy', true, ['Billing', 'Support desk']), table('co-elsewhere', false, ['Reports'])],
    });
  const group = () => document.querySelector('[data-cy="missing-tables"]');
  const search = (text: string) => userEvent.type(screen.getByRole('textbox', { name: 'Search tables' }), text);
  const listed = () => screen.findByRole('button', { name: 'orders' });

  it('lists the tables that never arrived, with the apps using each, and offers no action', async () => {
    serve({ missing: answer });
    render(<Harness />);

    expect(await screen.findByText('Missing tables')).toBeInTheDocument();
    expect(group()).toHaveTextContent('co-dummy');
    expect(group()).toHaveTextContent('Billing, Support desk');
    // A table that is only on another branch is not one of them.
    expect(group()).not.toHaveTextContent('co-elsewhere');
    expect(group()!.querySelector('button')).toBeNull();
  });

  it.each([
    ['there are none', () => HttpResponse.json({ result: [] })],
    ['only other branches have them', () => HttpResponse.json({ result: [table('co-elsewhere', false, ['Reports'])] })],
    ['the user may not ask', () => HttpResponse.json({ message: 'Forbidden' }, { status: 403 })],
    ['the answer has not arrived', () => new Promise<Response>(() => {})],
  ])('shows no group when %s', async (_case, missing) => {
    serve({ missing });
    render(<Harness />);
    await listed();
    await act(() => new Promise((resolve) => setTimeout(resolve, 100)));

    expect(group()).toBeNull();
  });

  it('waits for the table list before showing the group', async () => {
    serve({ missing: answer });
    server.use(http.get('*/tooljet-db/organizations/:organizationId/tables', () => new Promise<Response>(() => {})));
    render(<Harness />);
    await act(() => new Promise((resolve) => setTimeout(resolve, 100)));

    expect(group()).toBeNull();
  });

  it.each(['co-DUM', 'support'])('finds a missing table by id or app name: %s', async (text) => {
    serve({ missing: answer });
    render(<Harness />);
    await screen.findByText('Missing tables');

    await search(text);

    expect(group()).toHaveTextContent('co-dummy');
    expect(screen.queryByText(/No tables match/)).not.toBeInTheDocument();
  });

  it('drops the group when the search matches none of it', async () => {
    serve({ missing: answer });
    render(<Harness />);
    await screen.findByText('Missing tables');

    await search('orders');

    expect(group()).toBeNull();
  });
});
