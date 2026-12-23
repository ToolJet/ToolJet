import React from 'react';
import { render, screen, waitFor } from '@testing-library/react';

import Dialogs from '../Dialogs';
import { useDataSourcesDashboardStore } from '@/_stores/dataSourcesDashboardStore';
import { useWorkspaceBranchesStore } from '@/_stores/workspaceBranchesStore';

jest.mock('../components/DataSourceDeleteDialog', () => () => null);
jest.mock('../components/DataSourceMoveDialog', () => () => null);
jest.mock('../components/DataSourceRemoveFromFolderDialog', () => () => null);
jest.mock('../components/FolderActionsDialog', () => () => null);
// Same order as the real modal: switch the branch, await, then report success.
jest.mock('@/_ui/WorkspaceBranchDropdown/SwitchBranchModal', () => ({
  WorkspaceSwitchBranchModal: ({ onBranchSwitch }) => {
    const { useWorkspaceBranchesStore } = require('@/_stores/workspaceBranchesStore');
    const switchBranch = async () => useWorkspaceBranchesStore.setState({ activeBranchId: 'feature' });
    return (
      <button
        onClick={async () => {
          await switchBranch();
          onBranchSwitch({ id: 'feature' });
        }}
      >
        Switch
      </button>
    );
  },
}));

function Page() {
  const branchId = useWorkspaceBranchesStore((state) => state.activeBranchId);
  return <Dialogs branchId={branchId} search="" />;
}

// act() batches the switch and the callback into one render, which the browser does not do.
beforeAll(() => (globalThis.IS_REACT_ACT_ENVIRONMENT = false));
afterAll(() => (globalThis.IS_REACT_ACT_ENVIRONMENT = true));

test.each([
  ['move', 'dataSourceMoveTarget'],
  ['remove', 'dataSourceRemoveTarget'],
])('a %s requested on a locked branch survives the forced branch switch', async (type, stateKey) => {
  const target = { id: 'ds-1', name: 'orders_db', isSynced: true };
  useWorkspaceBranchesStore.setState({ activeBranchId: 'main' });
  useDataSourcesDashboardStore.setState({ switchBranchModal: { open: true, postSwitchAction: { type, target } } });
  render(<Page />);

  (await screen.findByRole('button', { name: 'Switch' })).click();

  await waitFor(() => expect(useDataSourcesDashboardStore.getState().switchBranchModal.open).toBe(false));
  await new Promise((resolve) => setTimeout(resolve, 20));
  expect(useDataSourcesDashboardStore.getState()[stateKey]).toEqual(target);
});
