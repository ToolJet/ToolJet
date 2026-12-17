/**
 * Reads the git commit a resource's content currently matches, off the rows the API already
 * returns. Both casings are accepted: the versions endpoint serialises entity fields as-is
 * (camelCase) while the branches endpoint goes through decamelize.
 *
 * Null means "no commit recorded" — a row from before the columns existed, or a resource that
 * has never been pushed or pulled. The header tag treats that as "nothing to show".
 */

const pick = (row, camel, snake) => row?.[camel] ?? row?.[snake] ?? null;

/** The commit an app/module/workflow version was last pushed to or pulled from. */
export function commitFromVersion(version) {
  const sha = pick(version, 'syncedCommitSha', 'synced_commit_sha');
  if (!sha) return null;
  return {
    sha,
    message: pick(version, 'syncedCommitMessage', 'synced_commit_message'),
    at: pick(version, 'syncedAt', 'synced_at'),
  };
}

/** The commit the workspace's last pull landed on, for the dashboard header. */
export function commitFromBranch(branch) {
  const sha = pick(branch, 'workspacePullCommitSha', 'workspace_pull_commit_sha');
  if (!sha) return null;
  return {
    sha,
    message: pick(branch, 'workspacePullCommitMessage', 'workspace_pull_commit_message'),
    at: pick(branch, 'workspacePullAt', 'workspace_pull_at'),
  };
}

/**
 * Whether a version has content not yet in git: edited since its last push, or a feature-branch
 * draft that was never pushed. Mirrors the server's app-list check (stampHasUncommittedChanges).
 * Feature-branch drafts copied through createVersion keep isSynced=false but not the dirty flag.
 * Unsynced default-branch drafts are left out: apps made before git sync was enabled are unsynced
 * there too. Pull stubs are placeholders, not content.
 */
export function versionHasUncommittedChanges(version) {
  if (!version) return false;
  if (pick(version, 'hasUncommittedChanges', 'has_uncommitted_changes') === true) return true;
  return (
    pick(version, 'versionType', 'version_type') === 'branch' &&
    pick(version, 'isSynced', 'is_synced') === false &&
    pick(version, 'isStub', 'is_stub') !== true
  );
}

/**
 * Whether a version's git status is unknown: synced to git, but with no commit recorded and no
 * uncommitted flag. It was last synced before the upgrade that started recording commits, and
 * edits made since were not tracked, so the header claims neither "uncommitted" nor "up to date"
 * and shows no tag. The server keeps such a draft on open instead of pulling it; a push or a pull
 * records its commit. A flagged version is known to be uncommitted (a draft replaced from a saved
 * version has no commit until it is pushed, and the server blocks a pull on it), and so is a
 * never-pushed feature-branch draft: neither is unknown.
 */
export function isGitStatusUnknown(version) {
  if (!version) return false;
  if (pick(version, 'hasUncommittedChanges', 'has_uncommitted_changes') === true) return false;
  return pick(version, 'isSynced', 'is_synced') === true && !commitFromVersion(version);
}
