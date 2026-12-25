// Opening a seeded branch from the editor pulls first. A pull the user cancels must not switch to it.
import React from 'react';
import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { workspaceBranchesService } from '@/_services/workspace_branches.service';
import { SwitchBranchModal } from '../SwitchBranchModal';

const MAIN = { id: 'b-main', name: 'main', is_default: true };
const SEEDED = { id: 'b-seeded', name: 'seeded' };

const mockActions = {
  fetchBranches: jest.fn().mockResolvedValue(),
  fetchRemoteBranches: jest.fn().mockResolvedValue([]),
  resetRemoteBranches: jest.fn(),
  checkBranchExistsOnRemote: jest.fn().mockResolvedValue(true),
  pullWorkspace: jest.fn(),
  resetDeleteState: jest.fn(),
  loadMoreRemoteBranches: jest.fn(),
};
const mockState = {
  branches: [MAIN, SEEDED],
  remoteBranches: [],
  activeBranchId: MAIN.id,
  currentBranch: MAIN,
  visibleCount: 10,
  actions: mockActions,
};
jest.mock('@/_stores/workspaceBranchesStore', () => {
  const useWorkspaceBranchesStore = (selector) => (selector ? selector(mockState) : mockState);
  useWorkspaceBranchesStore.getState = () => mockState;
  return { useWorkspaceBranchesStore };
});
jest.mock('@/AppBuilder/_stores/store', () => ({
  __esModule: true,
  default: (selector) => selector({ branchingEnabled: true, allBranches: [], appStore: { modules: {} } }),
}));
jest.mock('@/_services/workspace_branches.service', () => ({
  workspaceBranchesService: { switchBranch: jest.fn(() => new Promise(() => {})) },
}));
jest.mock('react-hot-toast', () => ({ toast: { success: jest.fn(), error: jest.fn() } }));
jest.mock('../CreateBranchModal', () => ({ CreateBranchModal: () => null }));

const openSeeded = async (result) => {
  mockActions.pullWorkspace.mockResolvedValue(result);
  render(<SwitchBranchModal show onClose={jest.fn()} appId="app-1" organizationId="org-1" />);
  await userEvent.click(await screen.findByText('seeded'));
  await waitFor(() => expect(mockActions.pullWorkspace).toHaveBeenCalledWith('seeded', SEEDED.id));
};

describe('editor SwitchBranchModal pull that drops tables', () => {
  beforeEach(() => jest.clearAllMocks());

  it('should stay on the branch and clear the spinner when cancelled', async () => {
    await openSeeded({ cancelled: true });

    expect(await screen.findByText('seeded')).toBeInTheDocument();
    expect(screen.queryByText('Switching to seeded...')).not.toBeInTheDocument();
    expect(workspaceBranchesService.switchBranch).not.toHaveBeenCalled();
  });

  it('should switch once the pull went through', async () => {
    await openSeeded({ success: true });

    await waitFor(() => expect(workspaceBranchesService.switchBranch).toHaveBeenCalledWith(SEEDED.id, 'app-1'));
  });
});
