import { useCallback, useEffect, useRef, useState, type Dispatch, type SetStateAction } from 'react';
import { useSearchParams } from 'react-router-dom';
import { useTjdbActions, useTjdbStore } from '../_stores/tjdbStore';
import { runUnlessDirty } from '../_stores/unsavedChanges';
import { useWorkspaceBranchesStore } from '@/_stores/workspaceBranchesStore';
import { useLicenseStore } from '@/_stores/licenseStore';
import { shouldInitializeBranchStore } from '@/_helpers/gitSyncLicense';
import { authenticationService } from '@/_services/authentication.service';
import type { TjdbTable } from '../TooljetDatabaseContext';
import {
  closeAllTabs,
  closeOtherTabs,
  closeTab,
  openTab,
  parseStoredTabs,
  settleTabs,
  type TabsState,
  withTableParam,
} from './openTabs';

const TABLE_PARAM = 'table';
// Saved per branch; without git sync there is no branch and the key names the workspace alone.
const scoped = (key: string, branchId: string | null) => (branchId ? `${key}:${branchId}` : key);
const storageKey = (organizationId: string, branchId: string | null) =>
  scoped(`tjdb-open-tabs:${organizationId}`, branchId);

// A branch with nothing saved starts from what the workspace has.
const readItem = (key: (branchId: string | null) => string, branchId: string | null) =>
  localStorage.getItem(key(branchId)) ?? localStorage.getItem(key(null));

// Git sync sets the branch a moment after the page opens. Until then the workspace key is not ours to write.
function isBranchPending() {
  if (useWorkspaceBranchesStore.getState().isInitialized) return false;
  const { featureAccess, featuresLoaded, featureAccessWorkspaceId } = useLicenseStore.getState();
  if (featureAccessWorkspaceId && !featuresLoaded) return true;
  return shouldInitializeBranchStore(featureAccess, authenticationService.currentSessionValue);
}

function readStored(organizationId: string | null, branchId: string | null): TabsState | null {
  try {
    if (!organizationId) return null;
    return parseStoredTabs(readItem((id) => storageKey(organizationId, id), branchId));
  } catch {
    return null;
  }
}

function writeStored(organizationId: string, branchId: string | null, state: TabsState) {
  if (isBranchPending()) return;
  try {
    localStorage.setItem(storageKey(organizationId, branchId), JSON.stringify(state));
  } catch {
    // Private mode or a full quota: tabs just stop surviving a reload.
  }
}

type SavedViews = Record<string, { queryFilters: Record<string, unknown>; sortFilters: Record<string, unknown> }>;
const viewsKey = (organizationId: string, branchId: string | null) => scoped(`tjdb-views:${organizationId}`, branchId);

function readStoredViews(organizationId: string | null, branchId: string | null): SavedViews {
  try {
    const parsed = JSON.parse((organizationId && readItem((id) => viewsKey(organizationId, id), branchId)) || '{}');
    if (typeof parsed !== 'object' || parsed === null) return {};
    // A hand-edited or older entry is skipped rather than trusted: the rules go straight into a query.
    return Object.fromEntries(
      Object.entries(parsed).filter(
        ([, view]) =>
          typeof (view as SavedViews[string])?.queryFilters === 'object' &&
          typeof (view as SavedViews[string])?.sortFilters === 'object'
      )
    ) as SavedViews;
  } catch {
    return {};
  }
}

function writeStoredViews(organizationId: string, branchId: string | null, saved: SavedViews) {
  if (isBranchPending()) return;
  try {
    localStorage.setItem(viewsKey(organizationId, branchId), JSON.stringify(saved));
  } catch {
    // Private mode or a full quota: filters and sort just stop surviving a reload.
  }
}

export interface UseOpenTabsArgs {
  organizationId: string | null;
  /** The loaded table list, for names (a rename must reach the tab that is shown next). */
  tables: TjdbTable[];
  selectedTable: Partial<TjdbTable>;
  setSelectedTable: Dispatch<SetStateAction<Partial<TjdbTable>>>;
  /** After a branch switch `?table=` still names the old branch's open table: the new branch's saved tabs win. */
  ignoreLinkedTable?: boolean;
}

export interface OpenTabs {
  openTabIds: string[];
  /** Opens `table` in a tab (or switches to it) and makes it the open table. */
  openTable: (table: TjdbTable) => void;
  closeTab: (id: string) => void;
  closeOtherTabs: (id: string) => void;
  closeAllTabs: () => void;
  /**
   * Called with every loaded table list. The first one restores the tabs (the `?table=` link, then the tabs saved in
   * this browser); later ones drop tabs whose table no longer exists. `opened` is a table to open on top.
   */
  applyTables: (tables: TjdbTable[], opened?: TjdbTable | null) => void;
}

// Owns which tables are open in tabs. The active tab is `selectedTable`; there is no second copy of it.
export function useOpenTabs({
  organizationId,
  tables,
  selectedTable,
  setSelectedTable,
  ignoreLinkedTable = false,
}: UseOpenTabsArgs): OpenTabs {
  // Fixed for this instance (the page remounts per branch), so a late write cannot land under the next branch's key.
  const [branchId] = useState<string | null>(() => useWorkspaceBranchesStore.getState().activeBranchId);
  const [openTabIds, setOpenTabIds] = useState<string[]>([]);
  const [searchParams, setSearchParams] = useSearchParams();
  const { pruneViews, hydrateViews } = useTjdbActions();

  // The callbacks below are handed to hooks that capture them once, so they read the latest state through refs.
  const stateRef = useRef<TabsState>({ ids: openTabIds, activeId: selectedTable.id ?? null });
  stateRef.current = { ids: openTabIds, activeId: selectedTable.id ?? null };
  const tablesRef = useRef<TjdbTable[]>(tables);
  tablesRef.current = tables;
  const restoredRef = useRef(false);
  const urlTableRef = useRef(ignoreLinkedTable ? null : searchParams.get(TABLE_PARAM));

  const show = useCallback(
    (next: TabsState) => {
      setOpenTabIds(next.ids);
      if (next.activeId === stateRef.current.activeId) return;
      const table = tablesRef.current.find((candidate) => candidate.id === next.activeId);
      setSelectedTable(table ? { id: table.id, table_name: table.table_name } : {});
    },
    [setSelectedTable]
  );

  // Switching the open table drops whatever unsaved input the old one holds (the grid's add row, an open editor), so
  // it asks first. Closing a tab that is not open, or opening the open one, changes nothing and never asks.
  const openTable = useCallback(
    (table: TjdbTable) => {
      const open = () => {
        if (!tablesRef.current.some((candidate) => candidate.id === table.id)) {
          tablesRef.current = [...tablesRef.current, table];
        }
        setOpenTabIds(openTab(stateRef.current, table.id).ids);
        setSelectedTable({ id: table.id, table_name: table.table_name });
      };
      if (table.id === stateRef.current.activeId) open();
      else runUnlessDirty(open);
    },
    [setSelectedTable]
  );

  const showAfter = useCallback(
    (next: () => TabsState) => {
      const apply = () => show(next());
      if (next().activeId === stateRef.current.activeId) apply();
      else runUnlessDirty(apply);
    },
    [show]
  );

  const closeOne = useCallback((id: string) => showAfter(() => closeTab(stateRef.current, id)), [showAfter]);
  const closeOthers = useCallback((id: string) => showAfter(() => closeOtherTabs(stateRef.current, id)), [showAfter]);
  const closeAll = useCallback(() => showAfter(closeAllTabs), [showAfter]);

  const applyTables = useCallback(
    (tables: TjdbTable[], opened?: TjdbTable | null) => {
      tablesRef.current = tables;
      const existing = tables.map((table) => table.id);
      let next: TabsState;
      if (restoredRef.current) {
        next = settleTabs(stateRef.current, existing);
      } else {
        restoredRef.current = true;
        next = settleTabs(readStored(organizationId, branchId), existing);
        hydrateViews(readStoredViews(organizationId, branchId));
        const linked = urlTableRef.current;
        if (linked && existing.includes(linked)) next = openTab(next, linked);
      }
      if (opened && existing.includes(opened.id)) next = openTab(next, opened.id);
      show(next);
    },
    [organizationId, branchId, show, hydrateViews]
  );

  // A table's view (filters, sort, page, scroll) lasts as long as its tab.
  // Not before the restore: the tabs are still empty then, and the saved views would be dropped with them.
  useEffect(() => {
    if (restoredRef.current) pruneViews(openTabIds);
  }, [openTabIds, pruneViews]);

  // Each open table's filters and sort are saved in this browser, so a reload returns to them.
  useEffect(() => {
    if (!organizationId) return;
    let last = '';
    return useTjdbStore.subscribe((state: { views: Record<string, SavedViews[string]> }) => {
      if (!restoredRef.current) return;
      const saved = Object.fromEntries(
        Object.entries(state.views).map(([id, { queryFilters, sortFilters }]) => [id, { queryFilters, sortFilters }])
      );
      const serialised = JSON.stringify(saved);
      if (serialised === last) return;
      last = serialised;
      writeStoredViews(organizationId, branchId, saved);
    });
  }, [organizationId, branchId]);

  // Persist, and keep the address bar pointing at the open table. Nothing is written until the first restore, or the
  // empty initial state would overwrite what was saved.
  useEffect(() => {
    if (!restoredRef.current) return;
    if (organizationId) writeStored(organizationId, branchId, { ids: openTabIds, activeId: selectedTable.id ?? null });
    // Another hook's write queued in the same commit can still be overwritten. `searchParams` is a dependency: the next
    // render sees the lost write and corrects it.
    if (searchParams.get(TABLE_PARAM) === (selectedTable.id ?? null)) return;
    setSearchParams(withTableParam(window.location.search, selectedTable.id ?? null), { replace: true });
  }, [openTabIds, selectedTable.id, organizationId, branchId, searchParams, setSearchParams]);

  return {
    openTabIds,
    openTable,
    closeTab: closeOne,
    closeOtherTabs: closeOthers,
    closeAllTabs: closeAll,
    applyTables,
  };
}
