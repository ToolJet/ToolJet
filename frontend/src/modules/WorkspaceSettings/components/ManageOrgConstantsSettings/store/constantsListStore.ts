import type { StoreApi, UseBoundStore } from 'zustand';

import { createZustandStoreWithImmer } from '@/_stores/utils';
import type {
  ConstantsListStore,
  ConstantsListStoreCreator,
  ConstantsListStoreState,
} from '@/_stores/types/constantsListStore';

// UI state only. The rows, environments and every write live in React Query (see hooks/useConstantsList.ts), and
// environment, tab, sort and source are owned by the URL (see useConstantsListQueryParams).
const initialState: ConstantsListStoreState = {
  query: { page: 1, searchKey: '' },
  // TanStack RowSelectionState keyed by constant id.
  rowSelection: {},
};

const createConstantsListStore: ConstantsListStoreCreator = (set, get) => ({
  ...initialState,

  setSearch: (searchKey) => {
    set((state) => {
      state.query.searchKey = searchKey;
      state.query.page = 1;
    });
  },

  setPage: (page) => {
    set((state) => {
      state.query.page = page;
    });
  },

  // Accepts a value or an updater function, matching TanStack's onRowSelectionChange.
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

  deselect: (ids) => {
    set((state) => {
      ids.forEach((id) => delete state.rowSelection[id]);
    });
  },
});

export const useConstantsListStore: UseBoundStore<StoreApi<ConstantsListStore>> = createZustandStoreWithImmer(
  createConstantsListStore,
  { storeName: 'Constants list store' }
);
