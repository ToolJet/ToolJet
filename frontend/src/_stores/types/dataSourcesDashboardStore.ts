import type { StateCreator } from 'zustand';
import type { RowSelectionState, Updater } from '@tanstack/react-table';

export type DataSourceFolderDialogType =
  '' | 'create-folder' | 'rename-folder' | 'delete-folder' | 'folder-has-data-sources-warning';

export interface IDataSourceFolderDialogState {
  /** Empty = no folder dialog is open. */
  type: DataSourceFolderDialogType;
  folderDetails: { id: string; name: string } | null;
  /** Branches that still hold data sources of the folder; set when a delete is refused. */
  folderHasItemsOnBranch: string[];
}

export interface IDataSourceDeleteTarget {
  id: string;
  name: string;
  /** Drives whether a default branch asks to switch branch first. */
  isSynced: boolean;
}

export interface IDataSourceMoveTarget {
  id: string;
  name: string;
  /** The folder it sits in now (hidden from the picker); null for a stray data source. */
  folderId: string | null;
  folderName: string | null;
}

export interface IDataSourceRemoveTarget {
  id: string;
  name: string;
  folderId: string;
  folderName: string;
}

export interface IDataSourcesDashboardStore {
  /** The data source a row's "Remove from folder" opened the confirmation for; null = closed. */
  dataSourceRemoveTarget: IDataSourceRemoveTarget | null;
  setDataSourceRemoveTarget: (target: IDataSourceRemoveTarget | null) => void;
  /** The data source a row's "Move to folder" opened the dialog for; null = closed. */
  dataSourceMoveTarget: IDataSourceMoveTarget | null;
  setDataSourceMoveTarget: (target: IDataSourceMoveTarget | null) => void;
  /** The data source a row's "Delete datasource" opened the delete flow for; null = no flow open. */
  dataSourceDeleteTarget: IDataSourceDeleteTarget | null;
  setDataSourceDeleteTarget: (target: IDataSourceDeleteTarget | null) => void;
  folderDialogState: IDataSourceFolderDialogState;
  setFolderDialogState: (updatedState: Partial<IDataSourceFolderDialogState>) => void;
  resetFolderDialogState: () => void;
  /** TanStack selection keyed by row id (`data_source:<id>` / `folder:<id>`), shared by the root and folder tables. */
  rowSelection: RowSelectionState;
  /** Takes a value or an updater, matching TanStack's `onRowSelectionChange`. */
  setRowSelection: (updater: Updater<RowSelectionState>) => void;
  clearSelection: () => void;
}

export type IDataSourcesDashboardStoreInitialState = Pick<
  IDataSourcesDashboardStore,
  'folderDialogState' | 'rowSelection' | 'dataSourceDeleteTarget' | 'dataSourceMoveTarget' | 'dataSourceRemoveTarget'
>;

// Mirrors createZustandStoreWithImmer, which wraps the creator as devtools(immer(...)).
export type DataSourcesDashboardStoreCreator = StateCreator<
  IDataSourcesDashboardStore,
  [['zustand/devtools', never], ['zustand/immer', never]]
>;
