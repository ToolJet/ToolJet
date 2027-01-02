import React from 'react';
import { act, renderHook } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';

import { useBulkDeleteDataSources } from '../globalDatasource.mutations';

jest.mock('react-hot-toast', () => ({ toast: { error: jest.fn(), success: jest.fn() } }));
jest.mock('@/_stores/workspaceBranchesStore', () => ({
  useWorkspaceBranchesStore: (selector) => selector({ activeBranchId: 'b1' }),
}));
jest.mock('@/_services/dataSourceFolder.service', () => ({ dataSourceFolderService: {} }));
jest.mock('@/_services/globalDatasource.service', () => ({
  globalDatasourceService: { bulkDeleteDataSources: () => Promise.resolve({ blocked_ids: ['d-2'] }) },
}));

// A write-time refusal comes back as blocked after the other items were already deleted.
test('a bulk delete with blocked items still refreshes the list', async () => {
  const client = new QueryClient();
  client.setQueryData(['dataSourcesV2', {}], { items: [] });
  const wrapper = ({ children }) => <QueryClientProvider client={client}>{children}</QueryClientProvider>;
  const { result } = renderHook(() => useBulkDeleteDataSources(), { wrapper });

  await act(() => result.current.mutateAsync({ dataSourceIds: ['d-1', 'd-2'] }));

  expect(client.getQueryState(['dataSourcesV2', {}]).isInvalidated).toBe(true);
});
