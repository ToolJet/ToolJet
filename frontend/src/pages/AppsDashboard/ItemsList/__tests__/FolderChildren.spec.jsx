import '@testing-library/jest-dom';
import React from 'react';
import { render, screen } from '@testing-library/react';
import { useInfiniteQuery } from '@tanstack/react-query';

import FolderChildren from '../FolderChildren';

// The rest stays real: importing the dashboard helpers pulls in `queryClient`, which needs `QueryClient`.
jest.mock('@tanstack/react-query', () => ({
  ...jest.requireActual('@tanstack/react-query'),
  useInfiniteQuery: jest.fn(),
}));
jest.mock('@/_services/hooks/appsServiceHooks', () => ({ appsV2InfiniteQueryOptions: jest.fn(() => ({})) }));
jest.mock('@/_stores/searchStore', () => ({ useSearchStore: (selector) => selector({ debouncedSearchQuery: '' }) }));
jest.mock('@/_stores/workspaceBranchesStore', () => ({
  useWorkspaceBranchesStore: (selector) => selector({ activeBranchId: null }),
}));
jest.mock('../hooks/useSharedRowSelection', () => ({
  useSharedRowSelection: () => ({ rowSelection: {}, onRowSelectionChange: jest.fn(), enableRowSelection: false }),
}));
jest.mock('../ItemRow', () => ({ __esModule: true, default: ({ row }) => <div role="row">{row.original.name}</div> }));
// `visibleEndIndex` is the last row inside the viewport; the rendered items run past it by the overscan.
let mockVisibleEndIndex = 0;
jest.mock('@tanstack/react-virtual', () => ({
  useVirtualizer: ({ count }) => ({
    getVirtualItems: () => Array.from({ length: count }, (_, index) => ({ index, key: index, start: index * 40 })),
    getTotalSize: () => count * 40,
    range: { startIndex: 0, endIndex: mockVisibleEndIndex },
  }),
}));

const folder = { id: 'f1', name: 'Reports' };
const appItem = { kind: 'app', id: 'a1', name: 'Orders' };

const mockQuery = (overrides) =>
  useInfiniteQuery.mockReturnValue({
    data: undefined,
    hasNextPage: false,
    fetchNextPage: jest.fn(),
    refetch: jest.fn(),
    isLoading: false,
    isFetchingNextPage: false,
    isError: false,
    ...overrides,
  });

describe('FolderChildren loader', () => {
  test('shows only the skeleton, without the loader, while the first page loads', () => {
    mockQuery({ isLoading: true });
    render(<FolderChildren folder={folder} appType="front-end" />);

    expect(screen.queryByText('Loading..')).not.toBeInTheDocument();
  });

  test('shows the loader while a page after the first loads', () => {
    mockQuery({
      data: { pages: [{ items: [appItem] }] },
      hasNextPage: true,
      isFetchingNextPage: true,
    });
    render(<FolderChildren folder={folder} appType="front-end" />);

    expect(screen.getByText('Orders')).toBeInTheDocument();
    expect(screen.getByText('Loading..')).toBeInTheDocument();
  });
});

describe('FolderChildren next-page fetch', () => {
  const firstPage = {
    pages: [{ items: Array.from({ length: 20 }, (_, i) => ({ kind: 'app', id: `a${i}`, name: `App ${i}` })) }],
  };
  const fetchNextPage = jest.fn();

  beforeEach(() => fetchNextPage.mockClear());

  test('does not fetch page 2 when the overscan rows are rendered but the viewport is far from the end', () => {
    mockVisibleEndIndex = 14;
    mockQuery({ data: firstPage, hasNextPage: true, fetchNextPage });
    render(<FolderChildren folder={folder} appType="front-end" />);

    expect(fetchNextPage).not.toHaveBeenCalled();
  });

  test('fetches the next page once the viewport is within the threshold of the last row', () => {
    mockVisibleEndIndex = 15;
    mockQuery({ data: firstPage, hasNextPage: true, fetchNextPage });
    render(<FolderChildren folder={folder} appType="front-end" />);

    expect(fetchNextPage).toHaveBeenCalledTimes(1);
  });
});
