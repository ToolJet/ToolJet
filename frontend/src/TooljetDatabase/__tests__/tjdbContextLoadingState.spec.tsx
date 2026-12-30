// The page reads `rowsLoading` through a context value built in TooljetDatabase/index.jsx. Whatever else
// changes while a read is in flight (here: the schema state), a consumer must see the flag's latest value
// once the read ends, failed or not. A value that kept a stale flag left the table on its skeleton forever.
import '@/test/setupMsw';
import React from 'react';
import { http, HttpResponse, delay } from 'msw';
import { Outlet, Route, Routes } from 'react-router-dom';
import { server } from '@/test/msw/server';
import { render, screen, waitFor, act } from '@/test/test-utils';
import TooljetDatabase from '@/TooljetDatabase';
import { useTjdbStore } from '@/TooljetDatabase/_stores/tjdbStore';
import { authenticationService } from '@/_services/authentication.service';

// The real page mounts a lot of chrome. A probe reads the same context and drives one read.
jest.mock('@/TooljetDatabase/TooljetDatabasePage', () => {
  const ReactModule = jest.requireActual('react');
  const { TooljetDatabaseContext: Context } = jest.requireActual('@/TooljetDatabase/context');
  const Probe = () => {
    const { rowsLoading, selectedTable, setSelectedTable, handleRefetchQuery, setConfigurations } =
      ReactModule.useContext(Context);
    ReactModule.useEffect(() => {
      setSelectedTable({ id: 'table-1', table_name: 'orders' });
    }, []);
    ReactModule.useEffect(() => {
      if (!selectedTable?.id) return;
      // The real table page points the rows view at the open table; the read waits for it.
      jest
        .requireActual('@/TooljetDatabase/_stores/tjdbStore')
        .useTjdbStore.getState()
        .actions.openTableView(selectedTable.id);
      handleRefetchQuery();
      // A schema-state change while the row read is in flight, as a real table open causes.
      setConfigurations({});
    }, [selectedTable?.id]);
    return ReactModule.createElement('div', { 'data-cy': 'probe' }, `loading:${String(rowsLoading)}`);
  };
  return { __esModule: true, default: Probe };
});

describe('TJDB | loading flag seen through the page context', () => {
  beforeEach(() => {
    authenticationService.updateCurrentSession({ admin: true, current_organization_id: 'org-1' } as never);
    window.sessionStorage.clear();
    act(() => useTjdbStore.getState().actions.resetStore());
    server.use(
      http.get('*/white-labelling', () => HttpResponse.json({})),
      // Rows are not read until the environment is known.
      http.get('*/app-environments', () =>
        HttpResponse.json({ environments: [{ id: 'env-development', name: 'development', priority: 1 }] })
      ),
      http.get('*/tooljet-db/organizations/:org/table/:tableId/migrations', () =>
        HttpResponse.json({ result: { migrations: [], environments: [] } })
      ),
      http.get('*/tooljet-db/proxy/:tableId', async () => {
        await delay(60);
        return HttpResponse.json({ statusCode: 500, message: 'read failed' }, { status: 500 });
      })
    );
  });

  it('should show the loading flag cleared once a failed read ends', async () => {
    render(
      <Routes>
        <Route
          element={
            <Outlet
              context={{ collapseSidebar: false, setCollapseSidebar: () => {}, setEnableCollapsibleSidebar: () => {} }}
            />
          }
        >
          <Route path="*" element={<TooljetDatabase />} />
        </Route>
      </Routes>
    );

    await screen.findByText('loading:true');
    await waitFor(() => expect(screen.getByText(/loading:/)).toHaveTextContent('loading:false'));
  });
});
