import { renderHook, waitFor, act } from '@testing-library/react';
import { useTables } from '../useTables';

const mockFindAll = jest.fn();
const mockSetActiveUnsynced = jest.fn();
let mockLastPullAt: number | null = null;
let mockSelectedId: string | undefined;
let mockTables: Array<{ id: string; table_name: string; is_synced?: boolean | null }> = [];

jest.mock('@/_services/tooljetDatabase.service', () => ({
  tooljetDatabaseService: { findAll: (...args: unknown[]) => mockFindAll(...args) },
}));
jest.mock('@/_stores/workspaceBranchesStore', () => ({
  useWorkspaceBranchesStore: (selector: (state: unknown) => unknown) =>
    selector({ lastPullAt: mockLastPullAt, actions: { setIsActiveTableUnsynced: mockSetActiveUnsynced } }),
}));
jest.mock('react-hot-toast', () => ({ toast: { error: jest.fn() } }));
jest.mock('../../TooljetDatabaseContext', () => {
  const value = {
    organizationId: 'org1',
    get tables() {
      return mockTables;
    },
    get selectedTable() {
      return { id: mockSelectedId };
    },
    setTables: jest.fn(),
    setTablesLoaded: jest.fn(),
    applyTables: jest.fn(),
    setLoadingState: jest.fn(),
  };
  return { useTooljetDatabaseContext: () => value };
});

const serve = (rows: Array<{ id: string; table_name: string; is_synced?: boolean | null }>) => {
  mockTables = rows;
  mockFindAll.mockResolvedValue({ data: { result: rows }, error: null });
};

beforeEach(() => {
  jest.clearAllMocks();
  mockLastPullAt = null;
  mockTables = [];
  mockSelectedId = undefined;
});

describe('useTables git sync state', () => {
  test('should flag the open table when it is unsynced', async () => {
    mockSelectedId = 't2';
    serve([
      { id: 't1', table_name: 'a', is_synced: true },
      { id: 't2', table_name: 'b', is_synced: false },
    ]);
    renderHook(() => useTables());

    await waitFor(() => expect(mockSetActiveUnsynced).toHaveBeenCalledWith(true));
  });

  test('should not flag an open synced table even when another table is unsynced', () => {
    mockSelectedId = 't1';
    serve([
      { id: 't1', table_name: 'a', is_synced: true },
      { id: 't2', table_name: 'b', is_synced: false },
    ]);
    renderHook(() => useTables());

    expect(mockSetActiveUnsynced).toHaveBeenLastCalledWith(false);
    expect(mockSetActiveUnsynced).not.toHaveBeenCalledWith(true);
  });

  test('should not flag anything when no table is open', () => {
    serve([{ id: 't1', table_name: 'a', is_synced: false }]);
    renderHook(() => useTables());

    expect(mockSetActiveUnsynced).toHaveBeenLastCalledWith(false);
    expect(mockSetActiveUnsynced).not.toHaveBeenCalledWith(true);
  });

  test('should not flag an open table with no status (null)', () => {
    mockSelectedId = 't1';
    serve([{ id: 't1', table_name: 'a', is_synced: null }]);
    renderHook(() => useTables());

    expect(mockSetActiveUnsynced).toHaveBeenLastCalledWith(false);
  });

  test('should follow the open table when the list changes without a fetch', () => {
    mockSelectedId = 't1';
    serve([{ id: 't1', table_name: 'a', is_synced: true }]);
    const { rerender } = renderHook(() => useTables());
    expect(mockSetActiveUnsynced).toHaveBeenLastCalledWith(false);

    mockTables = [{ id: 't1', table_name: 'a', is_synced: false }];
    rerender();

    expect(mockSetActiveUnsynced).toHaveBeenLastCalledWith(true);
  });

  test('should follow the selection when another table is opened', () => {
    mockSelectedId = 't1';
    serve([
      { id: 't1', table_name: 'a', is_synced: true },
      { id: 't2', table_name: 'b', is_synced: false },
    ]);
    const { rerender } = renderHook(() => useTables());
    expect(mockSetActiveUnsynced).toHaveBeenLastCalledWith(false);

    mockSelectedId = 't2';
    rerender();

    expect(mockSetActiveUnsynced).toHaveBeenLastCalledWith(true);
  });

  test('should clear the flag on unmount', () => {
    mockSelectedId = 't1';
    serve([{ id: 't1', table_name: 'a', is_synced: false }]);
    const { unmount } = renderHook(() => useTables());
    expect(mockSetActiveUnsynced).toHaveBeenLastCalledWith(true);

    unmount();

    expect(mockSetActiveUnsynced).toHaveBeenLastCalledWith(false);
  });

  test('should read the list again when a pull finishes', async () => {
    serve([{ id: 't1', table_name: 'a', is_synced: false }]);
    const { rerender } = renderHook(() => useTables());
    await waitFor(() => expect(mockFindAll).toHaveBeenCalledTimes(1));

    mockLastPullAt = 123;
    await act(async () => rerender());

    await waitFor(() => expect(mockFindAll).toHaveBeenCalledTimes(2));
  });
});
