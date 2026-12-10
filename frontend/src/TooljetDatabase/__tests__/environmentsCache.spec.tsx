// Environments are shared with the Constants page through the query cache: a visit that finds them cached selects at
// once instead of waiting on the network, and the read behind it still refreshes the list.
import '@/test/setupMsw';
import { http, HttpResponse } from 'msw';
import { act } from '@testing-library/react';
import { server } from '@/test/msw/server';
import { queryClient } from '@/_helpers/queryClient';
import { workspaceEnvironmentsQuery } from '@/_hooks/useWorkspaceEnvironments';
import { getWorkspaceId } from '@/_helpers/utils';
import { useTjdbStore } from '@/TooljetDatabase/_stores/tjdbStore';

const DEVELOPMENT = { id: 'env-development', name: 'development', priority: 1, enabled: true, is_default: true };
const STAGING = { id: 'env-staging', name: 'staging', priority: 2, enabled: true, is_default: false };

beforeEach(() => {
  window.sessionStorage.clear();
  act(() => useTjdbStore.getState().actions.resetStore());
});

test('should select from the cached list before the network answers, then refresh the list', async () => {
  // Read a minute ago: past the 10 s staleTime, so the visit refreshes it.
  queryClient.setQueryData(workspaceEnvironmentsQuery(getWorkspaceId() as string).queryKey, [DEVELOPMENT], {
    updatedAt: Date.now() - 60_000,
  });
  let release: () => void = () => {};
  const gate = new Promise<void>((resolve) => (release = resolve));
  server.use(
    http.get('*/app-environments', async () => {
      await gate;
      return HttpResponse.json({ environments: [DEVELOPMENT, STAGING] });
    })
  );

  let pending: Promise<unknown> = Promise.resolve();
  act(() => {
    pending = useTjdbStore.getState().actions.loadEnvironments();
  });

  expect(useTjdbStore.getState().selectedEnvironment).toEqual(DEVELOPMENT);
  expect(useTjdbStore.getState().environments).toHaveLength(1);

  release();
  await act(() => pending);
  expect(useTjdbStore.getState().environments).toHaveLength(2);
  expect(useTjdbStore.getState().selectedEnvironment).toEqual(DEVELOPMENT);
});
