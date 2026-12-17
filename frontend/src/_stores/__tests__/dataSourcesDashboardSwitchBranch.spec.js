import { useDataSourcesDashboardStore } from '@/_stores/dataSourcesDashboardStore';
import { useWorkspaceBranchesStore } from '@/_stores/workspaceBranchesStore';

const syncedTarget = { id: 'ds-1', name: 'orders_db', isSynced: true };
const unsyncedTarget = { ...syncedTarget, isSynced: false };
const moveTarget = { ...syncedTarget, folderId: null, folderName: null };
const removeTarget = { ...syncedTarget, folderId: 'f-1', folderName: 'Prod' };

const setBranch = ({ branching, isDefault }) =>
  useWorkspaceBranchesStore.setState({
    isInitialized: true,
    isMultiBranchingEnabled: true,
    orgGitConfig: { is_branching_enabled: branching },
    currentBranch: { isDefault },
  });

const state = () => useDataSourcesDashboardStore.getState();

describe('data sources dashboard: switch branch gate', () => {
  beforeEach(() => {
    useDataSourcesDashboardStore.setState({
      isSelectDataSourceOpen: false,
      switchBranchModal: { open: false, postSwitchAction: null },
      dataSourceDeleteTarget: null,
      dataSourceMoveTarget: null,
      dataSourceRemoveTarget: null,
    });
    setBranch({ branching: true, isDefault: true });
  });

  it('asks to switch branch before opening the add dialog on a locked default branch', () => {
    state().requestDataSourceAction({ type: 'create' });

    expect(state().switchBranchModal).toEqual({ open: true, postSwitchAction: { type: 'create' } });
    expect(state().isSelectDataSourceOpen).toBe(false);
  });

  it.each([
    ['delete', syncedTarget, 'dataSourceDeleteTarget'],
    ['move', moveTarget, 'dataSourceMoveTarget'],
    ['remove', removeTarget, 'dataSourceRemoveTarget'],
  ])('holds a synced %s until the branch is switched, then opens it', (type, target, targetKey) => {
    state().requestDataSourceAction({ type, target });

    expect(state().switchBranchModal.open).toBe(true);
    expect(state()[targetKey]).toBeNull();

    state().completeBranchSwitch();

    expect(state().switchBranchModal).toEqual({ open: false, postSwitchAction: null });
    expect(state()[targetKey]).toEqual(target);
  });

  it('opens an unsynced data source action straight away on the default branch', () => {
    state().requestDataSourceAction({ type: 'delete', target: unsyncedTarget });

    expect(state().switchBranchModal.open).toBe(false);
    expect(state().dataSourceDeleteTarget).toEqual(unsyncedTarget);
  });

  it('opens straight away on a feature branch', () => {
    setBranch({ branching: true, isDefault: false });
    state().requestDataSourceAction({ type: 'create' });

    expect(state().switchBranchModal.open).toBe(false);
    expect(state().isSelectDataSourceOpen).toBe(true);
  });

  it('opens straight away when branching is off', () => {
    setBranch({ branching: false, isDefault: true });
    state().requestDataSourceAction({ type: 'move', target: moveTarget });

    expect(state().switchBranchModal.open).toBe(false);
    expect(state().dataSourceMoveTarget).toEqual(moveTarget);
  });

  it('drops the waiting action when the modal is closed', () => {
    state().requestDataSourceAction({ type: 'delete', target: syncedTarget });
    state().closeSwitchBranchModal();

    expect(state().switchBranchModal).toEqual({ open: false, postSwitchAction: null });
    expect(state().dataSourceDeleteTarget).toBeNull();
  });
});
