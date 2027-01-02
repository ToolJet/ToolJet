import { buildGitPrUrl } from '@/_helpers/gitPrUrl';
import { getGitRepoUrl, getGitDefaultBranch, getGitProviderName } from '@/_helpers/gitProviderConfig';

// What the branch menu's pull request button does, from the branch's review status (see
// workspaceBranchesService.getBranchReviewStatus). The pull request comes first: reviews are requested on it, and
// ToolJet's check on it holds the merge until every app committed on the branch is approved.
export const pullRequestAction = (status, orgGit) => {
  const { noun } = requestTerms(orgGit);
  return status?.pullRequest?.status === 'open'
    ? { label: `View ${noun}`, url: status.pullRequest.url, disabled: false, reason: null }
    : { label: `Create ${noun}`, url: null, disabled: false, reason: null };
};

// The commit ToolJet's pull request comment approves, once every app is approved and the pull request is open.
export const approvedCommitNote = (status) => {
  const comment = status?.reviewComment;
  if (comment?.state !== 'approved' || !comment.commit) return null;
  return `Approved for commit ${comment.commit.slice(0, 7)}. A new commit needs a new approval.`;
};

// A commit pushed in git changed this approved app and ToolJet has not pulled it: the approval does not cover the pull
// request's head, so merging is not the next step.
export const changedInGitNote = (status, versionId) => {
  const app = status?.apps?.find((entry) => entry.versionId === versionId);
  if (app?.status !== 'changed_in_git') return null;
  return `${app.name} changed in git after it was approved. Pull it in ToolJet; it then needs a new approval.`;
};

export const providerName = (orgGit) => getGitProviderName(orgGit) || 'GitHub';

// What the active git provider calls a pull request, and how it numbers one: GitLab's merge request !7, GitHub's #7.
export const requestTerms = (orgGit) =>
  providerName(orgGit) === 'GitLab'
    ? { noun: 'merge request', short: 'MR', ref: (number) => `MR !${number}` }
    : { noun: 'pull request', short: 'PR', ref: (number) => `PR #${number}` };

// ToolJet posts its approval status after a review step has returned, so a refusal shows only here: what to fix when
// the git provider refused ToolJet's access, else that it retries.
export const statusErrorNote = (status, orgGit) => {
  const error = status?.reviewComment?.statusError;
  if (!error) return null;
  const gitlab = providerName(orgGit) === 'GitLab';
  const request = requestTerms(orgGit).noun;
  if (error !== 'permission')
    return `ToolJet couldn't post its approval status on this ${request}. It tries again at the next review step or commit.`;
  return gitlab
    ? "ToolJet can't post its approval status on this merge request. Check that ToolJet's GitLab access token has the api scope and at least the Developer role."
    : 'ToolJet can\'t post its approval status on this pull request. Ask a GitHub admin to give ToolJet\'s GitHub App the "Commit statuses: Read and write" permission and accept it on the installation.';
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
