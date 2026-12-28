import React from 'react';
import { QueryClient, QueryClientProvider, useInfiniteQuery } from '@tanstack/react-query';
import { act, fireEvent, render, renderHook, screen, waitFor, within } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { http, HttpResponse } from 'msw';

import { authenticationService } from '@/_services/authentication.service';
import { dataSourcesInfiniteQueryOptions } from '@/_services/globalDatasource.queries';
import { useDataSourceSessionScope } from '@/_hooks/useDataSourceSessionScope';
import { useSearchStore } from '@/_stores/searchStore';
import { useWorkspaceBranchesStore } from '@/_stores/workspaceBranchesStore';
import '@/test/setupMsw';
import { server } from '@/test/msw/server';

import { useDataSourcesPage } from '../hooks/useDataSourcesPage';
import DataSourceList from '..';
import FolderChildren from '../FolderChildren';
import { recordDashboardReady } from '@/_services/frontend-metrics.service';
jest.mock('@/_services/frontend-metrics.service', () => ({ recordDashboardReady: jest.fn() }));
const waited = (mode = 'root') => [
  'data-source',
  mode,
  'waited',
  expect.any(Number),
  { fetchMs: expect.any(Number), renderMs: expect.any(Number) },
];

// The table is virtualized in the browser. Show each item with its action in jsdom as a scope probe.
jest.mock('@/pages/components/DataTable/DataTable', () => ({
  DataTable: ({ data, emptyState, footer }) => (
    <div>
      {data.map((row) => (
        <button key={row.id}>Edit {row.name}</button>
      ))}
      {emptyState}
      {footer}
    </div>
  ),
}));
jest.mock('@/_ui/WorkspaceLockedBanner', () => () => null);
jest.mock('@white-label/whiteLabelling', () => ({
  fetchAndSetWindowTitle: jest.fn(),
  pageTitles: { DATA_SOURCES: 'Data sources' },
}));
jest.mock('../components/AddFolderButton', () => () => null);
jest.mock('../components/AddNewDataSourceButton', () => () => null);
jest.mock('../Dialogs', () => () => null);

const endpoint = 'http://localhost:3000/api/v2/data-sources';
const originalSession = authenticationService.currentSessionValue;
const requests = [];
let client;

function setSession(workspace, user) {
  authenticationService.updateCurrentSession({
    ...originalSession,
    authentication_status: true,
    current_organization_id: workspace,
    current_user: { id: user },
    admin: true,
  });
}

function reply({ workspace, branch, search, page }) {
  const id = [workspace, branch, search, page].filter(Boolean).join(' ');
  return HttpResponse.json({
    items: [{ id, name: id, kind: 'data_source' }],
    page,
    page_size: 50,
    total: 150,
    counts: { pinned: 0, folders: 0, data_sources: 150 },
    folder: null,
  });
}

function serve(respond = reply) {
  server.use(
    http.get(endpoint, ({ request }) => {
      const params = new URL(request.url).searchParams;
      const record = {
        workspace: request.headers.get('tj-workspace-id'),
        branch: params.get('branch_id'),
        folder: params.get('folder_id'),
        search: params.get('search') || '',
        page: Number(params.get('page')),
      };
      requests.push(record);
      return respond(record);
    })
  );
}

beforeEach(() => {
  recordDashboardReady.mockClear();
  requests.length = 0;
  setSession('alpha', 'first-user');
  useSearchStore.getState().clearSearch();
  useWorkspaceBranchesStore.setState({ activeBranchId: 'main', isInitialized: true });
  client = new QueryClient({ defaultOptions: { queries: { retry: false, staleTime: 10_000 } } });
  serve();
});

afterEach(() => {
  client.clear();
  act(() => authenticationService.updateCurrentSession(originalSession));
});

function openList() {
  return render(
    <MemoryRouter future={{ v7_startTransition: true, v7_relativeSplatPath: true }}>
      <QueryClientProvider client={client}>
        <DataSourceList />
      </QueryClientProvider>
    </MemoryRouter>
  );
}

function goToPage(page) {
  fireEvent.click(within(screen.getByRole('navigation', { name: 'pagination' })).getByRole('link', { name: page }));
}

test('a new search starts at page one and trimmed-equivalent input keeps the same request', async () => {
  openList();
  await screen.findByRole('button', { name: 'Edit alpha main 1' });
  goToPage('3');
  await screen.findByRole('button', { name: 'Edit alpha main 3' });
  act(() => useSearchStore.getState().setDebouncedSearchQuery('  orders '));
  expect(screen.queryByRole('button', { name: 'Edit alpha main 3' })).not.toBeInTheDocument();
  await screen.findByRole('button', { name: 'Edit alpha main orders 1' });
  act(() => useSearchStore.getState().setDebouncedSearchQuery('orders'));
  expect(screen.getByRole('button', { name: 'Edit alpha main orders 1' })).toBeInTheDocument();
  expect(recordDashboardReady.mock.calls).toEqual([waited(), waited(), waited('search')]);
  expect(requests.map(({ search, page }) => [search, page])).toEqual([
    ['', 1],
    ['', 3],
    ['orders', 1],
  ]);
});

test('branch navigation hides the previous rows and a late response cannot replace the newest branch', async () => {
  let releasePreviousBranch;
  const previousBranch = new Promise((resolve) => (releasePreviousBranch = resolve));
  serve(async (record) => {
    if (record.branch === 'feature') await previousBranch;
    return reply(record);
  });
  openList();
  await screen.findByRole('button', { name: 'Edit alpha main 1' });

  try {
    act(() => useWorkspaceBranchesStore.setState({ activeBranchId: 'feature' }));
    expect(screen.queryByRole('button', { name: 'Edit alpha main 1' })).not.toBeInTheDocument();
    await waitFor(() => expect(requests.some(({ branch }) => branch === 'feature')).toBe(true));
    act(() => useWorkspaceBranchesStore.setState({ activeBranchId: 'other' }));
    await screen.findByRole('button', { name: 'Edit alpha other 1' });
  } finally {
    await act(async () => releasePreviousBranch());
  }
  expect(screen.getByRole('button', { name: 'Edit alpha other 1' })).toBeInTheDocument();
  expect(recordDashboardReady.mock.calls).toEqual([waited(), waited()]);
  expect(screen.queryByRole('button', { name: 'Edit alpha feature 1' })).not.toBeInTheDocument();
});

test('workspace and user changes each fetch their own page with the same branch ID', async () => {
  let responseNumber = 0;
  serve(({ workspace, page }) => reply({ workspace, branch: `request-${++responseNumber}`, search: '', page }));
  openList();
  await screen.findByRole('button', { name: 'Edit alpha request-1 1' });

  act(() => setSession('beta', 'first-user'));
  expect(screen.queryByRole('button', { name: 'Edit alpha request-1 1' })).not.toBeInTheDocument();
  await screen.findByRole('button', { name: 'Edit beta request-2 1' });
  act(() => setSession('beta', 'second-user'));
  expect(screen.queryByRole('button', { name: 'Edit beta request-2 1' })).not.toBeInTheDocument();
  await screen.findByRole('button', { name: 'Edit beta request-3 1' });

  expect(recordDashboardReady.mock.calls).toEqual([waited(), waited(), waited()]);
  expect(requests.map(({ workspace }) => workspace)).toEqual(['alpha', 'beta', 'beta']);
});

test('back navigation reuses a fresh equivalent page', async () => {
  openList();
  await screen.findByRole('button', { name: 'Edit alpha main 1' });
  goToPage('2');
  await screen.findByRole('button', { name: 'Edit alpha main 2' });
  goToPage('1');
  await screen.findByRole('button', { name: 'Edit alpha main 1' });

  await act(async () => client.invalidateQueries({ queryKey: ['dataSourcesV2'] }));
  expect(recordDashboardReady.mock.calls).toEqual([
    waited(),
    waited(),
    ['data-source', 'root', 'cached', expect.any(Number)],
  ]);
  expect(requests.map(({ page }) => page)).toEqual([1, 2, 1]);
});

test('folder-only requests stay distinct from expanded-folder requests and make no root request', async () => {
  const wrapper = ({ children }) => <QueryClientProvider client={client}>{children}</QueryClientProvider>;
  const params = { branchId: 'main', folderId: 'reports', pageSize: 50 };
  const normal = renderHook(() => useDataSourcesPage(params, useDataSourceSessionScope(), true).query, { wrapper });
  await waitFor(() => expect(normal.result.current.data?.page).toBe(1));

  expect(recordDashboardReady.mock.calls).toEqual([waited('folder')]);
  const expanded = renderHook(
    () => useInfiniteQuery(dataSourcesInfiniteQueryOptions(params, useDataSourceSessionScope())),
    {
      wrapper,
    }
  );
  await waitFor(() => expect(expanded.result.current.data?.pages[0].page).toBe(1));

  expect(requests.map(({ folder, page }) => [folder, page])).toEqual([
    ['reports', 1],
    ['reports', 1],
  ]);
});

test('loss of workspace authorization hides the cached page before sending another request', async () => {
  openList();
  await screen.findByRole('button', { name: 'Edit alpha main 1' });
  act(() =>
    authenticationService.updateCurrentSession({
      ...authenticationService.currentSessionValue,
      authentication_status: false,
    })
  );

  expect(screen.queryByRole('button', { name: 'Edit alpha main 1' })).not.toBeInTheDocument();
  expect(requests).toHaveLength(1);
});

test('a failed list request shows Retry and a successful empty retry shows the first-run state', async () => {
  let firstRequest = true;
  serve(({ page }) => {
    if (firstRequest) {
      firstRequest = false;
      return HttpResponse.json({ message: 'Failed' }, { status: 500 });
    }
    return HttpResponse.json({
      items: [],
      page,
      page_size: 50,
      total: 0,
      counts: { pinned: 0, folders: 0, data_sources: 0 },
      folder: null,
    });
  });
  openList();
  const retry = await screen.findByRole('button', { name: 'Retry' });
  expect(recordDashboardReady).not.toHaveBeenCalled();
  fireEvent.click(retry);
  expect(await screen.findByText('No data sources yet')).toBeInTheDocument();
  expect(recordDashboardReady.mock.calls).toEqual([waited()]);
  expect(requests.map(({ page }) => page)).toEqual([1, 1]);
});

test('an inline folder reports a wait on successful expansion and a cache hit on reopening', async () => {
  serve(() => HttpResponse.json({ items: [], total: 0, page: 1, page_size: 20 }));
  const folder = (
    <FolderChildren
      folder={{ id: 'reports', name: 'Reports' }}
      scope={{ workspaceId: 'alpha', userId: 'first-user', authorization: 1 }}
    />
  );
  const wrapper = ({ children }) => <QueryClientProvider client={client}>{children}</QueryClientProvider>;
  const view = render(folder, { wrapper });
  await waitFor(() => expect(recordDashboardReady.mock.calls).toEqual([waited('inline-folder')]));
  view.unmount();
  render(folder, { wrapper });
  expect(recordDashboardReady.mock.calls).toEqual([
    waited('inline-folder'),
    ['data-source', 'inline-folder', 'cached', expect.any(Number)],
  ]);
  expect(requests.map(({ folder }) => folder)).toEqual(['reports']);
});

test.each([
  ['root', 'main'],
  ['root', 'new'],
  ['inline-folder', 'main'],
  ['inline-folder', 'new'],
])('%s recovery times the new fetch even when React Query shares rows (branch label %s)', async (mode, label) => {
  const clock = jest.spyOn(performance, 'now').mockReturnValue(10);
  const mount = () =>
    mode === 'root'
      ? openList()
      : render(
          <QueryClientProvider client={client}>
            <FolderChildren
              folder={{ id: 'reports', name: 'Reports' }}
              scope={{ workspaceId: 'alpha', userId: 'first-user', authorization: 1 }}
            />
          </QueryClientProvider>
        );
  const respond = (record, branch) =>
    HttpResponse.json({
      items: [{ id: branch, name: branch, kind: 'data_source' }],
      page: record.page,
      page_size: 50,
      total: 1,
      counts: { pinned: 0, folders: 0, data_sources: 1 },
      folder: null,
    });
  try {
    serve((record) => respond(record, 'main'));
    const view = mount();
    await waitFor(() => expect(recordDashboardReady).toHaveBeenCalledTimes(1));
    const [query] = client.getQueryCache().findAll({ queryKey: ['dataSourcesV2'] });
    const original = query.state.data;
    serve(() => HttpResponse.json({ message: 'failed' }, { status: 500 }));
    await act(async () => client.invalidateQueries({ queryKey: ['dataSourcesV2'] }));
    expect(query.state.status).toBe('error');
    view.unmount();
    recordDashboardReady.mockClear();
    clock.mockReturnValue(200);
    serve((record) => {
      clock.mockReturnValue(225);
      return respond(record, label);
    });
    mount();
    await waitFor(() => expect(recordDashboardReady).toHaveBeenCalledTimes(1));
    expect(requests).toHaveLength(3);
    if (label === 'main') expect(query.state.data).toBe(original);
    expect(recordDashboardReady.mock.calls[0]).toEqual([
      'data-source',
      mode,
      'waited',
      25,
      { fetchMs: 25, renderMs: 0 },
    ]);
  } finally {
    clock.mockRestore();
  }
});
