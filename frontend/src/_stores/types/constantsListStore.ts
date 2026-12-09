import type { StateCreator } from 'zustand';
import type { RowSelectionState, Updater } from '@tanstack/react-table';

export type ConstantsListStatus = 'idle' | 'loading' | 'success' | 'error';

export interface ConstantsListStoreState {
  query: { page: number; searchKey: string };
  /** Keyed by constant id. */
  rowSelection: RowSelectionState;
}

export interface ConstantsListStore extends ConstantsListStoreState {
  /** Goes back to page 1. */
  setSearch: (searchKey: string) => void;
  setPage: (page: number) => void;
  setRowSelection: (updater: Updater<RowSelectionState>) => void;
  clearSelection: () => void;
  /** Drops these ids from the selection, e.g. after they are deleted. */
  deselect: (ids: string[]) => void;
}

// Mirrors createZustandStoreWithImmer, which wraps the creator as devtools(immer(...)).
export type ConstantsListStoreCreator = StateCreator<
  ConstantsListStore,
  [['zustand/devtools', never], ['zustand/immer', never]]
>;
