import React from 'react';

import { useAppsStore } from '@/_stores/appsStore';
import Tooltip from '@/components/ui/Rocket/Tooltip';
import { useIsModulesLocked } from '../hooks/useIsModulesLocked';

// Modules list only. The count opens the dependencies drawer for users who can edit the module.
export default function UsedInCell({ item }) {
  const setAppDialogState = useAppsStore((state) => state.setAppDialogState);
  const isModulesLocked = useIsModulesLocked('module');
  const count = item.used_in_count;

  // Folder rows, and responses without the count, stay blank.
  if (item.kind !== 'app' || count == null) return null;
  if (count === 0) return <span className="tw-font-body-default tw-text-text-disabled">0</span>;
  if (!item.actions?.edit || isModulesLocked) {
    return <span className="tw-font-body-default tw-text-text-default">{count}</span>;
  }

  return (
    <Tooltip content="View dependencies">
      <button
        type="button"
        aria-label={`View dependencies of ${item.name}`}
        // Read-only, so it skips the locked-branch switch.
        onClick={() => setAppDialogState({ type: 'view-dependencies', appDetails: item }, true)}
        className="tw-rounded tw-border-0 tw-bg-transparent tw-p-0 tw-font-body-default tw-text-text-default hover:tw-underline group-hover:tw-font-medium focus-visible:tw-outline-none focus-visible:tw-ring-2 focus-visible:tw-ring-interactive-focus-outline"
        data-cy="module-used-in-count"
      >
        {count}
      </button>
    </Tooltip>
  );
}
