import React from 'react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { act, renderHook, waitFor } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { useDashboardView } from '../hooks/useDashboardView';
import { useFolderView } from '../useFolderView';

let mockReady = false;
let mockPage = 1;
const mockFetch = jest.fn(async (_context: { queryKey: unknown[] }) => ({ items: [], folder: { name: 'Reports' } }));

jest.mock('@/_hooks/useIsBranchReady', () => ({ useIsBranchReady: () => mockReady }));
jest.mock('@/_stores/appsStore', () => ({ useAppsStore: () => mockPage }));
jest.mock('@/_stores/workspaceBranchesStore', () => ({ useWorkspaceBranchesStore: () => 'branch' }));
jest.mock('@/_stores/searchStore', () => ({ useSearchStore: () => '' }));
jest.mock('../helper', () => ({ FOLDER_PAGE_SIZE: 20, ROOT_PAGE_SIZE: 50 }));
jest.mock('@/_services/hooks/appsServiceHooks', () => ({
  appsV2QueryOptions: (params: unknown) => ({ queryKey: ['appsV2', params], queryFn: mockFetch }),
}));

test('a folder deep link waits for its branch and reuses fresh pages on back navigation', async () => {
  mockReady = false;
  mockPage = 1;
  mockFetch.mockClear();
  const client = new QueryClient({ defaultOptions: { queries: { staleTime: 10000, retry: false } } });
  const { result, rerender } = renderHook(() => useFolderView('reports', 'front-end'), {
    wrapper: ({ children }) => <QueryClientProvider client={client}>{children}</QueryClientProvider>,
  });
  expect(result.current.status).toBe('loading');
  expect(mockFetch).not.toHaveBeenCalled();
  mockReady = true;
  rerender();
  await waitFor(() => expect(result.current.status).toBe('success'));
  mockPage = 2;
  rerender();
  await waitFor(() => expect(result.current.status).toBe('success'));
  mockPage = 1;
  rerender();
  expect(result.current.folderName).toBe('Reports');
  expect(mockFetch).toHaveBeenCalledTimes(2);
});

test('folder pagination skips the hidden root and switching to list fetches it', async () => {
  mockReady = true;
  mockPage = 1;
  mockFetch.mockClear();
  localStorage.setItem('tj-dashboard-view-front-end', 'grid');
  const client = new QueryClient({ defaultOptions: { queries: { staleTime: 10000 } } });
  const { result, rerender } = renderHook(() => useDashboardView('front-end', false), {
    wrapper: ({ children }) => (
      <MemoryRouter initialEntries={['/?folder=reports']}>
        <QueryClientProvider client={client}>{children}</QueryClientProvider>
      </MemoryRouter>
    ),
  });
  localStorage.removeItem('tj-dashboard-view-front-end');
  mockPage = 2;
  rerender();
  expect(result.current.rootEmpty).toBe(false);
  expect(mockFetch).not.toHaveBeenCalled();
  act(() => result.current.view.handleChangeView('list'));
  expect(mockFetch).toHaveBeenCalledTimes(1);
  expect(mockFetch.mock.calls[0][0].queryKey[1]).toMatchObject({ pageNo: 2, pageSize: 50 });
  localStorage.removeItem('tj-dashboard-view-front-end');
});
