import React from 'react';
import { act, render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';

import DataSourceDeleteDialog from '../DataSourceDeleteDialog';
import { useDataSourcesDashboardStore } from '@/_stores/dataSourcesDashboardStore';
import { useWorkspaceBranchesStore } from '@/_stores/workspaceBranchesStore';

const mockGetLinkedQueries = jest.fn();
const mockDelete = jest.fn();

jest.mock('@/_services/globalDatasource.service', () => ({
  globalDatasourceService: {
    getQueriesLinkedToDatasource: (...args) => mockGetLinkedQueries(...args),
    deleteDataSource: (...args) => mockDelete(...args),
  },
}));
jest.mock('@/_ui/WorkspaceBranchDropdown/SwitchBranchModal', () => ({
  WorkspaceSwitchBranchModal: () => <div>switch-branch-modal</div>,
}));
jest.mock('react-hot-toast', () => ({ toast: { success: jest.fn(), error: jest.fn() } }));

const renderDialog = (target) => {
  useDataSourcesDashboardStore.getState().setDataSourceDeleteTarget(target);
  const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return render(
    <QueryClientProvider client={queryClient}>
      <DataSourceDeleteDialog />
    </QueryClientProvider>
  );
};

const target = { id: 'ds-1', name: 'orders_db', isSynced: true };

describe('DataSourceDeleteDialog', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    useWorkspaceBranchesStore.setState({
      isInitialized: true,
      orgGitConfig: { is_branching_enabled: false },
      currentBranch: { isDefault: false },
    });
  });

  it('refuses while queries use the data source', async () => {
    mockGetLinkedQueries.mockResolvedValue({ dependent_queries: true });
    renderDialog(target);

    expect(await screen.findByText('Dependent queries found!')).toBeInTheDocument();
    expect(mockDelete).not.toHaveBeenCalled();
  });

  it('confirms, deletes and closes when nothing depends on it', async () => {
    mockGetLinkedQueries.mockResolvedValue({ dependent_queries: false });
    mockDelete.mockResolvedValue({});
    renderDialog(target);

    await userEvent.click(await screen.findByRole('button', { name: 'Delete datasource' }));

    await waitFor(() => expect(mockDelete).toHaveBeenCalledWith('ds-1'));
    await waitFor(() => expect(useDataSourcesDashboardStore.getState().dataSourceDeleteTarget).toBeNull());
  });

  it('asks to switch branch first for a synced data source on the default branch', async () => {
    useWorkspaceBranchesStore.setState({
      orgGitConfig: { is_branching_enabled: true },
      currentBranch: { isDefault: true },
    });
    renderDialog(target);

    expect(await screen.findByText('switch-branch-modal')).toBeInTheDocument();
    expect(mockGetLinkedQueries).not.toHaveBeenCalled();
  });

  it('closes a confirmation opened on a previous branch', async () => {
    mockGetLinkedQueries.mockResolvedValue({ dependent_queries: false });
    useWorkspaceBranchesStore.setState({ activeBranchId: 'main' });
    renderDialog(target);
    await screen.findByRole('button', { name: 'Delete datasource' });

    act(() => useWorkspaceBranchesStore.setState({ activeBranchId: 'feature' }));

    expect(screen.queryByRole('button', { name: 'Delete datasource' })).not.toBeInTheDocument();
    expect(useDataSourcesDashboardStore.getState().dataSourceDeleteTarget).toBeNull();
  });
});
