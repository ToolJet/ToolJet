import React from 'react';
import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { MemoryRouter, Route, Routes } from 'react-router-dom';

import DataSourceDetail from '..';
import { BreadCrumbContext } from '@/App/BreadCrumbContext';

jest.mock('react-hot-toast', () => ({ toast: { error: jest.fn() } }));
jest.mock('@/_services/globalDatasource.service', () => ({
  globalDatasourceService: {
    getAll: () => Promise.resolve({ data_sources: [{ id: 'ds-1', name: 'orders' }] }),
  },
}));
jest.mock('@/_services/app_environment.service', () => ({
  appEnvironmentService: { getAllEnvironments: () => Promise.resolve({ environments: [{ id: 'e1' }] }) },
}));
jest.mock('@/_services/authentication.service', () => ({
  authenticationService: { currentSessionValue: { current_organization_id: 'org-1' } },
}));
jest.mock('@/_helpers/global-datasources', () => ({
  canReadDataSource: () => true,
  canUpdateDataSource: () => true,
  canCreateDataSource: () => true,
  canDeleteDataSource: () => true,
}));
jest.mock('@/_hooks/useDataSourceAccessGuard', () => ({ useDataSourceAccessGuard: () => ({ featureAccess: {} }) }));
jest.mock('@/pages/AppsDashboard/hooks/useIsWorkspaceBranchLocked', () => ({
  useIsWorkspaceBranchLocked: () => ({}),
}));
jest.mock('@/_stores/notificationsStore', () => ({ subscribeLiveNotifications: () => () => {} }));
jest.mock('@/_ui/WorkspaceLockedBanner', () => ({ WorkspaceLockedBanner: () => null }));
jest.mock('@white-label/whiteLabelling', () => ({
  fetchAndSetWindowTitle: jest.fn(),
  pageTitles: { DATA_SOURCES: 'Data sources' },
}));
jest.mock('@/modules/dataSources/components/DataSourceManager/DataSourceManager', () => ({
  DataSourceManager: ({ dataSourcesChanged }) => <button onClick={() => dataSourcesChanged()}>saved</button>,
}));

test('a successful save drops the cached list, so going back does not show the old name', async () => {
  const client = new QueryClient();
  client.setQueryData(['dataSourcesV2', {}], { items: [{ name: 'orders' }] });
  render(
    <QueryClientProvider client={client}>
      <BreadCrumbContext.Provider value={{ updateSidebarNAV: () => {} }}>
        <MemoryRouter initialEntries={['/data-sources/ds-1']}>
          <Routes>
            <Route path="/data-sources/:selectedId" element={<DataSourceDetail />} />
          </Routes>
        </MemoryRouter>
      </BreadCrumbContext.Provider>
    </QueryClientProvider>
  );

  await userEvent.click(await screen.findByRole('button', { name: 'saved' }));

  expect(client.getQueryData(['dataSourcesV2', {}])).toBeUndefined();
});
