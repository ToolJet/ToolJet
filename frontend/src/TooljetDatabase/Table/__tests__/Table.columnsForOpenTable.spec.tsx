import '@/test/setupMsw';
import React from 'react';
import { http, HttpResponse } from 'msw';
import { server } from '@/test/msw/server';
import { act, cleanup, render, screen, waitFor } from '@/test/test-utils';
import { TooljetDatabaseContext } from '../../context';
import { useTjdbStore } from '../../_stores/tjdbStore';
import Table from '..';

// jsdom has no layout, so focus-trap finds no tabbable node and throws. External adapter, not product logic.
jest.mock(
  'focus-trap-react',
  () =>
    ({ children }: { children: React.ReactNode }) =>
      children
);

const DEVELOPMENT = { id: 'env-development', name: 'development', priority: 1 };
const ORDER_ITEMS_COLUMNS = [
  {
    Header: 'id',
    accessor: 'id',
    dataType: 'serial',
    constraints_type: { is_primary_key: true, is_not_null: true, is_unique: true },
  },
  { Header: 'quantity', accessor: 'quantity', dataType: 'integer', constraints_type: { is_not_null: false } },
];
const ORDERS = {
  id: 'table-orders',
  table_name: 'orders',
  environments: [{ environment_id: DEVELOPMENT.id, has_relation: true }],
};

// jsdom has no layout, so the virtualizer sees a 0px viewport and mounts no rows.
beforeAll(() => {
  jest.spyOn(HTMLElement.prototype, 'getBoundingClientRect').mockReturnValue({
    width: 1000,
    height: 600,
    top: 0,
    left: 0,
    right: 1000,
    bottom: 600,
    x: 0,
    y: 0,
    toJSON: () => ({}),
  });
  jest.spyOn(HTMLElement.prototype, 'offsetWidth', 'get').mockReturnValue(1000);
  jest.spyOn(HTMLElement.prototype, 'offsetHeight', 'get').mockReturnValue(600);
});

afterAll(() => jest.restoreAllMocks());

describe('Table | columns of the open table', () => {
  afterEach(cleanup);

  afterEach(() => {
    act(() => useTjdbStore.setState({ environments: [], selectedEnvironment: null }));
  });

  // The page still holds the previously open table's columns, and the new table's rows are already cached.
  const ui = () => (
    <TooljetDatabaseContext.Provider
      value={
        {
          organizationId: 'org-1',
          tables: [ORDERS],
          columns: ORDER_ITEMS_COLUMNS,
          selectedTable: { id: ORDERS.id, table_name: ORDERS.table_name },
          selectedTableData: [{ id: 1, status: 'paid' }],
          totalRecords: 1,
          setColumns: () => {},
          setConfigurations: () => {},
          setForeignKeys: () => {},
          foreignKeys: [],
          configurations: {},
          getConfigurationProperty: (_header: string, _property: string, fallback: unknown) => fallback,
          handleRefetchQuery: () => {},
          rowsLoading: false,
          canEditTjdb: true,
          canEditSchema: false,
        } as unknown as React.ContextType<typeof TooljetDatabaseContext>
      }
    >
      <Table />
    </TooljetDatabaseContext.Provider>
  );

  it('shows the skeleton, not rows against the previous table’s columns, until its columns have loaded', async () => {
    act(() => useTjdbStore.setState({ environments: [DEVELOPMENT], selectedEnvironment: DEVELOPMENT }));
    let releaseMetadata: () => void = () => {};
    const metadataGate = new Promise<void>((resolve) => (releaseMetadata = resolve));
    server.use(
      http.get('*/tooljet-db/organizations/:organizationId/table/:tableName', async () => {
        await metadataGate;
        return HttpResponse.json({ result: { columns: [], foreign_keys: [], configurations: {} } });
      })
    );

    render(ui());

    expect(await screen.findByTestId('grid-skeleton')).toBeInTheDocument();
    expect(screen.queryByText('NULL')).toBeNull();

    releaseMetadata();
    await waitFor(() => expect(screen.queryByTestId('grid-skeleton')).toBeNull());
  });
});
