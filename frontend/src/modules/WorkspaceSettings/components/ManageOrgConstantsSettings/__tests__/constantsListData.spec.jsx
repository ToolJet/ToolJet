import '@/test/setupMsw';
import React from 'react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { MemoryRouter } from 'react-router-dom';
import { act, render, renderHook, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { toast } from 'react-hot-toast';
import { http, HttpResponse } from 'msw';
import { server } from '@/test/msw/server';
import ManageOrgConstantsSettings from '../ManageOrgConstantsSettings';
import { fetchEdition } from '@/modules/common/helpers/utils';
import { useLicenseStore } from '@/_stores/licenseStore';
import { useSearchStore } from '@/_stores/searchStore';
import { useConstantsList } from '../hooks/useConstantsList';
import { useConstantsMutations } from '../hooks/useConstantsMutations';
import { useConstantsListStore } from '../store/constantsListStore';

jest.mock('@/modules/common/helpers/utils', () => ({
  ...jest.requireActual('@/modules/common/helpers/utils'),
  fetchEdition: jest.fn(),
}));

const API = 'http://localhost:3000/api';
const ENVIRONMENTS = [
  { id: 'env-dev', name: 'development', is_default: false, enabled: true, priority: 1 },
  { id: 'env-prod', name: 'production', is_default: true, enabled: true, priority: 3 },
];

const item = (id, type = 'Global', extra = {}) => ({
  kind: 'constant',
  id,
  name: id.toUpperCase(),
  type,
  source: 'workspace',
  value: type === 'Global' ? `value-of-${id}` : null,
  last_modified_at: '2026-11-04T10:00:00.000Z',
  owner: { id: 'u1', name: 'Asha Rao' },
  modified_by: { id: 'u1', name: 'Asha Rao' },
  pinned: false,
  pin_position: null,
  ...extra,
});
const page = (items) => ({
  items,
  page: 1,
  page_size: 50,
  total: items.length,
  counts: { secrets: 0, globals: items.length },
});

// Hands each list request to `onList`; environments are fixed.
function mockApi(onList) {
  const requests = [];
  server.use(
    http.get(`${API}/app-environments`, () => HttpResponse.json({ environments: ENVIRONMENTS })),
    http.get(`${API}/v2/organization-constants`, ({ request }) => {
      const params = Object.fromEntries(new URL(request.url).searchParams);
      requests.push(params);
      return onList(params, requests.length);
    })
  );
  return requests;
}

const newClient = () => new QueryClient({ defaultOptions: { queries: { retry: false, staleTime: 10000 } } });

const renderPage = (route = '/?tab=Global', client = newClient()) => {
  const tree = (
    <QueryClientProvider client={client}>
      <MemoryRouter initialEntries={[route]}>
        <ManageOrgConstantsSettings />
      </MemoryRouter>
    </QueryClientProvider>
  );
  return { client, ...render(tree) };
};

beforeEach(() => {
  fetchEdition.mockReturnValue('ee');
  useLicenseStore.setState({ featureAccess: {}, featuresLoaded: true });
  sessionStorage.clear();
  localStorage.clear();
  useConstantsListStore.setState({ query: { page: 1, searchKey: '' }, rowSelection: {} });
  act(() => useSearchStore.getState().clearSearch());
});

describe('constants list data layer', () => {
  it('shows the cached rows at once when the page is opened again within the stale time', async () => {
    const requests = mockApi(() => HttpResponse.json(page([item('api_url')])));
    const first = renderPage();
    await screen.findByText('API_URL');
    first.unmount();

    renderPage('/?tab=Global', first.client);

    expect(screen.queryAllByTestId('constants-skeleton-row')).toHaveLength(0);
    expect(screen.getByText('API_URL')).toBeInTheDocument();
    await new Promise((resolve) => setTimeout(resolve, 30));
    expect(requests).toHaveLength(1);
  });

  it('keeps the rows on screen while a write refetches the list', async () => {
    let pinned = false;
    let releaseList;
    mockApi(async () => {
      if (pinned && !releaseList) await new Promise((resolve) => (releaseList = resolve));
      return HttpResponse.json(page([item('api_url', 'Global', { pinned })]));
    });
    server.use(
      http.post(`${API}/v2/organization-constants/pins`, () => {
        pinned = true;
        return new HttpResponse(null, { status: 204 });
      })
    );
    renderPage();
    await screen.findByText('API_URL');

    await userEvent.click(screen.getByRole('button', { name: 'Pin API_URL' }));

    await waitFor(() => expect(releaseList).toBeDefined());
    expect(screen.queryAllByTestId('constants-skeleton-row')).toHaveLength(0);
    expect(screen.getByText('API_URL')).toBeInTheDocument();
    releaseList();
    expect(await screen.findByRole('button', { name: 'Unpin API_URL' })).toBeInTheDocument();
  });

  it('does not show the previous tab’s rows while the next tab loads', async () => {
    let releaseSecrets;
    mockApi(async ({ type }) => {
      if (type === 'Secret') await new Promise((resolve) => (releaseSecrets = resolve));
      return HttpResponse.json(page([item(type === 'Secret' ? 'db_pass' : 'api_url', type)]));
    });
    renderPage('/?tab=Global');
    await screen.findByText('API_URL');

    await userEvent.click(screen.getByRole('tab', { name: /Secrets/ }));

    await waitFor(() => expect(releaseSecrets).toBeDefined());
    expect(screen.queryByText('API_URL')).toBeNull();
    expect(screen.getAllByTestId('constants-skeleton-row').length).toBeGreaterThan(0);
    releaseSecrets();
    expect(await screen.findByText('DB_PASS')).toBeInTheDocument();
  });

  it('keeps the rows and tells the user once when a refetch fails', async () => {
    let failing = false;
    mockApi(() =>
      failing ? HttpResponse.json({ message: 'boom' }, { status: 500 }) : HttpResponse.json(page([item('api_url')]))
    );
    const error = jest.spyOn(toast, 'error').mockImplementation(() => {});
    const { client } = renderPage();
    await screen.findByText('API_URL');

    failing = true;
    await act(() => client.invalidateQueries({ queryKey: ['constants'] }));

    await waitFor(() => expect(error).toHaveBeenCalledTimes(1));
    expect(screen.getByText('API_URL')).toBeInTheDocument();
    expect(screen.queryByText(/something went wrong|try again/i)).toBeNull();
    error.mockRestore();
  });

  it('waits for the licence, then sends exactly one list request, to Development, when it has lapsed', async () => {
    useLicenseStore.setState({ featureAccess: {}, featuresLoaded: false });
    const requests = mockApi(() => HttpResponse.json(page([item('api_url')])));
    renderPage();
    await new Promise((resolve) => setTimeout(resolve, 50));
    expect(requests).toHaveLength(0);

    act(() => useLicenseStore.setState({ featureAccess: { multiEnvironment: false }, featuresLoaded: true }));

    await screen.findByText('API_URL');
    expect(requests).toHaveLength(1);
    expect(requests[0].environment_id).toBe('env-dev');
  });
});

describe('reordering pins', () => {
  const view = {
    environmentId: 'env-prod',
    type: 'Global',
    sort: 'name_asc',
    source: ['workspace', 'env'],
    pinScope: { userId: 'u1', workspaceId: 'w1' },
  };

  it('ends on the second order when two drags are made before the first is saved', async () => {
    const pinned = (id, position) => item(id, 'Global', { pinned: true, pin_position: position });
    const rows = [pinned('a', 0), pinned('b', 1), pinned('c', 2)];
    mockApi(() => HttpResponse.json(page(rows)));
    const saves = [];
    let releaseFirst;
    server.use(
      http.put(`${API}/v2/organization-constants/pins/order`, async ({ request }) => {
        const ids = (await request.json()).constant_ids;
        saves.push(ids);
        if (saves.length === 1) await new Promise((resolve) => (releaseFirst = resolve));
        return new HttpResponse(null, { status: 204 });
      })
    );
    const client = newClient();
    const wrapper = ({ children }) => <QueryClientProvider client={client}>{children}</QueryClientProvider>;
    const { result } = renderHook(
      () => {
        const list = useConstantsList(view, { enabled: true });
        return { list, ...useConstantsMutations(view, list.queryKey) };
      },
      { wrapper }
    );
    await waitFor(() => expect(result.current.list.items).toHaveLength(3));

    let first;
    let second;
    await act(async () => {
      first = result.current.movePin('a', 2);
    });
    await act(async () => {
      second = result.current.movePin('c', 0);
    });
    // The screen follows both drags at once; only the saves wait their turn.
    expect(result.current.list.items.map((entry) => entry.id)).toEqual(['c', 'b', 'a']);
    expect(saves).toHaveLength(1);

    releaseFirst();
    await act(async () => {
      await Promise.all([first, second]);
    });

    expect(saves).toEqual([
      ['b', 'c', 'a'],
      ['c', 'b', 'a'],
    ]);
  });
});
