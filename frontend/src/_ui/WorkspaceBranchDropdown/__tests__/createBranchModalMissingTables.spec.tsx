import React from 'react';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { WorkspaceCreateBranchModal } from '../CreateBranchModal';
import { showActionToast } from '@/_components/NotificationCenter/NotificationToast';
import { settleWaitingModal } from '@/_helpers/backgroundJobs';
import { useWorkspaceBranchesStore } from '@/_stores/workspaceBranchesStore';

jest.mock('@/_components/NotificationCenter/NotificationToast', () => ({ showActionToast: jest.fn() }));

test('the success toast names the tables the new branch is missing', async () => {
  const initial = useWorkspaceBranchesStore.getState();
  const createBranch = jest.fn().mockResolvedValue({ enqueued: true });
  useWorkspaceBranchesStore.setState({
    actions: { ...initial.actions, createBranch, fetchBranches: jest.fn(), switchBranch: jest.fn() },
  });
  const safeMessage = "Couldn't add these ToolJet Database tables: orders.";

  render(<WorkspaceCreateBranchModal onClose={jest.fn()} onSuccess={jest.fn()} />);
  fireEvent.change(screen.getByPlaceholderText(/branch name/i), { target: { value: 'feature-x' } });
  fireEvent.click(screen.getByRole('button', { name: /create branch/i }));
  await waitFor(() => expect(createBranch).toHaveBeenCalled());
  settleWaitingModal({
    type: 'success',
    metadata: {
      source: 'git-sync',
      action: 'git-create-branch',
      branchName: 'feature-x',
      error: { code: 'TJDB_PULL_FAILED', safeMessage },
    },
  });

  await waitFor(() =>
    expect(showActionToast).toHaveBeenCalledWith({
      type: 'success',
      message: `Branch created successfully! ${safeMessage}`,
    })
  );
  useWorkspaceBranchesStore.setState(initial, true);
});
