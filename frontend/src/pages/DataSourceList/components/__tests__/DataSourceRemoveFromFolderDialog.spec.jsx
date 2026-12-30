import React from 'react';
import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';

import DataSourceRemoveFromFolderDialog from '../DataSourceRemoveFromFolderDialog';
import { useDataSourcesDashboardStore } from '@/_stores/dataSourcesDashboardStore';

const mockRemoveFromFolder = jest.fn();

jest.mock('@/_services/dataSourceFolder.service', () => ({
  dataSourceFolderService: { removeFromFolder: (...args) => mockRemoveFromFolder(...args) },
}));
jest.mock('react-hot-toast', () => ({ toast: { success: jest.fn(), error: jest.fn() } }));

const target = { id: 'ds-1', name: 'orders_db', folderId: 'f-billing', folderName: 'Billing' };

const renderDialog = () => {
  useDataSourcesDashboardStore.getState().setDataSourceRemoveTarget(target);
  const queryClient = new QueryClient({ defaultOptions: { mutations: { retry: false } } });
  return render(
    <QueryClientProvider client={queryClient}>
      <DataSourceRemoveFromFolderDialog />
    </QueryClientProvider>
  );
};

describe('DataSourceRemoveFromFolderDialog', () => {
  beforeEach(() => jest.clearAllMocks());

  it('asks first and does not call the API until confirmed', async () => {
    renderDialog();

    expect(await screen.findByRole('heading', { name: 'Remove from folder' })).toBeInTheDocument();
    expect(screen.getByText('Billing')).toBeInTheDocument();
    expect(mockRemoveFromFolder).not.toHaveBeenCalled();
  });

  it('removes the data source from its folder on confirm and closes', async () => {
    mockRemoveFromFolder.mockResolvedValue({});
    renderDialog();

    await userEvent.click(await screen.findByRole('button', { name: 'Remove from folder' }));

    await waitFor(() => expect(mockRemoveFromFolder).toHaveBeenCalledWith('ds-1', 'f-billing'));
    await waitFor(() => expect(useDataSourcesDashboardStore.getState().dataSourceRemoveTarget).toBeNull());
  });

  it('stays open when the request fails', async () => {
    mockRemoveFromFolder.mockRejectedValue({ statusCode: 403, error: 'Not allowed' });
    renderDialog();

    await userEvent.click(await screen.findByRole('button', { name: 'Remove from folder' }));

    await waitFor(() => expect(mockRemoveFromFolder).toHaveBeenCalled());
    expect(useDataSourcesDashboardStore.getState().dataSourceRemoveTarget).toEqual(target);
  });
});
