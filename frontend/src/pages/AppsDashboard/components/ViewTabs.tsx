import React, { lazy } from 'react';
import { Grid2x2, ListTodo } from 'lucide-react';

import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/Rocket/Tabs/Tabs';
import { pickEditionSpecificComponent } from '@/modules/common/helpers/pickEditionSpecificComponent';
import ItemsList from '@/pages/AppsDashboard/ItemsList/ItemsList';
import CollapseFoldersButton from './CollapseFoldersButton';
import GridView from './GridView';

import type { DashboardView } from '../hooks/useDashboardView';
import type { TAppType } from '../helper';

// Actions sit beside TabsList, not inside it: a tablist may only own tabs (ARIA), and
// Radix's arrow-key roving would skip them anyway.
function ListAndGridTabs({ appType, view }: { appType: TAppType; view: DashboardView }) {
  const { selectedView, handleChangeView } = view;
  return (
    <Tabs value={selectedView} onValueChange={handleChangeView} className="tw-min-h-0 tw-flex-1 tw-gap-2.5">
      <div className="tw-mx-[4.375rem] tw-flex tw-items-center tw-justify-between tw-border-0 tw-border-b tw-border-solid tw-border-border-weak">
        {/* The row owns the full-width border; the active indicator overlaps it. */}
        <TabsList aria-label="View" className="tw-border-b-0 tw-pl-0">
          <TabsTrigger value="list" leadingVisual={<ListTodo />}>
            List view
          </TabsTrigger>
          <TabsTrigger value="grid" leadingVisual={<Grid2x2 />}>
            Grid view
          </TabsTrigger>
        </TabsList>

        <div role="group" aria-label="View options" className="tw-flex tw-items-center tw-gap-1">
          {selectedView === 'list' && <CollapseFoldersButton />}
        </div>
      </div>

      {/* Panels fill the remaining height so only their content scrolls; `data-[state=active]` keeps Radix's `hidden` working. */}
      <TabsContent value="list" className="tw-min-h-0 tw-flex-col data-[state=active]:tw-flex">
        <ItemsList appType={appType} />
      </TabsContent>

      {/* Content scrolls inside so the footer stays pinned below it, as in the list view. */}
      <TabsContent value="grid" className="tw-min-h-0 tw-flex-col data-[state=active]:tw-flex">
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

export default function ViewTabs({
  appType,
  isEmpty,
  view,
}: {
  appType: TAppType;
  view: DashboardView;
  isEmpty?: boolean;
}) {
  if (appType === 'workflow') return <EditionWorkflowsTabs isEmpty={isEmpty} />;
  return <ListAndGridTabs view={view} appType={appType} />;
}
