import type { StoreApi, UseBoundStore } from 'zustand';

import { createZustandStoreWithImmer } from '@/_stores/utils';
import type {
  ConstantsListStore,
  ConstantsListStoreCreator,
  ConstantsListStoreState,
  FetchConstantsListParams,
} from '@/_stores/types/constantsListStore';
import { orgConstantsV2Service } from '@/_services/organization_constants_v2.service';
import { ConstantTypes, type ConstantType } from '../helpers/constantType';
import { isEnvConstantId, readLocalPins, writeLocalPins } from '../helpers/localPins';
import { insertPins, movePinnedId } from '../helpers/pinOrder';

export const ITEMS_PER_PAGE = 50;

const initialState: ConstantsListStoreState = {
  // Environment, tab, sort and source are owned by the URL (see useConstantsListQueryParams), so only page and search live here.
  query: { page: 1, searchKey: '' },
  // `meta` is the API response without its items: { page, page_size, total, counts }.
  root: { items: [], meta: null, status: 'idle' },
  // TanStack RowSelectionState keyed by constant id.
  rowSelection: {},
  // Pinned ids on the loaded page per tab type, in list order: workspace pins (saved on the server), then `.env` pins
  // (saved on this device). Rebuilt from every list response, so the server and the device stay the source of truth.
  pins: { [ConstantTypes.Secret]: [], [ConstantTypes.Global]: [] },
};

// Kept outside the store because immer freezes state and an AbortController must stay mutable.
let listRequest: AbortController | null = null;
// The URL-owned filters of the last fetch, so a mutation can refetch the page the user is looking at.
let lastListParams: FetchConstantsListParams | null = null;

const createConstantsListStore: ConstantsListStoreCreator = (set, get) => {
  const refetch = () => (lastListParams ? get().fetchList(lastListParams) : Promise.resolve());

  return {
    ...initialState,

    setSearch: (searchKey) => {
      set((state) => {
        state.query.searchKey = searchKey;
        state.query.page = 1;
        state.rowSelection = {};
      });
    },

    setPage: (page) => {
      set((state) => {
        state.query.page = page;
        state.rowSelection = {};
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

    removeItems: (ids) => {
      const removed = new Set(ids);
      set((state) => {
        const before = state.root.items.length;
        state.root.items = state.root.items.filter((item) => !removed.has(item.id));
        if (state.root.meta) state.root.meta.total -= before - state.root.items.length;
        ids.forEach((id) => delete state.rowSelection[id]);
        (Object.keys(state.pins) as ConstantType[]).forEach((type) => {
          state.pins[type] = state.pins[type].filter((id) => !removed.has(id));
        });
      });
    },

    // Workspace constants are pinned on the server; `.env` ones have no row there, so they stay on this device.
    pinConstants: async (type, ids, sort) => {
      const workspaceIds = ids.filter((id) => !isEnvConstantId(id));
      const envIds = ids.filter(isEnvConstantId);
      if (workspaceIds.length) await orgConstantsV2Service.pin({ type, constantIds: workspaceIds, sort });
      if (envIds.length && lastListParams) {
        const { pinScope } = lastListParams;
        const local = readLocalPins(pinScope);
        // Pins only what is on the loaded page (a pin needs its row to find its slot).
        local[type] = insertPins(local[type], get().root.items, envIds, sort);
        writeLocalPins(pinScope, local);
      }
      await refetch();
    },

    unpinConstants: async (type, ids) => {
      await Promise.all(ids.filter((id) => !isEnvConstantId(id)).map((id) => orgConstantsV2Service.unpin(id)));
      const removed = new Set(ids.filter(isEnvConstantId));
      if (removed.size && lastListParams) {
        const { pinScope } = lastListParams;
        const local = readLocalPins(pinScope);
        local[type] = local[type].filter((id) => !removed.has(id));
        writeLocalPins(pinScope, local);
      }
      await refetch();
    },

    // Applies at once so the drag feels instant, then saves. `toIndex` counts among the pins on the loaded page, and a
    // pin stays inside its own group: workspace pins above `.env` pins.
    movePin: async (type, id, toIndex) => {
      const current = get().pins[type];
      const workspaceCount = current.filter((pinId) => !isEnvConstantId(pinId)).length;
      const isEnv = isEnvConstantId(id);
      const [first, last] = isEnv ? [workspaceCount, current.length - 1] : [0, workspaceCount - 1];
      const loadedIds = get().root.items.map((item) => item.id);
      const next = movePinnedId(current, loadedIds, id, Math.min(Math.max(toIndex, first), last));
      set((state) => {
        state.pins[type] = next;
      });

      try {
        if (isEnv) {
          if (!lastListParams) return;
          const { pinScope } = lastListParams;
          const local = readLocalPins(pinScope);
          const moved = next.filter(isEnvConstantId).filter((pinId) => local[type].includes(pinId));
          // Local pins that are not on this page keep their slots.
          let slot = 0;
          local[type] = local[type].map((pinId) => (moved.includes(pinId) ? moved[slot++] : pinId));
          writeLocalPins(pinScope, local);
        } else {
          await orgConstantsV2Service.reorderPins({
            type,
            constantIds: next.filter((pinId) => !isEnvConstantId(pinId)),
          });
        }
      } catch (error) {
        await refetch();
        throw error;
      }
    },

    fetchList: async ({ environmentId, type, sort, source, pinScope }) => {
      // Aborting the previous request guarantees a stale response never overwrites a newer one.
      listRequest?.abort();
      const controller = new AbortController();
      listRequest = controller;
      lastListParams = { environmentId, type, sort, source, pinScope };

      set((state) => {
        state.root.status = 'loading';
      });

      try {
        const { page, searchKey } = get().query;
        const { items, ...meta } = await orgConstantsV2Service.list(
          {
            environmentId,
            type,
            sort,
            source,
            search: searchKey,
            page,
            perPage: ITEMS_PER_PAGE,
            localPins: readLocalPins(pinScope)[type],
          },
          { signal: controller.signal }
        );
        if (controller.signal.aborted) return;
        // Rows can vanish elsewhere (or through our own delete), leaving this page past the end.
        const lastPage = Math.max(1, Math.ceil(meta.total / meta.page_size));
        if (page > lastPage) {
          set((state) => {
            state.query.page = lastPage;
            state.rowSelection = {};
          });
          return get().fetchList({ environmentId, type, sort, source, pinScope });
        }
        set((state) => {
          state.root = { items, meta, status: 'success' };
          state.pins[type] = items.filter((item) => item.pinned).map((item) => item.id);
        });
      } catch {
        if (controller.signal.aborted) return;
        set((state) => {
          state.root.status = 'error';
        });
      }
    },

    createConstant: async (body) => {
      const constant = await orgConstantsV2Service.create(body);
      await refetch();
      return constant;
    },

    updateConstant: async (id, body) => {
      const constant = await orgConstantsV2Service.update(id, body);
      await refetch();
      return constant;
    },

    bulkDeleteConstants: async (ids) => {
      const result = await orgConstantsV2Service.bulkDelete(ids);
      get().removeItems(result.deleted_ids);
      // fetchList steps back a page when the deletes emptied the one the user was on.
      await refetch();
      return result;
    },
  };
};

export const useConstantsListStore: UseBoundStore<StoreApi<ConstantsListStore>> = createZustandStoreWithImmer(
  createConstantsListStore,
  { storeName: 'Constants list store' }
);
