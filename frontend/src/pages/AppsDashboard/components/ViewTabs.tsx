import React, { lazy, useEffect, useState } from 'react';
import { Grid2x2, ListTodo } from 'lucide-react';

import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/Rocket/Tabs/Tabs';
import { pickEditionSpecificComponent } from '@/modules/common/helpers/pickEditionSpecificComponent';
import ItemsList from '@/pages/AppsDashboard/ItemsList/ItemsList';
import CollapseFoldersButton from './CollapseFoldersButton';
import GridView from './GridView';

import type { TAppType } from '../helper';

// Actions sit beside TabsList, not inside it: a tablist may only own tabs (ARIA), and
// Radix's arrow-key roving would skip them anyway.
type TView = 'list' | 'grid';

const getViewStorageKey = (appType: TAppType) => `tj-dashboard-view-${appType}`;

// Storage can throw (private mode, blocked site data) and may hold a stale value, so always fall back to list.
const readStoredView = (appType: TAppType): TView => {
  try {
    const stored = localStorage.getItem(getViewStorageKey(appType));
    return stored === 'grid' ? 'grid' : 'list';
  } catch {
    return 'list';
  }
};

function ListAndGridTabs({ appType }: { appType: TAppType }) {
  const [selectedView, setSelectedView] = useState<TView>(() => readStoredView(appType));

  // The component can stay mounted across appType changes, so re-read the new type's saved view.
  useEffect(() => {
    setSelectedView(readStoredView(appType));
  }, [appType]);

  const handleChangeView = (view: string) => {
    const nextView: TView = view === 'grid' ? 'grid' : 'list';
    setSelectedView(nextView);

    try {
      localStorage.setItem(getViewStorageKey(appType), nextView);
    } catch {
      // Persistence is best-effort; the in-memory selection still applies.
    }
  };

  return (
    <Tabs value={selectedView} onValueChange={handleChangeView} className="tw-min-h-0 tw-flex-1 tw-gap-2.5">
      <div className="tw-mx-[4.375rem] tw-flex tw-items-center tw-justify-between tw-border-0 tw-border-b tw-border-solid tw-border-border-weak">
        {/* The row owns the full-width border; the active indicator overlaps it. */}
        <TabsList aria-label="View" data-cy="view-tabs" className="tw-border-b-0 tw-pl-0">
          <TabsTrigger value="list" data-cy="view-tab-list" leadingVisual={<ListTodo />}>
            List view
          </TabsTrigger>
          <TabsTrigger value="grid" data-cy="view-tab-grid" leadingVisual={<Grid2x2 />}>
            Grid view
          </TabsTrigger>
        </TabsList>

        <div role="group" aria-label="View options" className="tw-flex tw-items-center tw-gap-1">
          {selectedView === 'list' && <CollapseFoldersButton />}
        </div>
      </div>

      {/* Panels fill the remaining height so only their content scrolls; `data-[state=active]` keeps Radix's `hidden` working. */}
      <TabsContent
        value="list"
        data-cy="view-panel-list"
        className="tw-min-h-0 tw-flex-col data-[state=active]:tw-flex"
      >
        <ItemsList appType={appType} />
      </TabsContent>

      {/* Content scrolls inside so the footer stays pinned below it, as in the list view. */}
      <TabsContent
        value="grid"
        data-cy="view-panel-grid"
        className="tw-min-h-0 tw-flex-col data-[state=active]:tw-flex"
      >
        <GridView appType={appType} />
      </TabsContent>
    </Tabs>
  );
}

// Workflows is EE-only; its tabs load on demand.
const EditionWorkflowsTabs = pickEditionSpecificComponent({
  ee: lazy(() => import('@ee/modules/Workflows/components/WorkflowsTabs')),
  cloudSameAsEE: true,
});

export default function ViewTabs({ appType, isEmpty }: { appType: TAppType; isEmpty?: boolean }) {
  if (appType === 'workflow') return <EditionWorkflowsTabs isEmpty={isEmpty} />;
  return <ListAndGridTabs appType={appType} />;
}
