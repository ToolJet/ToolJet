import React from 'react';
import { act, renderHook, waitFor } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';

import {
  useBulkDeleteDataSourceFolders,
  useCreateDataSourceFolder,
  useDeleteDataSourceFolder,
  useRenameDataSourceFolder,
} from '../globalDatasource.mutations';

jest.mock('react-hot-toast', () => ({ toast: { error: jest.fn(), success: jest.fn() } }));
jest.mock('@/_stores/workspaceBranchesStore', () => ({
  useWorkspaceBranchesStore: (selector) => selector({ activeBranchId: 'b1' }),
}));
jest.mock('@/_services/dataSourceFolder.service', () => ({
  dataSourceFolderService: {
    createFolder: jest.fn(() => Promise.resolve({})),
    renameFolder: jest.fn(() => Promise.resolve({})),
    deleteFolder: jest.fn(() => Promise.resolve({})),
  },
}));
jest.mock('@/_services/globalDatasource.service', () => ({
  globalDatasourceService: { bulkDeleteDataSourceFolders: jest.fn(() => Promise.resolve({ blocked_ids: [] })) },
}));

// The move dialogs read the folder picker cache, so a folder change must refresh it along with the list.
const CASES = [
  ['create', useCreateDataSourceFolder, { name: 'New' }],
  ['rename', useRenameDataSourceFolder, { name: 'Renamed', folderId: 'f-1' }],
  ['delete', useDeleteDataSourceFolder, { folderId: 'f-1' }],
  ['bulk delete', useBulkDeleteDataSourceFolders, { folderIds: ['f-1'], mode: 'folder_only' }],
];

describe.each(CASES)('folder %s', (_name, useMutationHook, variables) => {
  it('invalidates both the data source list and the folder picker options', async () => {
    const client = new QueryClient({ defaultOptions: { mutations: { retry: false } } });
    const invalidate = jest.spyOn(client, 'invalidateQueries');
    const wrapper = ({ children }) => <QueryClientProvider client={client}>{children}</QueryClientProvider>;
    const { result } = renderHook(() => useMutationHook(), { wrapper });

    act(() => result.current.mutate(variables));
    await waitFor(() => expect(result.current.isSuccess).toBe(true));

    const keys = invalidate.mock.calls.map(([filters]) => filters.queryKey[0]);
    expect(keys).toEqual(expect.arrayContaining(['dataSourcesV2', 'dataSourceFolders']));
  });
});
