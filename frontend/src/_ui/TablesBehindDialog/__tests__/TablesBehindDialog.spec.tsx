// Git has newer changes to a table the push needs: the push asks once, then goes without the tables or not at all.
import React from 'react';
import { act, render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import '@/test/setupMsw';
import { http, HttpResponse } from 'msw';
import { server } from '@/test/msw/server';
import { useWorkspaceBranchesStore } from '@/_stores/workspaceBranchesStore';
import { gitSyncService } from '@/_services/git_sync.service';
import { authenticationService } from '@/_services/authentication.service';
import { setActiveBranch } from '@/_helpers/active-branch';
import { TablesBehindDialog } from '..';

const BEHIND = {
  code: 'TABLES_BEHIND',
  tables: ['orders', 'carts'],
  overwrites: [] as Array<{ name: string; type: string }>,
};
const LEFT_OUT = { id: 'id-orders', name: 'orders', reason: 'left_out', usedBy: [] };

function serve(behind: object = BEHIND) {
  const bodies: Array<Record<string, unknown>> = [];
  const branches: Array<string | null> = [];
  server.use(
    http.post('*/app-git/gitpush/app-1/v1', async ({ request }) => {
      branches.push(new URL(request.url).searchParams.get('branch_id'));
      const body = (await request.json()) as Record<string, unknown>;
      bodies.push(body);
      return body.leaveOutTables
        ? HttpResponse.json({ tables: [], missingTables: [LEFT_OUT] }, { status: 201 })
        : HttpResponse.json({ message: JSON.stringify(behind) }, { status: 409 });
    })
  );
  return { bodies, branches };
}

const push = () => gitSyncService.gitPush({ sourceBranch: 'main' }, 'app-1', 'v1');
const press = (name: string) => userEvent.click(screen.getByRole('button', { name }));
const asked = () => screen.findByRole('dialog', { name: 'Git has newer table changes' });
const gone = () => waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument());

beforeEach(() => {
  sessionStorage.clear();
  jest
    .spyOn(authenticationService, 'currentSessionValue', 'get')
    .mockReturnValue({ current_organization_id: 'org-1', current_user: { id: 'user-1' } } as never);
  useWorkspaceBranchesStore.setState({
    tableNotice: null,
    activeBranchId: 'b0',
    currentBranch: { id: 'b0', name: 'main' },
  });
  setActiveBranch({ id: 'b0', name: 'main' });
});

afterEach(() => setActiveBranch(null));

it('should name the tables and push without them when told to', async () => {
  const { bodies } = serve();
  render(<TablesBehindDialog />);

  const result = push();

  expect(await asked()).toHaveTextContent(
    'Your app can be pushed without its tables: orders, carts. Pull afterwards to update them, then push again if you changed them here.'
  );
  expect(screen.queryByText(/This also replaces/)).not.toBeInTheDocument();
  expect(bodies).toHaveLength(1);

  await press('Push without tables');

  await expect(result).resolves.toMatchObject({ missingTables: [LEFT_OUT] });
  expect(bodies).toEqual([{ sourceBranch: 'main' }, { sourceBranch: 'main', leaveOutTables: true }]);
  expect(useWorkspaceBranchesStore.getState().tableNotice).toMatchObject({ missingTables: [LEFT_OUT] });
  await gone();
});

it('should name what the push would replace in git', async () => {
  serve({
    ...BEHIND,
    overwrites: [
      { name: 'Shop', type: 'app' },
      { name: 'Cart', type: 'module' },
    ],
  });
  render(<TablesBehindDialog />);

  push();

  expect(await asked()).toHaveTextContent('This may also replace newer changes in git to: Shop, Cart.');
});

it.each(['Cancel', 'Escape'])('should push nothing on %s', async (how) => {
  const { bodies } = serve();
  render(<TablesBehindDialog />);

  const result = push();
  await asked();
  if (how === 'Cancel') await press('Cancel');
  else await userEvent.keyboard('{Escape}');

  await expect(result).resolves.toEqual({ cancelled: true });
  expect(bodies).toHaveLength(1);
  await gone();
});

it('should drop the question when the branch changes', async () => {
  const { bodies } = serve();
  render(<TablesBehindDialog />);

  const result = push();
  await asked();
  act(() => useWorkspaceBranchesStore.setState({ activeBranchId: 'b1', currentBranch: { id: 'b1', name: 'other' } }));

  await expect(result).resolves.toEqual({ cancelled: true });
  expect(bodies).toHaveLength(1);
  await gone();
});

it('should resend to the branch the push started on', async () => {
  const { branches } = serve();
  render(<TablesBehindDialog />);

  const result = push();
  await asked();
  setActiveBranch({ id: 'b1', name: 'other' });
  await press('Push without tables');
  await result;

  expect(branches).toEqual(['b0', 'b0']);
});

it('should not leave a push waiting when the dialog goes away', async () => {
  serve();
  const { unmount } = render(<TablesBehindDialog />);

  const result = push();
  await asked();
  unmount();

  await expect(result).resolves.toEqual({ cancelled: true });
});

it.each([
  ['a name conflict', JSON.stringify({ conflictGroups: [{}] })],
  ['plain text', 'Pull first'],
])('should not ask about %s', async (_case, message) => {
  server.use(http.post('*/app-git/gitpush/app-1/v1', () => HttpResponse.json({ message }, { status: 409 })));
  render(<TablesBehindDialog />);

  await expect(push()).rejects.toMatchObject({ statusCode: 409 });
  expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
});
