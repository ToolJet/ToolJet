import React from 'react';
import { render, screen, fireEvent } from '@testing-library/react';
import { WorkspaceGitCTA } from '../index';

let mockBranchState: Record<string, unknown>;

jest.mock('@/_stores/workspaceBranchesStore', () => ({
  useWorkspaceBranchesStore: (selector: (state: unknown) => unknown) => selector(mockBranchState),
}));
jest.mock('@/_stores/licenseStore', () => ({
  useLicenseStore: (selector: (state: unknown) => unknown) => selector({ featureAccess: { gitSync: true } }),
}));
jest.mock('@/_ui/WorkspaceGitSyncModal', () => ({ WorkspaceGitSyncModal: () => null }));
jest.mock('@/pages/shared/components/GitSyncModals', () => ({
  PushAppsModal: ({ resourceType }: { resourceType: string }) => <div data-testid="push-modal">{resourceType}</div>,
}));

const cy = (id: string) => document.querySelector(`[data-cy="${id}"]`) as HTMLElement;

const setState = (overrides: Record<string, unknown> = {}) => {
  mockBranchState = {
    currentBranch: { name: 'main', is_default: true },
    orgGitConfig: { default_git_branch: 'main' },
    isMultiBranchingEnabled: false,
    isGitSyncConfigured: true,
    hasUnsyncedDatasources: false,
    isActiveTableUnsynced: false,
    actions: { checkBranchExistsOnRemote: jest.fn() },
    ...overrides,
  };
};

describe('WorkspaceGitCTA on the database page', () => {
  test('should not offer Commit, which would push apps and no tables', () => {
    setState({ isActiveTableUnsynced: true });
    render(<WorkspaceGitCTA isTooljetDbPage />);

    expect(cy('workspace-git-commit-button')).toBeNull();
    expect(cy('workspace-git-sync-tables-button')).toBeInTheDocument();
  });

  test('should offer Sync but not Commit on a feature branch with multi-branching', () => {
    setState({
      isMultiBranchingEnabled: true,
      isActiveTableUnsynced: true,
      currentBranch: { name: 'feature', is_default: false },
    });
    render(<WorkspaceGitCTA isTooljetDbPage />);

    expect(cy('workspace-git-commit-button')).toBeNull();
    expect(cy('workspace-git-sync-tables-button')).toBeInTheDocument();
  });

  test('should hide Commit and Sync on the default branch with multi-branching', () => {
    setState({ isMultiBranchingEnabled: true, isActiveTableUnsynced: true });
    render(<WorkspaceGitCTA isTooljetDbPage />);

    expect(cy('workspace-git-commit-button')).toBeNull();
    expect(cy('workspace-git-sync-tables-button')).toBeNull();
  });

  test.each([
    ['single-branch, on the default branch', false, { name: 'main', is_default: true }],
    ['multi-branch, on the configured but not default branch', true, { name: 'release', is_default: false }],
  ])('should go by the default flag, not the configured name (%s)', (_, multi, currentBranch) => {
    setState({
      isMultiBranchingEnabled: multi,
      isActiveTableUnsynced: true,
      orgGitConfig: { default_git_branch: 'release' },
      currentBranch,
    });
    render(<WorkspaceGitCTA isTooljetDbPage />);

    expect(cy('workspace-git-sync-tables-button')).toBeInTheDocument();
  });

  test('should show Sync only when the open table is unsynced (hidden for a synced or no open table)', () => {
    setState({ isActiveTableUnsynced: false });
    const { unmount } = render(<WorkspaceGitCTA isTooljetDbPage />);
    expect(cy('workspace-git-sync-tables-button')).toBeNull();
    unmount();

    setState({ isActiveTableUnsynced: true });
    render(<WorkspaceGitCTA isTooljetDbPage />);
    expect(cy('workspace-git-sync-tables-button')).toBeInTheDocument();
  });

  test('should render Sync as a danger-toned Rocket button', () => {
    setState({ isActiveTableUnsynced: true });
    render(<WorkspaceGitCTA isTooljetDbPage />);

    const button = cy('workspace-git-sync-tables-button');
    expect(button).toHaveTextContent('Sync');
    expect(button).not.toHaveAttribute('style');
  });

  test('should hide Sync in single-branch mode when not on the default branch or with no branch', () => {
    setState({ isActiveTableUnsynced: true, currentBranch: { name: 'feature', is_default: false } });
    const { unmount } = render(<WorkspaceGitCTA isTooljetDbPage />);
    expect(cy('workspace-git-sync-tables-button')).toBeNull();
    unmount();

    setState({ isActiveTableUnsynced: true, currentBranch: null });
    render(<WorkspaceGitCTA isTooljetDbPage />);
    expect(cy('workspace-git-sync-tables-button')).toBeNull();
  });

  test('should not show the table Sync on the data sources page', () => {
    setState({ isActiveTableUnsynced: true });
    render(<WorkspaceGitCTA isDataSourcesPage />);

    expect(cy('workspace-git-sync-tables-button')).toBeNull();
  });

  test('should open the push modal for tables from Sync', () => {
    setState({ isActiveTableUnsynced: true });
    render(<WorkspaceGitCTA isTooljetDbPage />);

    fireEvent.click(cy('workspace-git-sync-tables-button'));

    expect(screen.getByTestId('push-modal')).toHaveTextContent('tooljetdb');
  });

  test('should not offer Commit on other pages', () => {
    setState();
    render(<WorkspaceGitCTA />);

    expect(cy('workspace-git-commit-button')).toBeNull();
  });
});
