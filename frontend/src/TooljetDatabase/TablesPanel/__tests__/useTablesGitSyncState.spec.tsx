import React from 'react';
import { renderHook, act } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { useTablesGitSyncState, tablesKey } from '../tablesQuery';
import type { TjdbTable } from '../../TooljetDatabaseContext';

const mockSetActiveUnsynced = jest.fn();
let mockLastPullAt: number | null = null;

jest.mock('@/_stores/workspaceBranchesStore', () => ({
  useWorkspaceBranchesStore: (selector: (state: unknown) => unknown) =>
    selector({ lastPullAt: mockLastPullAt, actions: { setIsActiveTableUnsynced: mockSetActiveUnsynced } }),
}));

type Row = { id: string; table_name: string; is_synced?: boolean | null };
const t1Synced: Row = { id: 't1', table_name: 'a', is_synced: true };
const t2Unsynced: Row = { id: 't2', table_name: 'b', is_synced: false };

const setup = (tables: Row[], selectedId?: string) => {
  const queryClient = new QueryClient();
  const invalidate = jest.spyOn(queryClient, 'invalidateQueries').mockResolvedValue();
  const wrapper = ({ children }: { children: React.ReactNode }) => (
    <QueryClientProvider client={queryClient}>{children}</QueryClientProvider>
  );
  const props = { tables, selectedId };
  const hook = renderHook(
    ({ tables, selectedId }) => useTablesGitSyncState('org1', tables as TjdbTable[], selectedId),
    { wrapper, initialProps: props }
  );
  return { ...hook, invalidate };
};

beforeEach(() => {
  jest.clearAllMocks();
  mockLastPullAt = null;
});

describe('useTablesGitSyncState', () => {
  test('should flag the open table when it is unsynced', () => {
    setup([t1Synced, t2Unsynced], 't2');
    expect(mockSetActiveUnsynced).toHaveBeenCalledWith(true);
  });

  test('should not flag an open synced table even when another table is unsynced', () => {
    setup([t1Synced, t2Unsynced], 't1');
    expect(mockSetActiveUnsynced).toHaveBeenLastCalledWith(false);
    expect(mockSetActiveUnsynced).not.toHaveBeenCalledWith(true);
  });

  test('should not flag anything when no table is open', () => {
    setup([t2Unsynced]);
    expect(mockSetActiveUnsynced).toHaveBeenLastCalledWith(false);
  });

  test('should not flag an open table with no status (null)', () => {
    setup([{ id: 't1', table_name: 'a', is_synced: null }], 't1');
    expect(mockSetActiveUnsynced).toHaveBeenLastCalledWith(false);
  });

  test('should follow the list and the selection', () => {
    const { rerender } = setup([t1Synced], 't1');
    expect(mockSetActiveUnsynced).toHaveBeenLastCalledWith(false);

    rerender({ tables: [{ ...t1Synced, is_synced: false }], selectedId: 't1' });
    expect(mockSetActiveUnsynced).toHaveBeenLastCalledWith(true);

    rerender({ tables: [t1Synced, t2Unsynced], selectedId: 't1' });
    expect(mockSetActiveUnsynced).toHaveBeenLastCalledWith(false);
  });

  test('should clear the flag on unmount', () => {
    const { unmount } = setup([t2Unsynced], 't2');
    expect(mockSetActiveUnsynced).toHaveBeenLastCalledWith(true);
    unmount();
    expect(mockSetActiveUnsynced).toHaveBeenLastCalledWith(false);
  });

  test('should refresh the tables list when a pull finishes', async () => {
    const { rerender, invalidate } = setup([t2Unsynced], 't2');
    expect(invalidate).not.toHaveBeenCalled();

    mockLastPullAt = 123;
    await act(async () => rerender({ tables: [t2Unsynced], selectedId: 't2' }));

    expect(invalidate).toHaveBeenCalledWith({ queryKey: tablesKey('org1') });
  });
});
