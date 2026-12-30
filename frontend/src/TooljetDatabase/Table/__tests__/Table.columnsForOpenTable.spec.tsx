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
const PRODUCTS = {
  id: 'table-products',
  table_name: 'products',
  environments: [{ environment_id: DEVELOPMENT.id, has_relation: true }],
};
const metadataBody = (columns: string[]) => ({
  result: {
    columns: columns.map((column_name) => ({ column_name, data_type: 'integer' })),
    foreign_keys: [],
    configurations: {},
  },
});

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
  const ui = (open: { id: string; table_name: string } = ORDERS) => (
    <TooljetDatabaseContext.Provider
      value={
        {
          organizationId: 'org-1',
          tables: [ORDERS, PRODUCTS],
          columns: ORDER_ITEMS_COLUMNS,
          selectedTable: { id: open.id, table_name: open.table_name },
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

  describe('with tables already read', () => {
    const readsByTable: Record<string, number> = {};
    beforeEach(() => {
      Object.keys(readsByTable).forEach((key) => delete readsByTable[key]);
      act(() => useTjdbStore.setState({ environments: [DEVELOPMENT], selectedEnvironment: DEVELOPMENT }));
      server.use(
        http.get('*/tooljet-db/organizations/:organizationId/table/:tableName', ({ params }) => {
          const name = String(params.tableName);
          readsByTable[name] = (readsByTable[name] ?? 0) + 1;
          return HttpResponse.json(metadataBody(['id', name === 'orders' ? 'status' : 'sku']));
        })
      );
    });

    it('shows a table opened before at once, without the skeleton, when going back to it', async () => {
      const { rerender } = render(ui(ORDERS));
      await waitFor(() => expect(screen.queryByTestId('grid-skeleton')).toBeNull());
      rerender(ui(PRODUCTS));
      await waitFor(() => expect(screen.queryByTestId('grid-skeleton')).toBeNull());
      expect(readsByTable.products).toBe(1);

      rerender(ui(ORDERS));

      // Synchronously: the cached columns are in place before anything is painted.
      expect(screen.queryByTestId('grid-skeleton')).toBeNull();
    });

    it('reads again for a new table that reuses the name of one opened before', async () => {
      const { rerender } = render(ui(ORDERS));
      await waitFor(() => expect(screen.queryByTestId('grid-skeleton')).toBeNull());
      expect(readsByTable.orders).toBe(1);

      rerender(ui({ id: 'table-orders-recreated', table_name: 'orders' }));

      expect(await screen.findByTestId('grid-skeleton')).toBeInTheDocument();
      await waitFor(() => expect(readsByTable.orders).toBe(2));
      await waitFor(() => expect(screen.queryByTestId('grid-skeleton')).toBeNull());
    });

    it('checks the saved filters and sort again for a table that comes back from the cache', async () => {
      const { rerender } = render(ui(ORDERS));
      await waitFor(() => expect(useTjdbStore.getState().viewCheckedFor).toBe('env-development|table-orders'));
      rerender(ui(PRODUCTS));
      await waitFor(() => expect(useTjdbStore.getState().viewCheckedFor).toBe('env-development|table-products'));

      rerender(ui(ORDERS));

      await waitFor(() => expect(useTjdbStore.getState().viewCheckedFor).toBe('env-development|table-orders'));
    });
  });

  it('shows an error with a way to retry when the columns cannot be read', async () => {
    act(() => useTjdbStore.setState({ environments: [DEVELOPMENT], selectedEnvironment: DEVELOPMENT }));
    let failing = true;
    server.use(
      http.get('*/tooljet-db/organizations/:organizationId/table/:tableName', () =>
        failing
          ? HttpResponse.json({ statusCode: 500, message: 'boom' }, { status: 500 })
          : HttpResponse.json(metadataBody(['id', 'status']))
      )
    );

    render(ui());

    expect(await screen.findByText('Could not load this table')).toBeInTheDocument();
    expect(screen.queryByTestId('grid-skeleton')).toBeNull();

    failing = false;
    screen.getByRole('button', { name: 'Try again' }).click();
    await waitFor(() => expect(screen.queryByText('Could not load this table')).toBeNull());
  });
});
