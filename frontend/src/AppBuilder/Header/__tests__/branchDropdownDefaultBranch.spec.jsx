import React from 'react';
import { screen, waitFor } from '@testing-library/react';
import config from 'config';
import { AppBuilderTestSession } from '@/test/app-builder';
import { BranchDropdown } from '../BranchDropdown';

// The default branch kept its loading state (the Fetch PRs button) while the git data loads —
// only the Switch branch button popped in once the branches call landed.
const mainBranch = { id: 'b-main', name: 'main', isDefault: true, is_default: true };
const featureBranch = { id: 'b-feature', name: 'feat/checkout', isDefault: false };

const orgGit = {
  is_branching_enabled: true,
  default_branch: 'main',
  git_https: { is_enabled: true, git_url: 'https://github.com/acme/repo.git' },
};

describe('the app builder branch selector on the default branch', () => {
  it('holds the Switch branch button in place until the git data lands', async () => {
    let releaseBranches;
    const branchesGate = new Promise((resolve) => (releaseBranches = resolve));
    const session = new AppBuilderTestSession({
      scenario: {
        surface: 'app-editor',
        capabilities: {
          network: [
            {
              url: `${config.apiUrl}/workspace-branches`,
              json: {
                branches: [mainBranch, featureBranch],
                active_branch_id: mainBranch.id,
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
    await session.store.act('fetchAppGit', 'org-1', 'v-1');

    session.render(<BranchDropdown appId="app-1" organizationId="org-1" />);
    await session.user.click(await screen.findByRole('button', { name: mainBranch.name }));

    expect(screen.getByText('Loading...')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /Switch branch/ })).toBeDisabled();

    releaseBranches();

    await waitFor(() => expect(screen.getByRole('button', { name: /Switch branch/ })).toBeEnabled());
    expect(screen.getByRole('button', { name: 'Open PR' })).toBeInTheDocument();
  });
});
