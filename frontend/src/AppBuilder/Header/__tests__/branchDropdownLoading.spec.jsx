import React from 'react';
import { screen, waitFor } from '@testing-library/react';
import config from 'config';
import { AppBuilderTestSession } from '@/test/app-builder';
import { BranchDropdown } from '../BranchDropdown';

// Opening the branch selector on the DEFAULT branch shows a loading state while the git data
// (branches + PRs) is still in flight. On a FEATURE branch the same in-flight fetch showed
// nothing: the popover opened with no loading hint and without the Switch branch button, which
// then popped in once the branches call landed.
const mainBranch = { id: 'b-main', name: 'main', isDefault: true, is_default: true };
const featureBranch = {
  id: 'b-feature',
  name: 'feat/checkout',
  isDefault: false,
  created_by: 'dev@tooljet.com',
  createdAt: '2026-12-01T00:00:00.000Z',
};

const orgGit = {
  is_branching_enabled: true,
  default_branch: 'main',
  git_https: { is_enabled: true, git_url: 'https://github.com/acme/repo.git' },
};

const startSession = (branchesGate) =>
  new AppBuilderTestSession({
    scenario: {
      surface: 'app-editor',
      capabilities: {
        network: [
          {
            url: `${config.apiUrl}/workspace-branches`,
            json: {
              branches: [mainBranch, featureBranch],
              active_branch_id: featureBranch.id,
              is_multi_branching_enabled: true,
            },
          },
          {
            url: `${config.apiUrl}/git-sync/:workspaceId/status`,
            json: { is_git_sync_configured: true, git_sync_licensed: true },
          },
          { url: `${config.apiUrl}/git-sync/:workspaceId`, json: { organization_git: orgGit } },
          {
            url: `${config.apiUrl}/app-git/:workspaceId/app/:versionId/configs`,
            json: { app_git: { is_git_sync_configured: true, org_git: orgGit } },
          },
          { url: `${config.apiUrl}/app-git/:organizationId/app/:appId/pull-requests`, json: { pull_requests: [] } },
          {
            url: `${config.apiUrl}/app-git/:organizationId/app/:appId/branches`,
            json: async () => {
              await branchesGate;
              return { branches: [mainBranch, featureBranch] };
            },
          },
        ],
      },
    },
  });

describe('the app builder branch selector on a feature branch', () => {
  it('shows a loading state and a disabled Switch branch button until the git data lands', async () => {
    let releaseBranches;
    const session = startSession(new Promise((resolve) => (releaseBranches = resolve)));
    await session.store.act('fetchAppGit', 'org-1', 'v-1');

    session.render(<BranchDropdown appId="app-1" organizationId="org-1" />);

    // Wait until the workspace branch context says we are on the feature branch — the branches
    // call is still in flight at this point.
    await session.user.click(await screen.findByRole('button', { name: featureBranch.name }));

    expect(screen.getByText('Loading branch info...')).toBeInTheDocument();
    expect(screen.queryByText('Fetch branch info')).not.toBeInTheDocument();
    expect(screen.getByRole('button', { name: /Switch branch/ })).toBeDisabled();

    releaseBranches();

    await waitFor(() => expect(screen.getByRole('button', { name: /Switch branch/ })).toBeEnabled());
    expect(screen.queryByText('Loading branch info...')).not.toBeInTheDocument();
    expect(screen.getByText('Fetch branch info')).toBeInTheDocument();
  });
});
