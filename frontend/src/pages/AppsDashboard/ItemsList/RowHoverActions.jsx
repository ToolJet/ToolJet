import React from 'react';

import EditButton from '@/pages/AppsDashboard/components/EditButton';
import LaunchButton from '@/pages/AppsDashboard/components/LaunchButton';
import ViewButton from '@/pages/AppsDashboard/components/ViewButton';

// Hidden until the row is hovered, holds keyboard focus (so Tab can reach them) or has its actions menu open.
export const REVEAL_ON_ROW_HOVER_CLASS =
  'group-hover:tw-flex group-focus-within:tw-flex group-has-[[data-state=open]]:tw-flex';
// Figma 2363-733: app rows get Edit (or Preview/View for read-only users) + Launch at the end of the name block; actions are wired separately.
export function AppQuickActions({ appDetails, appType }) {
  return (
    <div className={`tw-hidden tw-gap-[7px] ${REVEAL_ON_ROW_HOVER_CLASS}`}>
      <EditButton appDetails={appDetails} appType={appType} />

      <ViewButton appDetails={appDetails} appType={appType} />

      <LaunchButton appDetails={appDetails} />
    </div>
  );
}
