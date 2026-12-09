// A panel action loads the schema of its row's table through the metadata cache: a table read lately is not read again.
import '@/test/setupMsw';
import React from 'react';
import { http, HttpResponse } from 'msw';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { server } from '@/test/msw/server';
import { renderHook, waitFor } from '@testing-library/react';
import { metadataKey } from '@/TooljetDatabase/metadata/useTableMetadata';
import { useTableSchema } from '../useTableSchema';

const ORDERS = { id: 'orders-id', table_name: 'orders' };
const CACHED = {
  rawColumns: [],
  columns: [{ Header: 'id', accessor: 'id' }],
  foreignKeys: [],
  configurations: {},
};

function serve() {
  const calls = { metadata: 0, rows: 0 };
  server.use(
    http.get('*/tooljet-db/organizations/:organizationId/table/:tableName', () => {
      calls.metadata += 1;
      return HttpResponse.json({
        result: { columns: [{ column_name: 'total', data_type: 'integer' }], foreign_keys: [], configurations: {} },
      });
    }),
    http.get('*/tooljet-db/proxy/:tableId', () => {
      calls.rows += 1;
      return HttpResponse.json([], { headers: { 'content-range': '0-0/0' } });
    })
  );
  return calls;
}

function setup(queryClient: QueryClient) {
  return renderHook(() => useTableSchema(ORDERS, 'org-1'), {
    wrapper: ({ children }) => <QueryClientProvider client={queryClient}>{children}</QueryClientProvider>,
  });
}

describe('useTableSchema', () => {
  it('uses the cached metadata of the table and reads only whether it has rows', async () => {
    const calls = serve();
    const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false, staleTime: 10_000 } } });
    queryClient.setQueryData(metadataKey(null, ORDERS.id), CACHED);

    const { result } = setup(queryClient);

    await waitFor(() => expect(result.current.status).toBe('ready'));
    expect(result.current.columns).toEqual(CACHED.columns);
    expect(calls.metadata).toBe(0);
    expect(calls.rows).toBe(1);
  });

  it('reads the metadata once when it is not cached, and leaves it in the cache', async () => {
    const calls = serve();
    const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false, staleTime: 10_000 } } });

    const { result } = setup(queryClient);

    await waitFor(() => expect(result.current.status).toBe('ready'));
    expect(result.current.columns.map((column) => column.Header)).toEqual(['total']);
    expect(calls.metadata).toBe(1);
    expect(queryClient.getQueryData(metadataKey(null, ORDERS.id))).toBeDefined();
  });
});
