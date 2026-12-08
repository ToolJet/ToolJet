import React from 'react';
import { TriangleAlert } from 'lucide-react';

// Shown wherever a builder starts using the Query library in a workspace with GitSync on. The library is not synced
// to git yet: remove this file and its two call sites (library page, data source picker) when it is.
export default function LibraryGitSyncWarning() {
  return (
    <div
      role="note"
      data-cy="library-git-sync-warning"
      className="tw-flex tw-flex-shrink-0 tw-items-start tw-gap-2 tw-px-3 tw-py-2 tw-text-[12px] tw-leading-[18px]"
      style={{ background: 'var(--background-warning-weak)', color: 'var(--text-default)' }}
    >
      <TriangleAlert
        size={14}
        color="var(--icon-warning)"
        className="tw-mt-[2px] tw-flex-shrink-0"
        aria-hidden="true"
      />
      <span>Library queries aren&apos;t synced with GitSync yet.</span>
    </div>
  );
}
