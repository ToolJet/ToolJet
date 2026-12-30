import { act, renderHook, waitFor } from '@testing-library/react';
import { useRemoteBranch } from '../use-remote-branch';

const mockFetchRemoteBranches = jest.fn();
const mockState = {
  orgGitConfig: { git_type: 'gitlab' },
  actions: { fetchRemoteBranches: mockFetchRemoteBranches },
};

jest.mock('@/_stores/workspaceBranchesStore', () => ({
  useWorkspaceBranchesStore: (selector) => selector(mockState),
}));

beforeEach(() => {
  mockFetchRemoteBranches.mockReset();
  mockState.orgGitConfig = { git_type: 'gitlab' };
});

it('offers a PR only after the current provider confirms the source branch', async () => {
  mockFetchRemoteBranches.mockResolvedValueOnce([{ name: 'qa-gitlab' }]).mockResolvedValueOnce([]);
  const { result, rerender } = renderHook(() => useRemoteBranch(true, 'qa-gitlab'));

  expect(result.current).toBe(false);
  await waitFor(() => expect(result.current).toBe(true));

  mockState.orgGitConfig = { git_type: 'github_https' };
  await act(async () => rerender());

  expect(result.current).toBe(false);
});

it('ignores a previous provider response received after switching', async () => {
  let finishGitLabRequest;
  mockFetchRemoteBranches
    .mockReturnValueOnce(new Promise((resolve) => (finishGitLabRequest = resolve)))
    .mockResolvedValueOnce([]);
  const { result, rerender } = renderHook(() => useRemoteBranch(true, 'qa-gitlab'));

  mockState.orgGitConfig = { git_type: 'github_https' };
  await act(async () => rerender());
  await act(async () => finishGitLabRequest([{ name: 'qa-gitlab' }]));

  expect(result.current).toBe(false);
});
