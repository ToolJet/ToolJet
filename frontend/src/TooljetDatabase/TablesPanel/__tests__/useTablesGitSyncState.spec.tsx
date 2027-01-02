import React from 'react';
import { renderHook, act } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { useTablesGitSyncState, useRefreshAfterPull, tablesKey } from '../tablesQuery';
import type { TjdbTable } from '../../TooljetDatabaseContext';

const mockSetActiveUnsynced = jest.fn();
type Notification = { type?: string; metadata?: { source?: string; action?: string } };
const mockSubscribers = new Set<(n: Notification) => void>();

jest.mock('@/_stores/workspaceBranchesStore', () => ({
  useWorkspaceBranchesStore: (selector: (state: unknown) => unknown) =>
    selector({ actions: { setIsActiveTableUnsynced: mockSetActiveUnsynced } }),
}));

jest.mock('@/_stores/notificationsStore', () => ({
  subscribeLiveNotifications: (cb: (n: Notification) => void) => {
    mockSubscribers.add(cb);
    return () => mockSubscribers.delete(cb);
  },
}));

const notify = (type: string, action = 'git-pull-branch') =>
  act(async () => mockSubscribers.forEach((cb) => cb({ type, metadata: { source: 'git-sync', action } })));

type Row = { id: string; table_name: string; is_synced?: boolean | null };
const t1Synced: Row = { id: 't1', table_name: 'a', is_synced: true };
const t2Unsynced: Row = { id: 't2', table_name: 'b', is_synced: false };

const setup = (tables: Row[], selectedId?: string) => {
  const queryClient = new QueryClient();
  const wrapper = ({ children }: { children: React.ReactNode }) => (
    <QueryClientProvider client={queryClient}>{children}</QueryClientProvider>
  );
  const props = { tables, selectedId };
  const hook = renderHook(({ tables, selectedId }) => useTablesGitSyncState(tables as TjdbTable[], selectedId), {
    wrapper,
    initialProps: props,
  });
  return hook;
};

beforeEach(() => {
  jest.clearAllMocks();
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
});

describe('useRefreshAfterPull', () => {
  const setupPull = (after: Row[] = [t1Synced, t2Unsynced]) => {
    const queryClient = new QueryClient();
    queryClient.setQueryData(tablesKey('org1'), [t1Synced, t2Unsynced]);
    const invalidate = jest.spyOn(queryClient, 'invalidateQueries').mockImplementation(async () => {
      queryClient.setQueryData(tablesKey('org1'), after);
    });
    const wrapper = ({ children }: { children: React.ReactNode }) => (
      <QueryClientProvider client={queryClient}>{children}</QueryClientProvider>
    );
    return { ...renderHook(() => useRefreshAfterPull('org1'), { wrapper }), invalidate };
  };
  // A pull only queues a job, so the request returning says nothing about the tables. A failed one can still have
  // changed some of them.
  test.each(['success', 'error'])(
    'should refresh the tables, then the open one, when a pull ends in %s',
    async (type) => {
      const { invalidate } = setupPull();

      await notify(type);

      expect(invalidate).toHaveBeenNthCalledWith(1, { queryKey: tablesKey('org1') });
      const rest = invalidate.mock.calls[invalidate.mock.calls.length - 1][0] as unknown as {
        queryKey: string[];
        predicate: (query: { queryKey: unknown[] }) => boolean;
      };
      expect(rest.queryKey).toEqual(['tjdb']);
      expect(rest.predicate({ queryKey: ['tjdb', 'rows', 'env', 't2'] })).toBe(true);
      expect(rest.predicate({ queryKey: [...tablesKey('org1')] })).toBe(false);
    }
  );

  test('should not read a table the pull dropped', async () => {
    const { invalidate } = setupPull([t1Synced]);

    await notify('success');

    const { predicate } = invalidate.mock.calls[invalidate.mock.calls.length - 1][0] as unknown as {
      predicate: (query: { queryKey: unknown[] }) => boolean;
    };
    expect(predicate({ queryKey: ['tjdb', 'rows', 'env', 't2'] })).toBe(false);
    expect(predicate({ queryKey: ['tjdb', 'rows', 'env', 't1'] })).toBe(true);
  });

  test('should not refresh for a pull that only started, or for another job', async () => {
    const { invalidate } = setupPull();
    await notify('info');
    await notify('success', 'git-create-branch');
    expect(invalidate).not.toHaveBeenCalled();
  });

  test('should stop listening on unmount', () => {
    const { unmount } = setupPull();
    unmount();
    expect(mockSubscribers.size).toBe(0);
  });
});
