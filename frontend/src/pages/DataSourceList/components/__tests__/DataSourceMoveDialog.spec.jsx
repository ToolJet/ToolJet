import React from 'react';
import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';

import DataSourceMoveDialog from '../DataSourceMoveDialog';
import { useDataSourcesDashboardStore } from '@/_stores/dataSourcesDashboardStore';

const mockAddToFolder = jest.fn();
const mockGetFolders = jest.fn();

jest.mock('@/_services/dataSourceFolder.service', () => ({
  dataSourceFolderService: {
    addToFolder: (...args) => mockAddToFolder(...args),
    getFolders: (...args) => mockGetFolders(...args),
  },
}));
// A plain list stands in for the Combobox popup: picking an option is all this spec needs.
jest.mock('@/components/ui/Rocket/Combobox/Combobox', () => ({
  Combobox: ({ items, onValueChange }) => (
    <ul aria-label="Folders">
      {items.map((item) => (
        <li key={item.value}>
          <button type="button" onClick={() => onValueChange(item)}>
            {item.label}
          </button>
        </li>
      ))}
    </ul>
  ),
  ComboboxInput: () => null,
  ComboboxContent: () => null,
  ComboboxList: () => null,
  ComboboxItem: () => null,
  ComboboxEmpty: () => null,
}));
jest.mock('react-hot-toast', () => ({ toast: { success: jest.fn(), error: jest.fn() } }));

const renderDialog = (target) => {
  useDataSourcesDashboardStore.getState().setDataSourceMoveTarget(target);
  const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return render(
    <QueryClientProvider client={queryClient}>
      <DataSourceMoveDialog />
    </QueryClientProvider>
  );
};

describe('DataSourceMoveDialog', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    mockGetFolders.mockResolvedValue({
      folders: [
        { id: 'f-billing', name: 'Billing' },
        { id: 'f-archive', name: 'Archive' },
      ],
    });
  });

  it('keeps Move disabled until a folder is picked', async () => {
    renderDialog({ id: 'ds-1', name: 'orders_db', folderId: null, folderName: null });

    expect(await screen.findByRole('button', { name: 'Move to folder' })).toBeDisabled();
  });

  it('moves the data source with the v1 add-to-folder call and closes', async () => {
    renderDialog({ id: 'ds-1', name: 'orders_db', folderId: 'f-billing', folderName: 'Billing' });
    mockAddToFolder.mockResolvedValue({});

    await userEvent.click(await screen.findByRole('button', { name: 'Archive' }));
    // The folder it already sits in is not offered.
    expect(screen.queryByRole('button', { name: 'Billing' })).not.toBeInTheDocument();
    await userEvent.click(screen.getByRole('button', { name: 'Move to folder' }));

    await waitFor(() => expect(mockAddToFolder).toHaveBeenCalledWith('ds-1', 'f-archive'));
    await waitFor(() => expect(useDataSourcesDashboardStore.getState().dataSourceMoveTarget).toBeNull());
  });
});
