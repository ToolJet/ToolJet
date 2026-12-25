// Opening a seeded branch pulls first. A pull the user cancels must not switch to it.
import React from 'react';
import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { toast } from 'react-hot-toast';
import WorkspaceSwitchBranchModal from '../SwitchBranchModal';

const MAIN = { id: 'b-main', name: 'main', is_default: true };
const SEEDED = { id: 'b-seeded', name: 'seeded' };

const mockActions = {
  fetchBranches: jest.fn().mockResolvedValue(),
  fetchRemoteBranches: jest.fn().mockResolvedValue([]),
  resetRemoteBranches: jest.fn(),
  checkBranchExistsOnRemote: jest.fn().mockResolvedValue(true),
  pullWorkspace: jest.fn(),
  switchBranch: jest.fn().mockResolvedValue(),
  resetDeleteState: jest.fn(),
  loadMoreRemoteBranches: jest.fn(),
};
const mockState = {
  branches: [MAIN, SEEDED],
  remoteBranches: [],
  activeBranchId: MAIN.id,
  currentBranch: MAIN,
  orgGitConfig: {},
  visibleCount: 10,
  actions: mockActions,
};
jest.mock('@/_stores/workspaceBranchesStore', () => {
  const useWorkspaceBranchesStore = (selector) => (selector ? selector(mockState) : mockState);
  useWorkspaceBranchesStore.getState = () => mockState;
  return { useWorkspaceBranchesStore };
});
jest.mock('@/_services', () => ({
  authenticationService: { currentSessionValue: { current_organization_id: 'org-1' } },
}));
jest.mock('react-hot-toast', () => ({ toast: { success: jest.fn(), error: jest.fn() } }));

const openSeeded = async (result) => {
  mockActions.pullWorkspace.mockResolvedValue(result);
  render(<WorkspaceSwitchBranchModal show onClose={jest.fn()} />);
  await userEvent.click(await screen.findByText('seeded'));
  await waitFor(() => expect(mockActions.pullWorkspace).toHaveBeenCalledWith('seeded', SEEDED.id));
};

describe('SwitchBranchModal pull that drops tables', () => {
  beforeEach(() => jest.clearAllMocks());

  it('should stay on the branch and clear the spinner when cancelled', async () => {
    await openSeeded({ cancelled: true });

    expect(await screen.findByText('seeded')).toBeInTheDocument();
    expect(mockActions.switchBranch).not.toHaveBeenCalled();
    expect(toast.success).not.toHaveBeenCalled();
  });

  it('should switch once the pull went through', async () => {
    await openSeeded({ success: true });

    await waitFor(() => expect(mockActions.switchBranch).toHaveBeenCalledWith(SEEDED.id));
  });
});
