import React, { useState } from 'react';
import cx from 'classnames';
import Table from '../Table';
import { Plus as PlusIcon } from 'lucide-react';
import { Button } from '@/components/ui/Rocket/Button/Button';
import { EmptyAndNoResultsState } from '@/components/ui/Rocket/EmptyAndNoResultsState/EmptyAndNoResultsState';
import { Spinner } from '@/components/ui/Rocket/Spinner/Spinner';
import { TablesPanel } from '../TablesPanel/TablesPanel';
import { PANEL_EASING, PANEL_MOTION } from '../TablesPanel/panelMotion';
import { TableTabStrip } from '../TablesPanel/TableTabStrip';
import { TablePickerPopover } from '../TablesPanel/TablePickerPopover';
import CreateTableDrawer from '../Drawers/CreateTableDrawer';
import { useTooljetDatabaseContext } from '../TooljetDatabaseContext';
import { isEmpty } from 'lodash';

// The page header (48px) and tab strip (48px) sit above; the state is centred in what is left.
const CENTERED_BELOW_STRIP = 'tw-flex tw-h-[calc(100vh-96px)] tw-items-center tw-justify-center';

// No tables in the workspace yet.
const NoTablesState = ({ canEditSchema }) => {
  const [isCreateTableDrawerOpen, setIsCreateTableDrawerOpen] = useState(false);
  return (
    <>
      <div className={CENTERED_BELOW_STRIP}>
        <EmptyAndNoResultsState
          variant="no-table-open"
          title="No tables yet"
          description="Create your first table to start storing data."
          action={
            <Button
              variant="secondary"
              size="medium"
              leadingVisual={<PlusIcon />}
              disabled={!canEditSchema}
              onClick={() => setIsCreateTableDrawerOpen(true)}
              data-cy="create-new-table-button"
            >
              Create new table
            </Button>
          }
          data-cy="do-not-have-records-text"
        />
      </div>
      <CreateTableDrawer isOpen={isCreateTableDrawerOpen} onClose={() => setIsCreateTableDrawerOpen(false)} />
    </>
  );
};

const TooljetDatabasePage = ({ totalTables }) => {
  const { selectedTable, loadingState, canEditSchema } = useTooljetDatabaseContext();
  const [isPanelCollapsed, setIsPanelCollapsed] = useState(false);

  return (
    <div className="tw-flex tw-h-[calc(100vh-48px)]">
      {/* The panel stays mounted and slides, like the drawers (300ms, see PANEL_MOTION). The
          outer box animates its width, so the content area follows in the same motion; the inner one slides the panel
          itself. `visibility` flips when the slide ends (to hidden) or starts (to visible), so a closed panel takes no
          focus. One element per job and no stagger: the rows are just there. */}
      <div
        className={cx(
          'tw-h-full tw-shrink-0 tw-overflow-hidden tw-transition-[width,visibility]',
          PANEL_MOTION,
          isPanelCollapsed ? 'tw-invisible tw-w-0' : 'tw-w-[232px]'
        )}
        style={PANEL_EASING}
        data-cy="tables-panel-slide"
      >
        <div
          className={cx(
            'tw-h-full tw-w-[232px] tw-transition-transform',
            PANEL_MOTION,
            isPanelCollapsed && '-tw-translate-x-full'
          )}
          style={PANEL_EASING}
        >
          <TablesPanel onCollapse={() => setIsPanelCollapsed(true)} />
        </div>
      </div>
      <div
        className="tw-min-w-0 tw-flex-1 database-page-content-wrap vh-100"
        style={{ '--tjdb-above-table': '48px' }}
      >
        <TableTabStrip panelCollapsed={isPanelCollapsed} onExpandPanel={() => setIsPanelCollapsed(false)} />
        {totalTables === 0 && !loadingState && <NoTablesState canEditSchema={canEditSchema} />}
        {totalTables === 0 && loadingState && (
          <div className={CENTERED_BELOW_STRIP} data-cy="tables-loading">
            <Spinner size="large" />
          </div>
        )}
        {totalTables > 0 && isEmpty(selectedTable) && (
          <div className={CENTERED_BELOW_STRIP} data-cy="no-table-open">
            <EmptyAndNoResultsState
              variant="no-table-open"
              action={
                <TablePickerPopover
                  trigger={
                    <Button
                      variant="secondary"
                      size="medium"
                      leadingVisual={<PlusIcon />}
                      data-cy="open-a-table-button"
                    >
                      Open a table
                    </Button>
                  }
                />
              }
            />
          </div>
        )}
        {!isEmpty(selectedTable) && (
          <div className={cx('col')}>
            <Table />
          </div>
        )}
      </div>
    </div>
  );
};

export default TooljetDatabasePage;
