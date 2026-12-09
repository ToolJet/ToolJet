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
jest.mock('@ee/modules/Appbuilder/components/GitSyncManager/PushAppsModal', () => ({
  PushAppsModal: ({ resourceType }: { resourceType: string }) => <div data-testid="push-modal">{resourceType}</div>,
}));
jest.mock('@/_components', () => ({ ToolTip: ({ children }: { children: React.ReactNode }) => children }));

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

  test('should hide Commit and Sync when multi-branching is enabled', () => {
    setState({ isMultiBranchingEnabled: true, isActiveTableUnsynced: true });
    render(<WorkspaceGitCTA isTooljetDbPage />);

    expect(cy('workspace-git-commit-button')).toBeNull();
    expect(cy('workspace-git-sync-tables-button')).toBeNull();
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

  test('should style Sync as the App Builder header button does', () => {
    setState({ isActiveTableUnsynced: true });
    render(<WorkspaceGitCTA isTooljetDbPage />);

    const button = cy('workspace-git-sync-tables-button');
    expect(button).toHaveAttribute('data-unsynced', 'true');
    expect(button).toHaveTextContent('Sync');
    expect(button.parentElement).toHaveClass('lifecycle-cta-button');
  });

  test('should hide Sync when the workspace is not on the default branch or has no branch', () => {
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
