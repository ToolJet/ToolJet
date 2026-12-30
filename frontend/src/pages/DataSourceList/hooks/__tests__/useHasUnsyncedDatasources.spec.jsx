import React from 'react';
import { act, renderHook, waitFor } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';

import { useHasUnsyncedDatasources } from '../useHasUnsyncedDatasources';
import { globalDatasourceService } from '@/_services/globalDatasource.service';

const mockSetHasUnsynced = jest.fn();
let mockBranchState;

jest.mock('@/_services/globalDatasource.service', () => ({ globalDatasourceService: { getAll: jest.fn() } }));
jest.mock('@/_services/authentication.service', () => ({
  authenticationService: { currentSessionValue: { current_organization_id: 'org-1' } },
}));
jest.mock('@/_stores/licenseStore', () => ({
  useLicenseStore: (select) => select({ featureAccess: { gitSync: true } }),
}));
jest.mock('@/_stores/workspaceBranchesStore', () => {
  const hook = (select) => select(mockBranchState);
  hook.getState = () => ({ actions: { setHasUnsyncedDatasources: (...args) => mockSetHasUnsynced(...args) } });
  return { useWorkspaceBranchesStore: hook };
});

const DEFAULT_BRANCH = { id: 'b-main', name: 'main', isDefault: true };
const FEATURE_BRANCH = { id: 'b-feat', name: 'feature', isDefault: false };

const setup = (listUpdatedAt = 1) => {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  const wrapper = ({ children }) => <QueryClientProvider client={client}>{children}</QueryClientProvider>;
  return renderHook(({ at }) => useHasUnsyncedDatasources(at), { wrapper, initialProps: { at: listUpdatedAt } });
};

beforeEach(() => {
  jest.clearAllMocks();
  mockBranchState = {
    isGitSyncConfigured: true,
    orgGitConfig: { default_git_branch: 'main' },
    currentBranch: DEFAULT_BRANCH,
    activeBranchId: 'b-main',
  };
  globalDatasourceService.getAll.mockResolvedValue({ data_sources: [{ id: 'a', is_synced: true }] });
});

describe('useHasUnsyncedDatasources', () => {
  it('reports true when any data source on the branch is unsynced', async () => {
    globalDatasourceService.getAll.mockResolvedValue({
      data_sources: [
        { id: 'a', is_synced: true },
        { id: 'b', is_synced: false },
      ],
    });
    setup();
    await waitFor(() => expect(mockSetHasUnsynced).toHaveBeenCalledWith(true));
  });

  it('reports false when every data source is synced', async () => {
    setup();
    await waitFor(() => expect(mockSetHasUnsynced).toHaveBeenCalledWith(false));
  });

  it('does not read the legacy list on a feature branch', async () => {
    mockBranchState.currentBranch = FEATURE_BRANCH;
    setup();
    await act(async () => {});
    expect(globalDatasourceService.getAll).not.toHaveBeenCalled();
  });

  it('does not read the legacy list when git sync is off', async () => {
    mockBranchState.isGitSyncConfigured = false;
    mockBranchState.orgGitConfig = null;
    setup();
    await act(async () => {});
    expect(globalDatasourceService.getAll).not.toHaveBeenCalled();
  });

  it('reads once on first load, then again each time the v2 list reloads', async () => {
    const { rerender } = setup(1);
    await waitFor(() => expect(globalDatasourceService.getAll).toHaveBeenCalledTimes(1));

    rerender({ at: 2 });
    await waitFor(() => expect(globalDatasourceService.getAll).toHaveBeenCalledTimes(2));
  });

  it('clears the flag once the refetch shows everything synced', async () => {
    globalDatasourceService.getAll.mockResolvedValueOnce({ data_sources: [{ id: 'b', is_synced: false }] });
    const { rerender } = setup(1);
    await waitFor(() => expect(mockSetHasUnsynced).toHaveBeenLastCalledWith(true));

    rerender({ at: 2 });
    await waitFor(() => expect(mockSetHasUnsynced).toHaveBeenLastCalledWith(false));
  });
});
