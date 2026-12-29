// The tables list and a table's migrations live in the query cache: one read serves every reader, a return inside the
// staleTime paints from the cache without a request, and writes patch or invalidate instead of reading by hand.
import '@/test/setupMsw';
import React from 'react';
import { http, HttpResponse } from 'msw';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { server } from '@/test/msw/server';
import { act, renderHook, waitFor } from '@testing-library/react';
import {
  patchCachedTables,
  refreshAfterPull,
  tablesKey,
  tablesLimitKey,
  useMissingTablesQuery,
  useRefreshTables,
  useTablesQuery,
} from '../tablesQuery';
import { useTableMigrationsQuery } from '../../HeaderEnvironment/tableMigrationsQuery';

const ORDERS = { id: 'orders-id', table_name: 'orders' };
const USERS = { id: 'users-id', table_name: 'users' };

function serve() {
  const calls = { tables: 0, limit: 0, migrations: 0 };
  server.use(
    http.get('*/tooljet-db/organizations/:organizationId/tables', () => {
      calls.tables += 1;
      return HttpResponse.json({ result: [ORDERS, USERS] });
    }),
    http.get('*/tooljet-db/tables/limits/:organizationId', () => {
      calls.limit += 1;
      return HttpResponse.json({ tablesCount: { current: 2, total: 10 } });
    }),
    http.get('*/tooljet-db/organizations/:organizationId/table/:tableId/migrations', () => {
      calls.migrations += 1;
      return HttpResponse.json({ result: { migrations: [], environments: [] } });
    })
  );
  return calls;
}

const newClient = () => new QueryClient({ defaultOptions: { queries: { retry: false, staleTime: 10_000 } } });
const wrapperFor = (queryClient: QueryClient) =>
  function Wrapper({ children }: { children: React.ReactNode }) {
    return <QueryClientProvider client={queryClient}>{children}</QueryClientProvider>;
  };

describe('tables list', () => {
  it('is read once for every reader, and not again when the page is opened again within the staleTime', async () => {
    const calls = serve();
    const queryClient = newClient();
    const first = renderHook(() => useTablesQuery('org-1'), { wrapper: wrapperFor(queryClient) });
    renderHook(() => useTablesQuery('org-1'), { wrapper: wrapperFor(queryClient) });
    await waitFor(() => expect(first.result.current.data).toHaveLength(2));
    first.unmount();

    const returned = renderHook(() => useTablesQuery('org-1'), { wrapper: wrapperFor(queryClient) });

    expect(returned.result.current.data).toHaveLength(2);
    expect(returned.result.current.isFetching).toBe(false);
    expect(calls.tables).toBe(1);
  });

  it('shows a rename from the cache, without a read', async () => {
    const calls = serve();
    const queryClient = newClient();
    const { result } = renderHook(() => useTablesQuery('org-1'), { wrapper: wrapperFor(queryClient) });
    await waitFor(() => expect(result.current.data).toHaveLength(2));

    act(() => {
      patchCachedTables(queryClient, { organizationId: 'org-1', branchId: null }, (list) =>
        list.map((table) => (table.id === ORDERS.id ? { ...table, table_name: 'sales' } : table))
      );
    });

    await waitFor(() => expect(result.current.data?.[0].table_name).toBe('sales'));
    expect(calls.tables).toBe(1);
  });

  it('writes nothing for a change that started on another branch', () => {
    const queryClient = newClient();
    queryClient.setQueryData(tablesKey('org-1'), [ORDERS]);

    patchCachedTables(queryClient, { organizationId: 'org-1', branchId: 'branch-before' }, () => []);

    expect(queryClient.getQueryData(tablesKey('org-1'))).toHaveLength(1);
  });

  it('reads the list again after a refresh, and the quota only when asked', async () => {
    const calls = serve();
    const queryClient = newClient();
    const { result } = renderHook(() => ({ tables: useTablesQuery('org-1'), refresh: useRefreshTables('org-1') }), {
      wrapper: wrapperFor(queryClient),
    });
    queryClient.setQueryData(tablesLimitKey('org-1'), { current: 2, total: 10 });
    await waitFor(() => expect(calls.tables).toBe(1));

    await act(() => result.current.refresh());
    expect(calls.tables).toBe(2);
    expect(queryClient.getQueryState(tablesLimitKey('org-1'))?.isInvalidated).toBe(false);

    await act(() => result.current.refresh({ limit: true }));
    expect(queryClient.getQueryState(tablesLimitKey('org-1'))?.isInvalidated).toBe(true);
    expect(queryClient.getQueryData(tablesKey('org-1'))).toHaveLength(2);
  });
});

describe('missing tables', () => {
  it('are read again after a pull', async () => {
    serve();
    let reads = 0;
    server.use(
      http.get('*/tooljet-db/organizations/:organizationId/tables/missing', () => {
        reads += 1;
        return HttpResponse.json({ result: [] });
      })
    );
    const queryClient = newClient();
    renderHook(() => useMissingTablesQuery('org-1'), { wrapper: wrapperFor(queryClient) });
    await waitFor(() => expect(reads).toBe(1));

    await act(() => refreshAfterPull(queryClient, 'org-1'));

    await waitFor(() => expect(reads).toBe(2));
  });
});

describe('table migrations', () => {
  it('are read once for the header and the export modal together', async () => {
    const calls = serve();
    const queryClient = newClient();
    const header = renderHook(() => useTableMigrationsQuery('org-1', ORDERS.id), { wrapper: wrapperFor(queryClient) });
    renderHook(() => useTableMigrationsQuery('org-1', ORDERS.id, { enabled: true }), {
      wrapper: wrapperFor(queryClient),
    });

    await waitFor(() => expect(header.result.current.data).toEqual({ migrations: [], environments: [] }));
    expect(calls.migrations).toBe(1);
  });
});
