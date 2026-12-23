import React from 'react';
import { act, renderHook, waitFor } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';

import {
  useIsPinningDataSource,
  usePinDataSourceResources,
  useUnpinDataSourceResource,
} from '../globalDatasource.mutations';

const mockPinResources = jest.fn();
const mockUnpinResource = jest.fn();

jest.mock('react-hot-toast', () => ({ toast: { error: jest.fn(), success: jest.fn() } }));
jest.mock('@/_stores/workspaceBranchesStore', () => ({
  useWorkspaceBranchesStore: (selector) => selector({ activeBranchId: 'b1' }),
}));
jest.mock('@/_services/dataSourceFolder.service', () => ({ dataSourceFolderService: {} }));
jest.mock('@/_services/globalDatasource.service', () => ({
  globalDatasourceService: {
    pinResources: (...args) => mockPinResources(...args),
    unpinResource: (...args) => mockUnpinResource(...args),
  },
}));

const deferred = () => {
  let resolve;
  const promise = new Promise((r) => (resolve = r));
  return { promise, resolve };
};

const renderPinHooks = () => {
  const client = new QueryClient({ defaultOptions: { mutations: { retry: false } } });
  const wrapper = ({ children }) => <QueryClientProvider client={client}>{children}</QueryClientProvider>;
  // The row's menu item and button are separate hook instances, so the mutation is started from one and read from others.
  return renderHook(
    () => ({
      pin: usePinDataSourceResources(),
      unpin: useUnpinDataSourceResource(),
      d1: useIsPinningDataSource('d-1'),
      d2: useIsPinningDataSource('d-2'),
    }),
    { wrapper }
  );
};

describe('useIsPinningDataSource', () => {
  beforeEach(() => jest.clearAllMocks());

  test('is true only for the row being pinned, until the request settles', async () => {
    const request = deferred();
    mockPinResources.mockReturnValue(request.promise);
    const { result } = renderPinHooks();

    act(() => result.current.pin.mutate({ resourceType: 'data_source', resourceIds: ['d-1'] }));
    await waitFor(() => expect(result.current.d1).toBe(true));
    expect(result.current.d2).toBe(false);

    await act(async () => request.resolve());
    await waitFor(() => expect(result.current.d1).toBe(false));
  });

  test('is true for every row in a bulk pin', async () => {
    mockPinResources.mockReturnValue(deferred().promise);
    const { result } = renderPinHooks();

    act(() => result.current.pin.mutate({ resourceType: 'data_source', resourceIds: ['d-1', 'd-2'] }));
    await waitFor(() => expect(result.current.d1 && result.current.d2).toBe(true));
  });

  test('is true while an unpin is running', async () => {
    mockUnpinResource.mockReturnValue(deferred().promise);
    const { result } = renderPinHooks();

    act(() => result.current.unpin.mutate({ resourceType: 'data_source', resourceId: 'd-1' }));
    await waitFor(() => expect(result.current.d1).toBe(true));
    expect(result.current.d2).toBe(false);
  });
});
