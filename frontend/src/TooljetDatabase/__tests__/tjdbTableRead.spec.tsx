// Opening a table through the real page: the reads it makes, and what the user is shown when a read fails.
import '@/test/setupMsw';
import React from 'react';
import { http, HttpResponse } from 'msw';
import { Outlet, Route, Routes } from 'react-router-dom';
import { toast } from 'react-hot-toast';
import { server } from '@/test/msw/server';
import { render, screen, waitFor, act } from '@/test/test-utils';
import TooljetDatabase from '@/TooljetDatabase';
import { BreadCrumbContext } from '@/App/BreadCrumbContext';
import { useTjdbStore } from '@/TooljetDatabase/_stores/tjdbStore';
import { authenticationService } from '@/_services/authentication.service';
import ReactQueryClientProvider from '@/App/ReactQueryClientProvider';
import { useWorkspaceBranchesStore } from '@/_stores/workspaceBranchesStore';
import { setActiveBranch } from '@/_helpers/active-branch';
import { useLicenseStore } from '@/_stores/licenseStore';

// jsdom has no layout, so focus-trap finds no tabbable node and throws. External adapter, not product logic.
jest.mock(
  'focus-trap-react',
  () =>
    ({ children }: { children: React.ReactNode }) =>
      children
);

const ORG_ID = 'org-1';
const DEVELOPMENT = { id: 'env-development', name: 'development', priority: 1, enabled: true };
const EMPTY_PAGE = { 'content-range': '*/0' };

// Serves the page chrome and one table; `rows` decides how the table's row read answers.
function serveTable(rows: () => Response | Promise<Response>) {
  const requests: string[] = [];
  server.use(
    // Sidebar chrome (workspace switcher, branding) that the page mounts around the table.
    http.get('*/license/organizations/limits', () => HttpResponse.json({})),
    http.get('*/organizations', () => HttpResponse.json({ organizations: [] })),
    http.get('*/white-labelling', () => HttpResponse.json({})),
    http.get('*/app-environments', () => HttpResponse.json({ environments: [DEVELOPMENT] })),
    http.get('*/tooljet-db/tables/limits/:org', () => HttpResponse.json({})),
    http.get('*/tooljet-db/rows/limits/:org', () => HttpResponse.json({})),
    http.get('*/tooljet-db/organizations/:org/tables', () =>
      HttpResponse.json({
        result: [
          {
            id: 'table-1',
            table_name: 'orders',
            environments: [{ environment_id: DEVELOPMENT.id, has_relation: true }],
          },
        ],
      })
    ),
    http.get('*/tooljet-db/organizations/:org/table/:tableId/migrations', () =>
      HttpResponse.json({ result: { migrations: [], environments: [] } })
    ),
    http.get('*/tooljet-db/organizations/:org/table/:tableName', ({ request }) => {
      requests.push(new URL(request.url).pathname);
      return HttpResponse.json({ result: { columns: [], foreign_keys: [], configurations: {} } });
    }),
    http.get('*/tooljet-db/proxy/:tableId', ({ request }) => {
      requests.push(new URL(request.url).pathname);
      return rows();
    })
  );
  return requests;
}

const pageRoutes = () => (
  <Routes>
    <Route
      element={
        <Outlet
          context={{ collapseSidebar: false, setCollapseSidebar: () => {}, setEnableCollapsibleSidebar: () => {} }}
        />
      }
    >
      <Route
        path="*"
        element={
          <BreadCrumbContext.Provider value={{ updateSidebarNAV: () => {} }}>
            <TooljetDatabase />
          </BreadCrumbContext.Provider>
        }
      />
    </Route>
  </Routes>
);

const renderPage = () => render(pageRoutes());

const MAIN = { id: 'branch-main', name: 'main', is_default: true };
const FEATURE = { id: 'branch-feature', name: 'feature', is_default: false };

describe('TJDB | opening a table', () => {
  beforeEach(() => {
    authenticationService.updateCurrentSession({ admin: true, current_organization_id: ORG_ID } as never);
    (window as unknown as { public_config: Record<string, string> }).public_config = {
      TOOLJET_HOST: 'http://localhost:8082',
    };
    window.sessionStorage.clear();
    window.localStorage.clear();
    act(() => useTjdbStore.getState().actions.resetStore());
  });

  it('should read the rows once and the schema once', async () => {
    const requests = serveTable(() => HttpResponse.json([], { headers: EMPTY_PAGE }));
    renderPage();

    await screen.findByText(/no records yet/i);
    expect(requests.filter((path) => path.includes('/proxy/'))).toHaveLength(1);
    expect(requests.filter((path) => path.includes('/table/orders'))).toHaveLength(1);
  });

  // End state on screen after failed reads. The context-level guarantee is pinned in tjdbContextLoadingState.spec.
  it('should end the loading skeleton when the row and schema reads fail', async () => {
    serveTable(() => HttpResponse.json({ statusCode: 500, message: 'read failed' }, { status: 500 }));
    server.use(
      http.get('*/tooljet-db/organizations/:org/table/:tableName', () =>
        HttpResponse.json({ statusCode: 500, message: 'read failed' }, { status: 500 })
      )
    );
    const errorToast = jest.spyOn(toast, 'error').mockImplementation(() => 'id');
    renderPage();

    await waitFor(() => expect(errorToast).toHaveBeenCalledWith('read failed'));
    await waitFor(() => expect(document.querySelector('table.loading-table')).not.toBeInTheDocument());
    errorToast.mockRestore();
  });

  const table = (id: string, name: string) => ({
    id,
    table_name: name,
    environments: [{ environment_id: DEVELOPMENT.id, has_relation: true }],
  });
  const tab = (name: string) => document.querySelector(`[data-cy="${name}-tab"]`);
  const storeTabs = (key: string, ids: string[]) =>
    window.localStorage.setItem(key, JSON.stringify({ ids, activeId: ids[0] }));
  const onBranch = (branch: typeof MAIN) => {
    setActiveBranch(branch);
    useWorkspaceBranchesStore.setState({
      branches: [MAIN, FEATURE],
      activeBranchId: branch.id,
      currentBranch: branch,
    } as never);
  };
  // `orders` exists on main only, `audit` on the feature branch only.
  function serveBranches() {
    const requests = serveTable(() => HttpResponse.json([], { headers: EMPTY_PAGE }));
    const listed: Array<string | null> = [];
    server.use(
      http.put('*/workspace-branches/:id/activate', () => HttpResponse.json({})),
      http.get('*/tooljet-db/organizations/:org/tables', ({ request }) => {
        const branchId = new URL(request.url).searchParams.get('branch_id');
        listed.push(branchId);
        return HttpResponse.json({
          result: [
            branchId === FEATURE.id ? table('table-3', 'audit') : table('table-1', 'orders'),
            table('table-2', 'users'),
          ],
        });
      })
    );
    return { requests, listed };
  }
  // The app's client, which a branch switch empties, in place of the harness's throwaway one.
  const renderOnAppClient = () => render(<ReactQueryClientProvider>{pageRoutes()}</ReactQueryClientProvider>);
  const switchTo = (branch: typeof MAIN) =>
    act(() => useWorkspaceBranchesStore.getState().actions.switchBranch(branch.id));

  afterEach(() => {
    setActiveBranch(null);
    window.history.replaceState(null, '', '/');
  });

  it('should keep the open tabs of each branch', async () => {
    const { requests } = serveBranches();
    storeTabs(`tjdb-open-tabs:${ORG_ID}`, ['table-1', 'table-2']);
    act(() => onBranch(MAIN));
    renderOnAppClient();
    await waitFor(() => expect(tab('orders')).toHaveAttribute('aria-selected', 'true'));
    await waitFor(() => expect(requests.filter((path) => path.includes('/proxy/table-1'))).toHaveLength(1));
    requests.length = 0;

    // The feature branch has nothing saved, so it starts from the workspace's tabs, without the table it lacks.
    await switchTo(FEATURE);
    await waitFor(() => expect(tab('users')).toHaveAttribute('aria-selected', 'true'));
    expect(tab('orders')).not.toBeInTheDocument();
    await waitFor(() => expect(requests.some((path) => path.includes('/proxy/table-2'))).toBe(true));
    expect(requests.some((path) => path.includes('orders') || path.includes('table-1'))).toBe(false);

    await switchTo(MAIN);
    await waitFor(() => expect(tab('orders')).toHaveAttribute('aria-selected', 'true'));
    expect(tab('users')).toBeInTheDocument();
  });

  it('should not list tables until the branch in the address resolves, keeping its tabs over a reload', async () => {
    const { listed } = serveBranches();
    storeTabs(`tjdb-open-tabs:${ORG_ID}`, ['table-3']);
    window.history.replaceState(null, '', `/?branch=${FEATURE.name}`);
    renderOnAppClient();
    await act(() => new Promise((resolve) => setTimeout(resolve, 100)));
    expect(listed).toEqual([]);

    act(() => onBranch(FEATURE));

    await waitFor(() => expect(tab('audit')).toBeInTheDocument());
    expect(listed).not.toContain(null);
  });

  it('should save no tabs while git sync is still loading the branch', async () => {
    serveBranches();
    useLicenseStore.setState({ featureAccessWorkspaceId: ORG_ID, featuresLoaded: false } as never);
    renderOnAppClient();

    await waitFor(() => expect(tab('orders')).toBeInTheDocument());
    expect(window.localStorage.getItem(`tjdb-open-tabs:${ORG_ID}`)).toBeNull();
  });

  it('should read nothing for a table that git dropped and development no longer has', async () => {
    const requests = serveTable(() => HttpResponse.json([], { headers: EMPTY_PAGE }));
    server.use(
      http.get('*/tooljet-db/organizations/:org/tables', () =>
        HttpResponse.json({
          result: [
            {
              id: 'table-1',
              table_name: 'orders',
              dropped_in_git: true,
              environments: [{ environment_id: DEVELOPMENT.id, environment_name: 'development', has_relation: false }],
            },
          ],
        })
      )
    );
    renderPage();

    expect(await screen.findByText('This table was dropped in git')).toBeInTheDocument();
    expect(requests).toEqual([]);
  });
});
