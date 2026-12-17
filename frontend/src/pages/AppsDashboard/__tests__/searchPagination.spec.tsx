import React from 'react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { act, renderHook, waitFor } from '@testing-library/react';
import { http, HttpResponse } from 'msw';
import '@/test/setupMsw';
import { server } from '@/test/msw/server';
import { useAppsStore } from '@/_stores/appsStore';
import { useSearchStore } from '@/_stores/searchStore';
import { useWorkspaceBranchesStore } from '@/_stores/workspaceBranchesStore';
import { useResetDashboardPagination, useRootAppsQuery } from '../hooks/useRootAppsQuery';
import { useRootAppsInfiniteQuery } from '../MobileView/hooks/useRootAppsInfiniteQuery';
import type { TAppType } from '../helper';

const requests: URLSearchParams[] = [];
beforeEach(() => {
  requests.length = 0;
  useAppsStore.setState(useAppsStore.getInitialState());
  useSearchStore.getState().clearSearch();
  useWorkspaceBranchesStore.setState({ activeBranchId: 'main' });
  server.use(
    http.get('http://localhost:3000/api/v2/apps', ({ request }) => {
      const params = new URL(request.url).searchParams;
      requests.push(params);
      return HttpResponse.json({
        page: Number(params.get('page')),
        page_size: 50,
        total: 150,
        items: [{ kind: 'app', id: params.get('branch_id') ?? 'mobile' }],
      });
    })
  );
});
afterEach(() => {
  useWorkspaceBranchesStore.setState(useWorkspaceBranchesStore.getInitialState());
  useSearchStore.getState().clearSearch();
  useAppsStore.setState(useAppsStore.getInitialState());
});

function wrapper() {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false, staleTime: 10000 } } });
  return function Provider({ children }: React.PropsWithChildren) {
    return <QueryClientProvider client={client}>{children}</QueryClientProvider>;
  };
}

function setup(appType: TAppType = 'front-end') {
  return renderHook(
    () => {
      useResetDashboardPagination(appType);
      return useRootAppsQuery(appType);
    },
    { wrapper: wrapper() }
  );
}

test('a new term from page three only fetches page one and equivalent whitespace keeps selection', async () => {
  const { result } = setup();
  await waitFor(() => expect(result.current.data?.page).toBe(1));
  act(() => useAppsStore.getState().setCurrentPage(3));
  expect(result.current.isPlaceholderData).toBe(true);
  await waitFor(() => expect(result.current.data?.page).toBe(3));
  act(() => useSearchStore.getState().setDebouncedSearchQuery('reports'));
  await waitFor(() => expect(result.current.data?.page).toBe(1));
  act(() => useAppsStore.setState({ rowSelection: { 'app:main': true }, expanded: { 'folder:a': true } }));
  act(() => useSearchStore.getState().setDebouncedSearchQuery(' reports '));
  expect(result.current.isFetching).toBe(false);
  expect(useAppsStore.getState().rowSelection).toEqual({ 'app:main': true });
  expect(useAppsStore.getState().expanded).toEqual({ 'folder:a': true });
  expect(requests.map((p) => [p.get('search') || '', p.get('page')])).toEqual([
    ['', '1'],
    ['', '3'],
    ['reports', '1'],
  ]);
});

test.each(['front-end', 'module', 'workflow'] as const)(
  'changing branch hides old %s rows and resets page and selection',
  async (appType) => {
    const { result } = setup(appType);
    await waitFor(() => expect(result.current.data?.items[0].id).toBe('main'));
    act(() => useAppsStore.getState().setCurrentPage(3));
    await waitFor(() => expect(result.current.data?.page).toBe(3));
    act(() => useAppsStore.setState({ rowSelection: { 'app:main': true }, expanded: { 'folder:a': true } }));
    act(() => useWorkspaceBranchesStore.setState({ activeBranchId: 'feature' }));
    expect(result.current.data).toBeUndefined();
    expect(useAppsStore.getState().rowSelection).toEqual({});
    expect(useAppsStore.getState().expanded).toEqual({});
    await waitFor(() => expect(result.current.data?.items[0].id).toBe('feature'));
    expect(requests.map((p) => [p.get('branch_id'), p.get('page')])).toEqual([
      ['main', '1'],
      ['main', '3'],
      ['feature', '1'],
    ]);
  }
);

test('mobile search trims only the edges and reuses the same infinite query', async () => {
  useSearchStore.getState().setDebouncedSearchQuery(' sales  report ');
  const { result } = renderHook(() => useRootAppsInfiniteQuery('front-end'), { wrapper: wrapper() });
  await waitFor(() => expect(result.current.isSuccess).toBe(true));
  act(() => useSearchStore.getState().setDebouncedSearchQuery('sales  report'));
  expect(result.current.isFetching).toBe(false);
  expect(requests.map((p) => p.get('search'))).toEqual(['sales  report']);
});
