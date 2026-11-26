import { buildGitPrUrl } from '@/_helpers/gitPrUrl';
import { getGitRepoUrl, getGitDefaultBranch } from '@/_helpers/gitProviderConfig';

// What the branch menu's pull request button does, from the branch's review status (see
// workspaceBranchesService.getBranchReviewStatus). With git branching on, every app committed on the branch needs an
// approved review before its pull request is created.

const WAITING = new Set(['none', 'open', 'changes_requested']);

export const pullRequestAction = (status) => {
  if (status?.pullRequest?.status === 'open')
    return { label: 'View pull request', url: status.pullRequest.url, disabled: false, reason: null };
  // Unknown (still loading, or the status could not be read): the server-side checks still apply in git.
  if (!status || status.ready) return { label: 'Create pull request', url: null, disabled: false, reason: null };
  const waiting = status.apps.filter((app) => WAITING.has(app.status)).map((app) => app.name);
  return {
    label: 'Create pull request',
    url: null,
    disabled: true,
    reason: waiting.length
      ? `Needs an approved review first: ${waiting.join(', ')}`
      : 'Every app committed on this branch needs an approved review first',
  };
};

// The commit ToolJet's pull request comment approves, once every app is approved and the pull request is open.
export const approvedCommitNote = (status) => {
  const comment = status?.reviewComment;
  if (comment?.state !== 'approved' || !comment.commit) return null;
  return `Approved for commit ${comment.commit.slice(0, 7)}. A new commit needs a new approval.`;
};

// Provider config reads come from the shared helpers (GitHub, GitLab and Bitbucket).
export const resolveDefaultBranchName = (orgGit) => getGitDefaultBranch(orgGit) || 'main';
// Only assert a provider when one is actually known/enabled; otherwise leave it undefined so
// buildGitPrUrl falls back to host detection instead of mislabeling the repo as GitHub.
const resolveGitType = (orgGit) =>
  orgGit?.git_type ||
  orgGit?.gitType ||
  (orgGit?.git_lab?.is_enabled
    ? 'gitlab'
    : orgGit?.git_https?.is_enabled
      ? 'github_https'
      : orgGit?.git_bitbucket?.is_enabled
        ? 'bitbucket'
        : undefined);

// Where the pull request button goes: the branch's open pull request, else the provider's page for a new one.
export const pullRequestUrl = (status, orgGit, branchName) =>
  pullRequestAction(status).url ??
  buildGitPrUrl({
    repoUrl: getGitRepoUrl(orgGit),
    gitType: resolveGitType(orgGit),
    sourceBranch: branchName,
    defaultBranch: resolveDefaultBranchName(orgGit),
  });
