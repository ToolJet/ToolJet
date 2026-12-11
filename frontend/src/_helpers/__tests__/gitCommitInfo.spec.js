import {
  commitFromBranch,
  commitFromVersion,
  isGitStatusUnknown,
  versionHasUncommittedChanges,
} from '../gitCommitInfo';

describe('commitFromVersion', () => {
  it('should read the camelCase fields the versions endpoint returns', () => {
    expect(
      commitFromVersion({
        syncedCommitSha: 'a3f9c21',
        syncedCommitMessage: 'Add sales dashboard filters',
        syncedAt: '2026-11-13T10:42:00.000Z',
      })
    ).toEqual({ sha: 'a3f9c21', message: 'Add sales dashboard filters', at: '2026-11-13T10:42:00.000Z' });
  });

  it('should read the snake_case fields a decamelized response would carry', () => {
    expect(
      commitFromVersion({
        synced_commit_sha: 'a3f9c21',
        synced_commit_message: 'Add sales dashboard filters',
        synced_at: '2026-11-13T10:42:00.000Z',
      })
    ).toEqual({ sha: 'a3f9c21', message: 'Add sales dashboard filters', at: '2026-11-13T10:42:00.000Z' });
  });

  it('should return null when the version has no commit, so the tag stays closed', () => {
    expect(commitFromVersion({ syncedCommitSha: null, syncedCommitMessage: 'orphan message' })).toBeNull();
    expect(commitFromVersion(undefined)).toBeNull();
  });

  it('should keep a commit whose message and time are missing', () => {
    expect(commitFromVersion({ syncedCommitSha: 'a3f9c21' })).toEqual({ sha: 'a3f9c21', message: null, at: null });
  });
});

describe('commitFromBranch', () => {
  it('should read the workspace pull commit in either casing', () => {
    const expected = { sha: 'b7e4d10', message: 'Release 3.21', at: '2026-11-13T10:42:00.000Z' };
    expect(
      commitFromBranch({
        workspacePullCommitSha: 'b7e4d10',
        workspacePullCommitMessage: 'Release 3.21',
        workspacePullAt: '2026-11-13T10:42:00.000Z',
      })
    ).toEqual(expected);
    expect(
      commitFromBranch({
        workspace_pull_commit_sha: 'b7e4d10',
        workspace_pull_commit_message: 'Release 3.21',
        workspace_pull_at: '2026-11-13T10:42:00.000Z',
      })
    ).toEqual(expected);
  });

  it('should return null for a branch that has never been pulled', () => {
    expect(commitFromBranch({ name: 'feature/dashboard' })).toBeNull();
    expect(commitFromBranch(null)).toBeNull();
  });
});

describe('versionHasUncommittedChanges', () => {
  it('should be true when the draft carries the dirty flag', () => {
    expect(versionHasUncommittedChanges({ versionType: 'version', isSynced: true, hasUncommittedChanges: true })).toBe(
      true
    );
  });

  // Feature-branch drafts copied through createVersion keep isSynced=false but not the flag.
  it('should be true for a never-pushed feature-branch draft without the flag', () => {
    expect(versionHasUncommittedChanges({ versionType: 'branch', isSynced: false, hasUncommittedChanges: false })).toBe(
      true
    );
    expect(versionHasUncommittedChanges({ version_type: 'branch', is_synced: false })).toBe(true);
  });

  it('should be false for a pushed feature-branch draft with no edits', () => {
    expect(versionHasUncommittedChanges({ versionType: 'branch', isSynced: true, hasUncommittedChanges: false })).toBe(
      false
    );
  });

  // Apps from before git sync was enabled are unsynced on the default branch; they must not all light up.
  it('should be false for an unsynced default-branch draft', () => {
    expect(
      versionHasUncommittedChanges({ versionType: 'version', isSynced: false, hasUncommittedChanges: false })
    ).toBe(false);
  });

  it('should be false for a pull stub and for no version', () => {
    expect(versionHasUncommittedChanges({ versionType: 'branch', isSynced: false, isStub: true })).toBe(false);
    expect(versionHasUncommittedChanges(null)).toBe(false);
  });
});

describe('isGitStatusUnknown', () => {
  // Synced before the upgrade that started recording commits: its edits since were not tracked.
  it('should be true for a synced version with no recorded commit and no uncommitted flag', () => {
    expect(isGitStatusUnknown({ versionType: 'version', isSynced: true, syncedCommitSha: null })).toBe(true);
    expect(isGitStatusUnknown({ version_type: 'branch', is_synced: true, has_uncommitted_changes: false })).toBe(true);
  });

  // A draft replaced from a saved version has no commit yet but is flagged, and the server blocks
  // a pull on it, so the header must say it is uncommitted rather than show nothing.
  it('should be false for a synced version flagged uncommitted, even with no recorded commit', () => {
    expect(isGitStatusUnknown({ versionType: 'version', isSynced: true, hasUncommittedChanges: true })).toBe(false);
    expect(isGitStatusUnknown({ version_type: 'branch', is_synced: true, has_uncommitted_changes: true })).toBe(false);
  });

  it('should be false once a push or pull has recorded a commit', () => {
    expect(isGitStatusUnknown({ isSynced: true, syncedCommitSha: 'a3f9c21', hasUncommittedChanges: true })).toBe(false);
  });

  it('should be false for a never-pushed version, which is known to be uncommitted or not in git', () => {
    expect(isGitStatusUnknown({ versionType: 'branch', isSynced: false })).toBe(false);
    expect(isGitStatusUnknown({ versionType: 'version', is_synced: false })).toBe(false);
    expect(isGitStatusUnknown(null)).toBe(false);
  });
});
