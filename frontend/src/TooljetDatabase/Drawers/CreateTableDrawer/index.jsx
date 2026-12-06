import React, { useState, useContext, useEffect } from 'react';
import { toast } from 'react-hot-toast';
import Drawer from '@/_ui/Drawer';
import CreateTableForm from '../../Forms/TableForm';
import { useTooljetDatabaseContext } from '../../TooljetDatabaseContext';
import { tooljetDatabaseService } from '@/_services/tooljetDatabase.service';
import { authenticationService } from '@/_services/authentication.service';
import { ButtonSolid } from '@/_ui/AppButton/AppButton';
import { ToolTip } from '@/_components/ToolTip';
import { SCHEMA_ENV_TOOLTIP } from '../../constants';
import { BreadCrumbContext } from '@/App/BreadCrumbContext';
import posthogHelper from '@/modules/common/helpers/posthogHelper';

export default function CreateTableDrawer({ bannerVisible, setBannerVisible, tablesLimit, setTablesLimit }) {
  const { organizationId, setSelectedTable, setTables, tables, createTableAction } = useTooljetDatabaseContext();
  const [isCreateTableDrawerOpen, setIsCreateTableDrawerOpen] = useState(false);
  const { updateSidebarNAV } = useContext(BreadCrumbContext);
  setBannerVisible(tablesLimit?.current >= tablesLimit?.total - 1 || false);

  useEffect(() => {
    async function fetchTablesLimit() {
      try {
        const data = await tooljetDatabaseService.getTablesLimit();
        setTablesLimit(data?.data?.tablesCount);
        setBannerVisible(tablesLimit?.current >= tablesLimit?.total - 1 || false);
      } catch (error) {
        console.error('Error fetching tables limit:', error);
      }
    }
    fetchTablesLimit();
  }, [tables, setBannerVisible]); // Empty dependency array to execute the effect only once when the component mounts

  return (
    <div>
      <div style={{ marginBottom: '16px' }}>
        {/* Environment tooltip only: a missing TJDB permission is a different reason. The wrapper div
            receives the hover - a disabled button swallows mouse events. */}
        <ToolTip message={SCHEMA_ENV_TOOLTIP} placement="right" show={createTableAction.blockedByEnvironment}>
          <div>
            <ButtonSolid
              type="button"
              variant="primary"
              disabled={!createTableAction.enabled || tablesLimit?.current >= tablesLimit?.total}
              onClick={() => {
                posthogHelper.captureEvent('click_add_tooljet_table_button', {
                  workspace_id:
                    authenticationService?.currentUserValue?.organization_id ||
                    authenticationService?.currentSessionValue?.current_organization_id,
                  datasource: 'tooljet_db',
                });
                setIsCreateTableDrawerOpen(!isCreateTableDrawerOpen);
              }}
              className="create-new-table-btn"
              data-cy="add-table-button"
            >
              Create new table
            </ButtonSolid>
          </div>
        </ToolTip>
      </div>
      <Drawer
        isOpen={isCreateTableDrawerOpen}
        onClose={() => setIsCreateTableDrawerOpen(false)}
        position="right"
        drawerStyle={{ width: '640px' }}
        className="tj-db-drawer"
      >
        <CreateTableForm
          onCreate={(tableInfo) => {
            tooljetDatabaseService.findAll(organizationId).then(({ data = [], error }) => {
              if (error) {
                toast.error(error?.message ?? 'Failed to fetch tables');
                return;
              }
              if (Array.isArray(data?.result) && data.result.length > 0) {
                setSelectedTable({ table_name: tableInfo.table_name, id: tableInfo.id });
                updateSidebarNAV(tableInfo.table_name);
                setTables(data.result || []);
              }
            });
            setIsCreateTableDrawerOpen(false);
          }}
          onClose={() => setIsCreateTableDrawerOpen(false)}
          initiator="CreateTableForm"
        />
      </Drawer>
    </div>
  );
}
