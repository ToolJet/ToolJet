import type { StoreApi, UseBoundStore } from 'zustand';

import { useWorkspaceBranchesStore } from '@/_stores/workspaceBranchesStore';
import { isDataSourceBranchLocked } from '@/_helpers/dataSourceBranchLock';
import { createZustandStoreWithImmer } from '@/_stores/utils';

import type {
  DataSourcePostSwitchAction,
  DataSourcesDashboardStoreCreator,
  IDataSourceFolderDialogState,
  IDataSourcesDashboardStore,
  IDataSourcesDashboardStoreInitialState,
} from './types/dataSourcesDashboardStore';

const folderDialogInitialState: IDataSourceFolderDialogState = {
  type: '',
  folderDetails: null,
  folderHasItemsOnBranch: [],
};

const initialState: IDataSourcesDashboardStoreInitialState = {
  folderDialogState: { ...folderDialogInitialState },
  rowSelection: {},
  dataSourceDeleteTarget: null,
  dataSourceMoveTarget: null,
  dataSourceRemoveTarget: null,
  isSelectDataSourceOpen: false,
  switchBranchModal: { open: false, postSwitchAction: null },
};

// Opens the dialog for the action. Never re-checks the branch: callers have already passed the lock gate.
const runDataSourceAction = (
  set: Parameters<DataSourcesDashboardStoreCreator>[0],
  action: DataSourcePostSwitchAction
) => {
  set((state) => {
    switch (action.type) {
      case 'create':
        state.isSelectDataSourceOpen = true;
        break;
      case 'delete':
        state.dataSourceDeleteTarget = action.target;
        break;
      case 'move':
        state.dataSourceMoveTarget = action.target;
        break;
      case 'remove':
        state.dataSourceRemoveTarget = action.target;
        break;
    }
  });
};

const createDataSourcesDashboardStore: DataSourcesDashboardStoreCreator = (set, get) => ({
  ...initialState,
  setSelectDataSourceOpen: (open) => {
    set((state) => {
      state.isSelectDataSourceOpen = open;
    });
  },
  requestDataSourceAction: (action) => {
    // Creating has no data source yet, so only the resource actions can be exempt as unsynced.
    const isUnsynced = action.type !== 'create' && !action.target.isSynced;
    const isLocked = isDataSourceBranchLocked(useWorkspaceBranchesStore.getState(), { isUnsynced });

    if (isLocked) {
      set((state) => {
        state.switchBranchModal = { open: true, postSwitchAction: action };
      });
      return;
    }
    runDataSourceAction(set, action);
  },
  closeSwitchBranchModal: () => {
    set((state) => {
      state.switchBranchModal = { open: false, postSwitchAction: null };
    });
  },
  completeBranchSwitch: () => {
    const { postSwitchAction } = get().switchBranchModal;
    set((state) => {
      state.switchBranchModal = { open: false, postSwitchAction: null };
    });
    if (postSwitchAction) runDataSourceAction(set, postSwitchAction);
  },
  setDataSourceRemoveTarget: (target) => {
    set((state) => {
      state.dataSourceRemoveTarget = target;
    });
  },
  setDataSourceMoveTarget: (target) => {
    set((state) => {
      state.dataSourceMoveTarget = target;
    });
  },
  setDataSourceDeleteTarget: (target) => {
    set((state) => {
      state.dataSourceDeleteTarget = target;
    });
  },
  setFolderDialogState: (updatedState) => {
    set((state) => {
      state.folderDialogState = { ...state.folderDialogState, ...updatedState };
    });
  },
  resetFolderDialogState: () => {
    set((state) => {
      state.folderDialogState = { ...folderDialogInitialState };
    });
  },
  // The updater runs on `get()` outside `set`, so TanStack's updater functions never receive an Immer draft.
  setRowSelection: (updater) => {
    const rowSelection = typeof updater === 'function' ? updater(get().rowSelection) : updater;
    set((state) => {
      state.rowSelection = rowSelection;
    });
  },
  clearSelection: () => {
    set((state) => {
      state.rowSelection = {};
    });
  },
});

// UI state shared across the data sources dashboard (list page), e.g. which dialog is open.
// Not `dataSourcesStore`: that one holds the App Builder's data sources.
export const useDataSourcesDashboardStore: UseBoundStore<StoreApi<IDataSourcesDashboardStore>> =
  createZustandStoreWithImmer(createDataSourcesDashboardStore, { storeName: 'Data sources dashboard store' });
