import { recordDashboardReady } from '@/_services/frontend-metrics.service';
jest.mock('@/_services/frontend-metrics.service', () => ({ recordDashboardReady: jest.fn() }));
import '@testing-library/jest-dom';
import React from 'react';
import { render, screen } from '@testing-library/react';
import { useInfiniteQuery } from '@tanstack/react-query';

import FolderChildren from '../FolderChildren';

jest.mock('@tanstack/react-query', () => ({
  ...jest.requireActual('@tanstack/react-query'),
  useInfiniteQuery: jest.fn(),
}));
jest.mock('@/_services/globalDatasource.queries', () => ({
  dataSourcesInfiniteQueryOptions: jest.fn(() => ({ queryKey: ['folder'] })),
  getListTiming: jest.fn(),
}));
jest.mock('@/_stores/workspaceBranchesStore', () => ({
  useWorkspaceBranchesStore: (selector) => selector({ activeBranchId: null }),
}));
jest.mock('../hooks/useDataSourceRowSelection', () => ({
  useDataSourceRowSelection: () => ({ rowSelection: {}, onRowSelectionChange: jest.fn(), enableRowSelection: false }),
}));
jest.mock('../DataSourceRow', () => ({
  __esModule: true,
  default: ({ row }) => <div role="row">{row.original.name}</div>,
}));
// `mockVisibleEndIndex` is the last row inside the viewport; the rendered items run past it by the overscan.
let mockVisibleEndIndex = 0;
jest.mock('@tanstack/react-virtual', () => ({
  useVirtualizer: ({ count }) => ({
    getVirtualItems: () => Array.from({ length: count }, (_, index) => ({ index, key: index, start: index * 40 })),
    getTotalSize: () => count * 40,
    range: { startIndex: 0, endIndex: mockVisibleEndIndex },
  }),
}));

const folder = { id: 'f1', name: 'Reports' };
const scope = { workspaceId: 'workspace-1', userId: 'user-1', authorization: 1 };
const dataSource = (i) => ({ id: `d${i}`, name: `Source ${i}` });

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

describe('data source FolderChildren loader', () => {
  test('shows only the skeleton, without the loader, while the first page loads', () => {
    mockQuery({ isLoading: true });
    const { container } = render(<FolderChildren folder={folder} scope={scope} />);

    expect(screen.queryByText('Loading..')).not.toBeInTheDocument();
    expect(container.querySelector('[role="row"][aria-hidden="true"]')).toBeInTheDocument();
  });

  test('shows the loader while a page after the first loads', () => {
    mockQuery({ data: { pages: [{ items: [dataSource(1)] }] }, hasNextPage: true, isFetchingNextPage: true });
    render(<FolderChildren folder={folder} scope={scope} />);

    expect(screen.getByText('Source 1')).toBeInTheDocument();
    expect(screen.getByText('Loading..')).toBeInTheDocument();
  });

  test.each([401, 403, 404])('hides cached folder rows after HTTP %s and offers Retry', (statusCode) => {
    mockQuery({
      data: { pages: [{ items: [dataSource(1)] }] },
      isError: true,
      error: { statusCode },
    });
    render(<FolderChildren folder={folder} scope={scope} />);

    expect(screen.queryByText('Source 1')).not.toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Retry' })).toBeInTheDocument();
  });
});

describe('data source FolderChildren next-page fetch', () => {
  const firstPage = { pages: [{ items: Array.from({ length: 20 }, (_, i) => dataSource(i)) }] };
  const fetchNextPage = jest.fn();

  beforeEach(() => fetchNextPage.mockClear());

  test('does not fetch page 2 when the overscan rows are rendered but the viewport is far from the end', () => {
    mockVisibleEndIndex = 14;
    mockQuery({ data: firstPage, hasNextPage: true, fetchNextPage });
    render(<FolderChildren folder={folder} scope={scope} />);

    expect(fetchNextPage).not.toHaveBeenCalled();
  });

  test('fetches the next page once the viewport is within the threshold of the last row', () => {
    mockVisibleEndIndex = 15;
    mockQuery({ data: firstPage, hasNextPage: true, fetchNextPage });
    render(<FolderChildren folder={folder} scope={scope} />);

    expect(fetchNextPage).toHaveBeenCalledTimes(1);
  });
});

test('committing cached inline rows counts each expansion once', () => {
  mockQuery({ data: { pages: [{ items: [dataSource(1)] }] }, isSuccess: true });
  const children = <FolderChildren folder={folder} scope={scope} />;
  const view = render(children);
  view.rerender(React.cloneElement(children));
  view.unmount();
  render(children);
  expect(recordDashboardReady.mock.calls).toEqual(
    Array(2).fill(['data-source', 'inline-folder', 'cached', expect.any(Number)])
  );
});
