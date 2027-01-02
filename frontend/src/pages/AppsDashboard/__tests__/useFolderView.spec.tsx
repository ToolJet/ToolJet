import React from 'react';
import { MemoryRouter } from 'react-router-dom';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { act, renderHook, waitFor } from '@testing-library/react';
import { http, HttpResponse } from 'msw';
import '@/test/setupMsw';
import { server } from '@/test/msw/server';
import { useAppsStore } from '@/_stores/appsStore';
import { useWorkspaceBranchesStore } from '@/_stores/workspaceBranchesStore';
import { useDashboardView } from '../hooks/useDashboardView';
import { useResetDashboardPagination } from '../hooks/useRootAppsQuery';
import * as metrics from '@/_services/frontend-metrics.service';
import { useFolderView } from '../useFolderView';

const requests: URLSearchParams[] = [];
const viewKey = 'tj-dashboard-view-front-end';
function setup() {
  const client = new QueryClient({ defaultOptions: { queries: { staleTime: 10000, retry: false } } });
  localStorage.setItem(viewKey, 'grid');
  server.use(
    http.get('http://localhost:3000/api/v2/apps', ({ request }) => {
      const params = new URL(request.url).searchParams;
      requests.push(params);
      const folder = params.get('folder_id');
      const page = Number(params.get('page'));
      return HttpResponse.json({
        page,
        page_size: folder ? 20 : 50,
        total: folder ? 21 : 1,
        items: folder ? [{ kind: 'app', id: 'child' }] : page === 1 ? [{ kind: 'folder', id: 'reports' }] : [],
        folder: folder ? { id: folder, name: 'Reports' } : null,
      });
    })
  );
  const wrapper = ({ children }: React.PropsWithChildren) => (
    <MemoryRouter initialEntries={['/?folder=reports']}>
      <QueryClientProvider client={client}>{children}</QueryClientProvider>
    </MemoryRouter>
  );
  const shell = renderHook(
    () => {
      useResetDashboardPagination('front-end');
      return useDashboardView('front-end', false);
    },
    { wrapper }
  );
  const folder = renderHook(() => useFolderView('reports', 'front-end'), { wrapper });
  return { shell, folder, client };
}
afterEach(() => {
  jest.restoreAllMocks();
  requests.length = 0;
  window.history.replaceState({}, '', '/');
  localStorage.removeItem(viewKey);
  useWorkspaceBranchesStore.setState(useWorkspaceBranchesStore.getInitialState());
  useAppsStore.setState(useAppsStore.getInitialState());
});

test('a folder deep link waits for its branch and reuses fresh pages on back navigation', async () => {
  const record = jest.spyOn(metrics, 'recordDashboardReady').mockImplementation(() => {});
  window.history.replaceState({}, '', '/?folder=reports&branch=feature');
  useWorkspaceBranchesStore.setState({ isInitialized: false, activeBranchId: null });
  const { folder, client } = setup();
  expect(folder.result.current.status).toBe('loading');
  expect(client.isFetching()).toBe(0);
  act(() => useWorkspaceBranchesStore.setState({ isInitialized: true, activeBranchId: 'feature' }));
  await waitFor(() => expect(folder.result.current.meta?.page).toBe(1));
  act(() => useAppsStore.getState().setCurrentPage(2));
  await waitFor(() => expect(folder.result.current.meta?.page).toBe(2));
  act(() => useAppsStore.getState().setCurrentPage(1));
  expect(folder.result.current.folderName).toBe('Reports');
  expect(record.mock.calls.map(([resource, mode, source]) => [resource, mode, source])).toEqual([
    ['front-end', 'folder', 'waited'],
    ['front-end', 'folder', 'waited'],
    ['front-end', 'folder', 'cached'],
  ]);
  expect(client.isFetching()).toBe(0);
  expect(requests.map((p) => [p.get('branch_id'), p.get('page')])).toEqual([
    ['feature', '1'],
    ['feature', '2'],
  ]);
});

test('folder pagination skips hidden root reads and switching to list starts on the first root page', async () => {
  const { shell, folder, client } = setup();
  await waitFor(() => expect(folder.result.current.meta?.page).toBe(1));
  act(() => useAppsStore.getState().setCurrentPage(2));
  await waitFor(() => expect(folder.result.current.meta?.page).toBe(2));
  folder.unmount();
  act(() => shell.result.current.view.handleChangeView('list'));
  await waitFor(() => expect(client.isFetching()).toBe(0));
  expect(requests.map((p) => [p.get('folder_id') || 'root', p.get('page')])).toEqual([
    ['reports', '1'],
    ['reports', '2'],
    ['root', '1'],
  ]);
  expect(useAppsStore.getState().currentPage).toBe(1);
});

test('switching a folder to another branch hides its previous contents until the new page loads', async () => {
  useWorkspaceBranchesStore.setState({ activeBranchId: 'main' });
  const { folder } = setup();
  await waitFor(() => expect(folder.result.current.folderName).toBe('Reports'));
  act(() => useWorkspaceBranchesStore.setState({ activeBranchId: 'feature' }));
  expect(folder.result.current.status).toBe('loading');
  expect(folder.result.current.apps).toEqual([]);
  expect(folder.result.current.folderName).toBeUndefined();
  await waitFor(() => expect(folder.result.current.status).toBe('success'));
  expect(requests.map((p) => p.get('branch_id'))).toEqual(['main', 'feature']);
});

test('the git status tag is re-read when the open folder or the root list loads', async () => {
  const refreshUncommittedStatus = jest.fn();
  const { actions } = useWorkspaceBranchesStore.getState();
  useWorkspaceBranchesStore.setState({ actions: { ...actions, refreshUncommittedStatus } });
  const { shell, folder } = setup();
  await waitFor(() => expect(folder.result.current.status).toBe('success'));
  expect(refreshUncommittedStatus).toHaveBeenCalledTimes(1);
  folder.unmount();
  act(() => shell.result.current.view.handleChangeView('list'));
  await waitFor(() => expect(refreshUncommittedStatus).toHaveBeenCalledTimes(2));
});
