import React, { useEffect, useState } from 'react';
import { gitSyncService } from '@/_services/git_sync.service';

const SHOWN = 5;

/** The ToolJet Database tables a commit of this version would carry. A preview: the push decides. */
export function PushTablesLine({ appId, versionId }: { appId?: string; versionId?: string | null }) {
  const [tables, setTables] = useState<string[]>([]);

  useEffect(() => {
    setTables([]);
    if (!appId || !versionId) return;
    let stale = false;
    // A preview: whatever goes wrong, even before the request leaves, the commit dialog carries on without it.
    Promise.resolve()
      .then(() => gitSyncService.getPushTables(appId, versionId))
      .then((data: { tables?: string[] }) => !stale && setTables(data?.tables ?? []))
      .catch(() => {});
    return () => {
      stale = true;
    };
  }, [appId, versionId]);

  const more = tables.length - SHOWN;
  const text = tables.length
    ? `This push includes tables: ${tables.slice(0, SHOWN).join(', ')}${more > 0 ? ` and ${more} more` : ''}`
    : '';

  // Two lines are always taken, so a late answer doesn't move the commit button under the cursor.
  return (
    <p className="tw-mb-0 tw-line-clamp-2 tw-h-8 tw-w-full tw-font-body-small tw-text-text-medium" title={text}>
      {text}
    </p>
  );
}
