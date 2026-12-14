import moment from 'moment';
import { decodeEntities } from '@/_helpers/utils';

import type { InfiniteData, QueryClient } from '@tanstack/react-query';
import type { RowSelectionState } from '@tanstack/react-table';

import type { AppItem, FolderItem, ListItem, ListResponse } from './dummyData/types';
import type { TItemKind } from './types';
import { appTypeToDisplayNameMapping, type TAppType } from './helper';

// Selection holds a single kind at a time, so the first row id's prefix (`app:` / `folder:`) decides it.
// Largest selection the bulk Pin action is offered for.
export const MAX_BULK_PIN_COUNT = 50;

export const getSelectedKind = (rowSelection: RowSelectionState): TItemKind | null =>
  (Object.keys(rowSelection)[0]?.split(':')[0] as TItemKind | undefined) ?? null;

// `app:<id>` / `folder:<id>` → `<id>`.
export const getIdFromRowId = (rowId: string): string => rowId.slice(rowId.indexOf(':') + 1);

export interface LoadedItemSummary {
  id: string;
  name: string;
  /** App icon name; absent for folders and for items not loaded. */
  icon?: string;
  /** Name of the folder an app sits in; absent for stray apps, folders and items not loaded. */
  folderName?: string;
  canDelete?: boolean;
}

// Rows for ids, from the `/v2/apps` pages already loaded (root, folder views, expanded folders).
// An id that isn't loaded falls back to showing the id as its name.
export function getLoadedItems(queryClient: QueryClient, ids: string[]): LoadedItemSummary[] {
  const itemsById = new Map<string, ListItem>();
  queryClient
    .getQueriesData<ListResponse | InfiniteData<ListResponse>>({ queryKey: ['appsV2'] })
    .forEach(([, data]) => {
      const pages = !data ? [] : 'pages' in data ? data.pages : [data];
      pages.forEach((page) => page.items.forEach((item) => itemsById.set(item.id, item)));
    });

  return ids.map((id) => {
    const item = itemsById.get(id);
    if (!item) return { id, name: id };
    if (!isAppItem(item)) return { id, name: item.name, canDelete: item.actions.delete };
    return { id, name: item.name, icon: item.icon, folderName: item.folder?.name, canDelete: item.actions.delete };
  });
}

// App names come back HTML-escaped (`&amp;`); cards and list rows show them decoded. Dialogs keep the stored value.
export const getDisplayName = (item: Pick<ListItem, 'kind' | 'name'>): string =>
  item.kind === 'app' ? (decodeEntities(item.name) ?? item.name) : item.name;

export const isFolderItem = (item: ListItem): item is FolderItem => item.kind === 'folder';

export const isAppItem = (item: ListItem): item is AppItem => item.kind === 'app';

// Listed under Pinned: pinned itself, or a folder holding a pinned app.
export const isInPinnedSection = (item: ListItem): boolean =>
  item.pinned || (item.kind === 'folder' && Boolean(item.has_pinned_apps));

// Singular noun for a row kind: 'folder', or the app type's name (app, module or workflow).
export const getItemNoun = (kind: TItemKind, appType: TAppType): string =>
  kind === 'folder' ? 'folder' : appTypeToDisplayNameMapping[appType];

// e.g. "9 apps • Edited Sep 12, 2026" for a folder, "Edited 2 hours ago by Priya Nair" for an app.
// The folder's noun follows the app type: app(s), module(s) or workflow(s).
// End users can't edit, so they see when they last opened the item instead ("Viewed 2 hours ago"), or nothing if they never have.
export const getItemDescription = (item: ListItem, appType: TAppType, isEndUserView = false): string => {
  const viewedText = item.last_viewed_at ? `Viewed ${moment(item.last_viewed_at).fromNow()}` : '';

  if (item.kind === 'folder') {
    const noun = appTypeToDisplayNameMapping[appType];
    const count = `${item.app_count} ${item.app_count === 1 ? noun : `${noun}s`}`;
    const activity = isEndUserView ? viewedText : `Edited ${moment(item.last_modified_at).format('MMM DD, YYYY')}`;
    // A never-viewed folder has no activity text, so the separator is dropped too.
    return activity ? `${count} • ${activity}` : count;
  }

  return isEndUserView
    ? viewedText
    : `Edited ${moment(item.last_modified_at).fromNow()}${item.modified_by ? ` by ${item.modified_by.name}` : ''}`;
};
