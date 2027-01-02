import React from 'react';
import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { toast } from 'react-hot-toast';
import { WorkspaceGitSyncModal } from '../index';

let mockBranchState: Record<string, unknown>;

jest.mock('@/_stores/workspaceBranchesStore', () => ({
  useWorkspaceBranchesStore: (selector: (state: unknown) => unknown) => selector(mockBranchState),
}));
jest.mock('@/_services/workspace_branches.service', () => ({
  workspaceBranchesService: {},
}));
jest.mock('@/_helpers/active-branch', () => ({
  setActiveBranch: jest.fn(),
  appendBranchName: jest.fn(),
}));
jest.mock('@/_helpers/utils', () => ({ getWorkspaceId: jest.fn() }));
jest.mock('react-hot-toast', () => ({
  toast: { success: jest.fn(), error: jest.fn() },
}));
jest.mock('@/_components/NotificationCenter/NotificationToast', () => ({
  showActionToast: jest.fn(),
}));
jest.mock('@/_ui/WorkspaceBranchDropdown/WorkspacePullConflictModal', () => ({
  PullConflictModal: () => null,
}));

const commitPlaceholder = "Briefly describe the changes you've made";

beforeEach(() => {
  mockBranchState = {
    currentBranch: { name: 'feature', is_default: false },
    orgGitConfig: { default_git_branch: 'main' },
    branches: [{ name: 'feature' }],
    isPushing: false,
    isPulling: false,
    actions: { fetchRemoteBranches: jest.fn().mockResolvedValue([]) },
  };
});

describe('WorkspaceGitSyncModal', () => {
  test('switches between Push and Pull sections when push is allowed', async () => {
    render(<WorkspaceGitSyncModal allowPush onClose={jest.fn()} />);

    const pushTab = screen.getByRole('tab', { name: 'Push' });
    const pullTab = screen.getByRole('tab', { name: 'Pull' });
    expect(pushTab).toBeVisible();
    expect(pullTab).toBeVisible();
    expect(screen.getByPlaceholderText(commitPlaceholder)).toBeVisible();
    expect(screen.queryByText('Pull into')).not.toBeInTheDocument();

    await userEvent.click(pullTab);

    expect(screen.getByText('Pull into')).toBeVisible();
    expect(screen.getByRole('button', { name: 'Pull commit' })).toBeVisible();
    expect(screen.queryByPlaceholderText(commitPlaceholder)).not.toBeInTheDocument();

    await userEvent.click(pushTab);

    expect(screen.getByPlaceholderText(commitPlaceholder)).toBeVisible();
    expect(screen.queryByText('Pull into')).not.toBeInTheDocument();
  });

  test.each([false, true])(
    'requires a commit message before enabling Commit changes (pushOnly=%s)',
    async (pushOnly) => {
      render(<WorkspaceGitSyncModal allowPush pushOnly={pushOnly} onClose={jest.fn()} />);

      const button = screen.getByRole('button', { name: 'Commit changes' });
      const input = screen.getByPlaceholderText(commitPlaceholder);
      expect(button).toBeDisabled();

      await userEvent.type(input, 'Update workspace');
      expect(button).toBeEnabled();

      await userEvent.clear(input);
      expect(button).toBeDisabled();
    }
  );

  test('keeps the dialog open and reports no success when a pull that drops tables is cancelled', async () => {
    const pullWorkspace = jest.fn().mockResolvedValue({ cancelled: true });
    mockBranchState.actions = { fetchRemoteBranches: jest.fn().mockResolvedValue([]), pullWorkspace };
    const onClose = jest.fn();
    render(<WorkspaceGitSyncModal allowPush onClose={onClose} />);

    await userEvent.click(screen.getByRole('tab', { name: 'Pull' }));
    await userEvent.click(screen.getByRole('button', { name: 'Pull commit' }));

    expect(pullWorkspace).toHaveBeenCalled();
    expect(toast.success).not.toHaveBeenCalled();
    expect(onClose).not.toHaveBeenCalled();
  });

  test('hides the tab strip in push-only mode', () => {
    render(<WorkspaceGitSyncModal allowPush pushOnly onClose={jest.fn()} />);

    expect(screen.queryByRole('tablist')).not.toBeInTheDocument();
    expect(screen.queryByRole('tab')).not.toBeInTheDocument();
    expect(screen.getByPlaceholderText(commitPlaceholder)).toBeVisible();
  });
});
