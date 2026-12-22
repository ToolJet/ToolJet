import React from 'react';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import { render, act, waitFor, cleanup } from '@testing-library/react';
import toast from 'react-hot-toast';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';

import DataSourceDetail from '../index';
import { globalDatasourceService } from '@/_services/globalDatasource.service';
import { ALL_DATA_SOURCES_QUERY_KEY, DATA_SOURCES_QUERY_KEY } from '@/_services/globalDatasource.queryKeys';

jest.mock('@/_services/globalDatasource.service', () => ({
  globalDatasourceService: { getAll: jest.fn(), getDataSourceByEnvironmentId: jest.fn() },
}));
jest.mock('@/_services/app_environment.service', () => ({
  appEnvironmentService: {
    getAllEnvironments: jest.fn(() =>
      Promise.resolve({
        environments: [
          { id: 'env-development', name: 'development', priority: 1 },
          { id: 'env-staging', name: 'staging', priority: 2 },
        ],
      })
    ),
  },
}));
jest.mock('@/_services/authentication.service', () => ({
  authenticationService: { currentSessionValue: { current_organization_id: 'workspace-1' } },
}));
jest.mock('@/_helpers/global-datasources', () => ({
  canCreateDataSource: () => true,
  canDeleteDataSource: () => true,
  canReadDataSource: () => true,
  canUpdateDataSource: () => true,
}));
jest.mock('@/_hooks/useDataSourceAccessGuard', () => ({ useDataSourceAccessGuard: () => ({ featureAccess: {} }) }));
jest.mock('@/_hooks/useIsBranchReady', () => ({ useIsBranchReady: () => true }));
jest.mock('@/_ui/Layout', () => ({ children }) => <>{children}</>);
jest.mock('@/_ui/WorkspaceLockedBanner', () => ({ WorkspaceLockedBanner: () => null }));
jest.mock('@/_ui/TJLoader/TJLoader', () => ({ TJLoader: () => null }));
jest.mock('../components/DataSourceDetailHeader', () => () => null);
jest.mock('@white-label/whiteLabelling', () => ({
  fetchAndSetWindowTitle: jest.fn(),
  pageTitles: { DATA_SOURCES: 'Data sources' },
}));
jest.mock('@/_stores/notificationsStore', () => ({ subscribeLiveNotifications: () => () => {} }));
jest.mock('@/_stores/licenseStore', () => ({ useLicenseStore: (select) => select({ featureAccess: {} }) }));
jest.mock('@/_stores/workspaceBranchesStore', () => {
  const state = {
    activeBranchId: 'branch-1',
    isInitialized: true,
    lastDatasourcePushAt: null,
    actions: { refreshUncommittedStatus: () => {} },
  };
  return { useWorkspaceBranchesStore: Object.assign((select) => select(state), { getState: () => state }) };
});
jest.mock('react-hot-toast', () => ({ __esModule: true, default: { error: jest.fn(), success: jest.fn() } }));

// The form is replaced by a probe that exposes what the page passes it.
let form;
jest.mock('@/modules/dataSources/components/DataSourceManager/DataSourceManager', () => ({
  DataSourceManager: (props) => {
    form = props;
    return null;
  },
}));

const DEVELOPMENT = { id: 'env-development', name: 'development', priority: 1 };
const STAGING = { id: 'env-staging', name: 'staging', priority: 2 };

let pending;
let queryClient;
const fail = () => act(async () => pending.shift().reject(new Error('network down')));
const answer = (source) => act(async () => pending.shift().resolve(source));

beforeEach(async () => {
  toast.error.mockClear();
  pending = [];
  queryClient = new QueryClient();
  globalDatasourceService.getAll.mockResolvedValue({ data_sources: [{ id: 'ds-1', name: 'Sheets' }] });
  globalDatasourceService.getDataSourceByEnvironmentId.mockImplementation(
    () => new Promise((resolve, reject) => pending.push({ resolve, reject }))
  );
  render(
    <QueryClientProvider client={queryClient}>
      <MemoryRouter initialEntries={['/workspace-1/data-sources/ds-1']}>
        <Routes>
          <Route path="/:workspaceId/data-sources/:selectedId" element={<DataSourceDetail darkMode={false} />} />
        </Routes>
      </MemoryRouter>
    </QueryClientProvider>
  );
  await waitFor(() => expect(form?.currentEnvironment?.id).toBe(DEVELOPMENT.id));
});

afterEach(() => {
  cleanup();
  form = undefined;
});

describe('DataSourceDetail environment switch', () => {
  it('opens the clicked environment and shows its data once loaded', async () => {
    act(() => form.environmentChanged(STAGING, 'ds-1'));
    expect(form.currentEnvironment.id).toBe(STAGING.id);
    await answer({ id: 'ds-1', options: { marker: 'staging' } });
    expect(form.selectedDataSource.options.marker).toBe('staging');
    expect(form.currentEnvironment.id).toBe(STAGING.id);
  });

  it('returns the tab to the environment the form shows when loading another one fails', async () => {
    act(() => form.environmentChanged(STAGING, 'ds-1'));
    await fail();
    expect(form.currentEnvironment.id).toBe(DEVELOPMENT.id);
    expect(toast.error).toHaveBeenCalledWith(expect.stringContaining('staging'));
  });

  it('returns to the last environment that loaded, not the first', async () => {
    act(() => form.environmentChanged(STAGING, 'ds-1'));
    await answer({ id: 'ds-1', options: {} });
    act(() => form.environmentChanged(DEVELOPMENT, 'ds-1'));
    await fail();
    expect(form.currentEnvironment.id).toBe(STAGING.id);
  });

  it('ignores a failure from a request that a newer one replaced', async () => {
    act(() => form.environmentChanged(STAGING, 'ds-1'));
    act(() => form.environmentChanged(DEVELOPMENT, 'ds-1'));
    await fail(); // the superseded staging request
    expect(toast.error).not.toHaveBeenCalled();
    expect(form.currentEnvironment.id).toBe(DEVELOPMENT.id);
  });
});

describe('DataSourceDetail save', () => {
  it('invalidates both cached lists so the list page does not show stale data', () => {
    const invalidate = jest.spyOn(queryClient, 'invalidateQueries');
    act(() => form.hideModal());
    expect(invalidate).toHaveBeenCalledWith({ queryKey: DATA_SOURCES_QUERY_KEY });
    expect(invalidate).toHaveBeenCalledWith({ queryKey: ALL_DATA_SOURCES_QUERY_KEY });
  });
});
