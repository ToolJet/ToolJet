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

const renderPage = () =>
  render(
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

    await screen.findByText(/no data added yet/i);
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
});
