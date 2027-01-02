// Most pulls start from the Pull dialog, which stays open under the question.
import '@/test/setupMsw';
import React from 'react';
import { http, HttpResponse } from 'msw';
import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { server } from '@/test/msw/server';
import { useWorkspaceBranchesStore } from '@/_stores/workspaceBranchesStore';
import { WorkspaceGitSyncModal } from '@/_ui/WorkspaceGitSyncModal';
import { TableDropsDialog } from '..';

const DROP = { dropId: 'd1', tableId: 't1', name: 'orders', usedBy: [], keptIn: [] };
const QUESTION = 'Pull and delete a table?';

const onClose = jest.fn();
let bodies: Array<{ approvedTableDrops?: string[] }>;

beforeEach(() => {
  jest.clearAllMocks();
  bodies = [];
  server.use(
    http.post('*/workspace-branches/pull', async ({ request }) => {
      bodies.push((await request.json()) as { approvedTableDrops?: string[] });
      return bodies.at(-1)?.approvedTableDrops
        ? HttpResponse.json({ success: true })
        : HttpResponse.json({ message: JSON.stringify({ tableDrops: [DROP] }) }, { status: 409 });
    }),
    http.get('*/workspace-branches/:id/uncommitted-status', () => HttpResponse.json({}))
  );
  const { actions } = useWorkspaceBranchesStore.getState() as { actions: object };
  useWorkspaceBranchesStore.setState({
    activeBranchId: 'b1',
    currentBranch: { id: 'b1', name: 'feature' },
    orgGitConfig: { default_git_branch: 'main' },
    branches: [{ id: 'b1', name: 'feature' }],
    actions: { ...actions, fetchRemoteBranches: jest.fn().mockResolvedValue([]) },
  });
});

const startPull = async () => {
  render(
    <>
      <WorkspaceGitSyncModal allowPush onClose={onClose} />
      <TableDropsDialog />
    </>
  );
  await userEvent.click(screen.getByRole('tab', { name: 'Pull' }));
  await userEvent.click(screen.getByRole('button', { name: 'Pull commit' }));
  await screen.findByText(QUESTION);
};

describe('TableDropsDialog over the Pull dialog', () => {
  it.each([
    ['Escape', () => userEvent.keyboard('{Escape}')],
    ['Cancel', () => userEvent.click(screen.getByRole('button', { name: 'Cancel' }))],
  ])('should close only itself on %s', async (_, dismiss) => {
    await startPull();

    await dismiss();

    await waitFor(() => expect(screen.queryByText(QUESTION)).not.toBeInTheDocument());
    expect(screen.getByRole('button', { name: 'Pull commit' })).toBeEnabled();
    expect(onClose).not.toHaveBeenCalled();
    expect(bodies).toHaveLength(1);
  });

  it('should pull with the ids on confirm', async () => {
    await startPull();

    await userEvent.click(screen.getByRole('button', { name: 'Pull and drop 1 table' }));

    await waitFor(() => expect(onClose).toHaveBeenCalled());
    expect(bodies[1].approvedTableDrops).toEqual(['d1']);
  });
});
