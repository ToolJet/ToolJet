// A workspace keeps the config of every git provider it was ever connected to; only the active one has
// is_enabled. App git config responses carry no git_type, so the active provider is read from that flag.
const PROVIDERS = [
  {
    key: 'git_https',
    type: 'github_https',
    label: 'GitHub',
    repoUrl: (c) => c.https_url || c.repository || '',
    branch: (c) => c.github_branch,
  },
  {
    key: 'git_lab',
    type: 'gitlab',
    label: 'GitLab',
    repoUrl: (c) => c.gitlab_url || '',
    branch: (c) => c.gitlab_branch,
  },
  {
    key: 'git_bitbucket',
    type: 'bitbucket',
    label: 'Bitbucket',
    // Bitbucket stores no clone URL, so it is built from workspace + repo slug.
    repoUrl: (c) =>
      c.bitbucket_workspace && c.bitbucket_repo_slug
        ? `https://bitbucket.org/${c.bitbucket_workspace}/${c.bitbucket_repo_slug}`
        : '',
    branch: (c) => c.bitbucket_branch,
  },
];

// The enabled provider; with none enabled, the first one stored, as before.
const activeProvider = (orgGit) =>
  PROVIDERS.find((p) => orgGit?.[p.key]?.is_enabled) ?? PROVIDERS.find((p) => orgGit?.[p.key]);

export const getGitRepoUrl = (orgGit) => {
  const provider = activeProvider(orgGit);
  return provider ? provider.repoUrl(orgGit[provider.key]) : '';
};

export const getGitDefaultBranch = (orgGit) => {
  const provider = activeProvider(orgGit);
  return (provider && provider.branch(orgGit[provider.key])) || '';
};

// Display name of the active provider. Takes a workspace config (git_type) or an app config (is_enabled); undefined if unknown.
export const getGitProviderName = (config) =>
  (PROVIDERS.find((p) => p.type === config?.git_type) ?? activeProvider(config))?.label;
