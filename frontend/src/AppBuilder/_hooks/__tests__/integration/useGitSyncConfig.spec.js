import { renderHook } from '@testing-library/react';
import useStore from '@/AppBuilder/_stores/store';
import { useWorkspaceBranchesStore } from '@/_stores/workspaceBranchesStore';
import { useGitSyncConfig } from '../../useGitSyncConfig';

jest.mock('@/AppBuilder/_stores/store', () => {
  const { createWithEqualityFn } = require('zustand/traditional');
  return { __esModule: true, default: createWithEqualityFn(() => ({})) };
});
jest.mock('@/_stores/workspaceBranchesStore', () => {
  const { createWithEqualityFn } = require('zustand/traditional');
  return { useWorkspaceBranchesStore: createWithEqualityFn(() => ({})) };
});

const defaultBranchFor = ({ orgGit = null, orgGitConfig = null }) => {
  useStore.setState({ orgGit, license: { featureAccess: {} } }, true);
  useWorkspaceBranchesStore.setState({ orgGitConfig }, true);
  return renderHook(() => useGitSyncConfig()).result.current.defaultBranch;
};

// BUG-24: the editor's version switcher names the git draft after this branch, and its hint reads
// "Latest commit to <branch> will appear here". It must be the configured branch for every provider.
describe('useGitSyncConfig | defaultBranch', () => {
  it.each([
    ['Bitbucket', { git_bitbucket: { is_enabled: true, bitbucket_branch: 'master' } }],
    ['GitLab', { git_lab: { is_enabled: true, gitlab_branch: 'master' } }],
    ['GitHub', { git_https: { is_enabled: true, github_branch: 'master' } }],
  ])('uses the configured %s branch', (_provider, orgGit) => {
    expect(defaultBranchFor({ orgGit })).toBe('master');
  });

  it('prefers the default branch resolved by the branches store (env-config placeholders stay out)', () => {
    expect(
      defaultBranchFor({
        orgGit: { git_bitbucket: { is_enabled: true, bitbucket_branch: '{{BITBUCKET_BRANCH}}' } },
        orgGitConfig: { default_git_branch: 'release' },
      })
    ).toBe('release');
  });

  it('falls back to main when no branch is configured', () => {
    expect(defaultBranchFor({})).toBe('main');
  });
});
