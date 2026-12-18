import {
  approvedCommitNote,
  changedInGitNote,
  providerName,
  pullRequestAction,
  requestTerms,
  statusErrorNote,
} from '../branchPullRequest';

// With git branching on, a branch's pull request is created only once every app committed on it is approved.
const status = (overrides) => ({ pullRequest: null, apps: [], ready: true, ...overrides });

describe('the branch menu pull request button', () => {
  it('creates a pull request once every committed app is approved', () => {
    expect(pullRequestAction(status({ apps: [{ name: 'Orders', status: 'approved' }] }))).toEqual({
      label: 'Create pull request',
      url: null,
      disabled: false,
      reason: null,
    });
  });

  // The pull request comes first: reviews are requested on it, and ToolJet's check on it holds the merge.
  it('creates a pull request before the apps are approved', () => {
    const action = pullRequestAction(
      status({
        ready: false,
        apps: [
          { name: 'Orders', status: 'approved' },
          { name: 'Invoices', status: 'none' },
          { name: 'Reports', status: 'changes_requested' },
          { name: 'Scratch', status: 'uncommitted' },
        ],
      })
    );
    expect(action).toEqual({ label: 'Create pull request', url: null, disabled: false, reason: null });
  });

  it('opens the pull request that is already open', () => {
    const action = pullRequestAction(
      status({ ready: false, pullRequest: { status: 'open', url: 'https://git.example/pr/42' } })
    );
    expect(action).toEqual({
      label: 'View pull request',
      url: 'https://git.example/pr/42',
      disabled: false,
      reason: null,
    });
  });

  it('offers a new pull request after the last one was merged', () => {
    const action = pullRequestAction(status({ pullRequest: { status: 'merged', url: 'https://git.example/pr/41' } }));
    expect(action).toMatchObject({ label: 'Create pull request', url: null, disabled: false });
  });

  it('stays usable while the status is unknown', () => {
    expect(pullRequestAction(null)).toMatchObject({ disabled: false, label: 'Create pull request' });
  });
});

// The review's approved step names the commit ToolJet's pull request comment is for: a later commit needs a new
// approval before the pull request can merge.
describe("the review's note about the approved commit", () => {
  const SHA = 'abcdef1234567890abcdef1234567890abcdef12';

  it('names the commit once the pull request comment does', () => {
    expect(approvedCommitNote(status({ reviewComment: { state: 'approved', commit: SHA } }))).toBe(
      'Approved for commit abcdef1. A new commit needs a new approval.'
    );
  });

  it('says nothing until the branch is approved and the pull request is open', () => {
    expect(approvedCommitNote(status({ reviewComment: { state: 'pending', commit: SHA } }))).toBeNull();
    expect(approvedCommitNote(status({ reviewComment: { state: 'approved', commit: null } }))).toBeNull();
    expect(approvedCommitNote(null)).toBeNull();
  });
});

// A commit pushed in git can change an approved app without ToolJet pulling it: its approval does not cover the pull
// request's head, and the review says what to do instead of sending the builder to merge.
describe("the review's note when git changed the approved app", () => {
  const apps = (status) => [
    { versionId: 'v-1', name: 'Orders', status },
    { versionId: 'v-2', name: 'Invoices', status: 'approved' },
  ];

  it('says to pull the change into ToolJet, after which it needs a new approval', () => {
    expect(changedInGitNote(status({ apps: apps('changed_in_git') }), 'v-1')).toBe(
      'Orders changed in git after it was approved. Pull it in ToolJet; it then needs a new approval.'
    );
  });

  it('says nothing for an app git did not change, or while the status is unknown', () => {
    expect(changedInGitNote(status({ apps: apps('changed_in_git') }), 'v-2')).toBeNull();
    expect(changedInGitNote(status({ apps: apps('approved') }), 'v-1')).toBeNull();
    expect(changedInGitNote(null, 'v-1')).toBeNull();
  });
});

// ToolJet posts its status `tooljet/approval` after a review step has returned, so a refusal reaches nobody unless the
// review status carries it: the review panel and the branch menu warn with what to fix.
describe("the warning when ToolJet's status could not be posted", () => {
  const GITHUB = { git_https: { is_enabled: true } };
  const GITLAB = { git_lab: { is_enabled: true } };
  const refused = (statusError) => status({ reviewComment: { state: 'approved', commit: 'abc', statusError } });

  it('names the GitHub App permission when GitHub refuses it', () => {
    expect(statusErrorNote(refused('permission'), GITHUB)).toBe(
      "ToolJet can't post its approval status on this pull request. Ask a GitHub admin to give ToolJet's GitHub App " +
        'the "Commit statuses: Read and write" permission and accept it on the installation.'
    );
  });

  it("names the access token's scope and role when GitLab refuses it", () => {
    expect(statusErrorNote(refused('permission'), GITLAB)).toBe(
      "ToolJet can't post its approval status on this merge request. Check that ToolJet's GitLab access token has " +
        'the api scope and at least the Developer role.'
    );
  });

  it('says it will try again after any other refusal', () => {
    expect(statusErrorNote(refused('failed'), GITHUB)).toBe(
      "ToolJet couldn't post its approval status on this pull request. It tries again at the next review step or commit."
    );
  });

  it('says nothing while the status goes through, or with no comment kept', () => {
    expect(statusErrorNote(refused(null), GITHUB)).toBeNull();
    expect(statusErrorNote(status({ reviewComment: null }), GITHUB)).toBeNull();
    expect(statusErrorNote(null, GITHUB)).toBeNull();
  });
});

// A GitLab workspace calls it a merge request, numbered !7; GitHub (and any workspace with no provider) a pull request, #7.
describe('what the git provider calls a pull request', () => {
  const GITLAB = { git_lab: { is_enabled: true }, git_https: { is_enabled: false } };

  it('is a merge request on GitLab, numbered with !', () => {
    expect(requestTerms(GITLAB)).toMatchObject({ noun: 'merge request', short: 'MR' });
    expect(requestTerms(GITLAB).ref(7)).toBe('MR !7');
  });

  it('is a pull request on GitHub, or while the provider is unknown', () => {
    expect(requestTerms({ git_https: { is_enabled: true } })).toMatchObject({ noun: 'pull request', short: 'PR' });
    expect(requestTerms(undefined).ref(7)).toBe('PR #7');
  });

  it('names the active provider, including Bitbucket', () => {
    expect(providerName({ git_bitbucket: { is_enabled: true }, git_https: { is_enabled: false } })).toBe('Bitbucket');
    expect(providerName({ git_lab: { is_enabled: true } })).toBe('GitLab');
    expect(providerName(undefined)).toBe('GitHub');
  });

  it('names the branch menu button for it', () => {
    expect(pullRequestAction(status(), GITLAB).label).toBe('Create merge request');
    expect(pullRequestAction(status({ pullRequest: { status: 'open', url: 'u' } }), GITLAB).label).toBe(
      'View merge request'
    );
  });
});
