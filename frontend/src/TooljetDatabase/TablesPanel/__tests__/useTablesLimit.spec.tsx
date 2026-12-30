// The tables quota is read once, and again only when a create or a delete invalidates it: not on a new `tables` array.
import '@/test/setupMsw';
import React from 'react';
import { http, HttpResponse } from 'msw';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { server } from '@/test/msw/server';
import { act, renderHook, waitFor } from '@testing-library/react';
import { useTablesLimit } from '../useTablesLimit';
import { tablesLimitKey } from '../tablesQuery';

function serve(tablesCount = { current: 1, total: 10 }) {
  const calls = { count: 0 };
  server.use(
    http.get('*/tooljet-db/tables/limits/:organizationId', () => {
      calls.count += 1;
      return HttpResponse.json({ tablesCount });
    })
  );
  return calls;
}

function setup(hook: () => ReturnType<typeof useTablesLimit>) {
  const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  const wrapper = ({ children }: { children: React.ReactNode }) => (
    <QueryClientProvider client={queryClient}>{children}</QueryClientProvider>
  );
  return { queryClient, ...renderHook(hook, { wrapper }) };
}

describe('useTablesLimit', () => {
  it('asks nothing until it is enabled', async () => {
    const calls = serve();
    const { rerender } = renderHook(({ enabled }) => useTablesLimit('org-1', enabled), {
      initialProps: { enabled: false },
      wrapper: ({ children }: { children: React.ReactNode }) => (
        <QueryClientProvider client={new QueryClient()}>{children}</QueryClientProvider>
      ),
    });

    expect(calls.count).toBe(0);
    rerender({ enabled: true });

    await waitFor(() => expect(calls.count).toBe(1));
  });

  it('asks again only when its key is invalidated', async () => {
    const calls = serve();
    const { queryClient, rerender } = setup(() => useTablesLimit('org-1'));
    await waitFor(() => expect(calls.count).toBe(1));

    rerender();
    rerender();
    expect(calls.count).toBe(1);

    await act(() => queryClient.invalidateQueries({ queryKey: tablesLimitKey('org-1') }));
    await waitFor(() => expect(calls.count).toBe(2));
  });

  it('reports the limit as reached only when every table is used', async () => {
    serve({ current: 10, total: 10 });
    const { result } = setup(() => useTablesLimit('org-1'));

    await waitFor(() => expect(result.current.reached).toBe(true));
  });
});
