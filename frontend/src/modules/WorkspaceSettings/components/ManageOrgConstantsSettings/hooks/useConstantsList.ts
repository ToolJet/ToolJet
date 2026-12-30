import { useEffect, useMemo } from 'react';
import { useQuery } from '@tanstack/react-query';
import { toast } from 'react-hot-toast';
import { orgConstantsV2Service } from '@/_services/organization_constants_v2.service';
import type {
  ConstantListItem,
  ConstantSort,
  ConstantSource,
  ConstantType,
  ConstantsListMeta,
  ConstantsListResponse,
} from '@/_services/types/organizationConstantsV2.types';
import type { ConstantsListStatus } from '@/_stores/types/constantsListStore';
import { readLocalPins, type PinScope } from '../helpers/localPins';
import { useConstantsListStore } from '../store/constantsListStore';

export const ITEMS_PER_PAGE = 50;

// Every constants query sits under this prefix: ['constants', 'list', environmentId, type, sort, source, search, page].
export const CONSTANTS_KEY = ['constants'] as const;
export const CONSTANTS_LIST_KEY = [...CONSTANTS_KEY, 'list'] as const;

export interface ConstantsListView {
  environmentId: string | undefined;
  type: ConstantType;
  sort: ConstantSort;
  source: ConstantSource[];
  /** Whose device pins (`.env` constants) to send and update. */
  pinScope: PinScope;
}

const EMPTY_ITEMS: ConstantListItem[] = [];

// Device pins are not in the key: they are read from storage when the request goes out, and every pin write
// invalidates this prefix, so the list is refetched with the new pins.
export const constantsListKey = (
  { environmentId, type, sort, source }: ConstantsListView,
  search: string,
  page: number
) => [...CONSTANTS_LIST_KEY, environmentId, type, sort, source.join(','), search, page] as const;

// The list of the open view. Page and search come from the store, the rest from the URL-owned view.
// While another page or sort of the same environment and tab loads, its rows stay; a different environment or tab
// shows the skeleton, never the previous one's rows (they would pass for this view's values).
export function useConstantsList(view: ConstantsListView, { enabled }: { enabled: boolean }) {
  const page = useConstantsListStore((state) => state.query.page);
  const search = useConstantsListStore((state) => state.query.searchKey);
  const setPage = useConstantsListStore((state) => state.setPage);
  const { environmentId, type, sort, source, pinScope } = view;
  const queryKey = constantsListKey(view, search, page);

  const query = useQuery<ConstantsListResponse>({
    queryKey,
    queryFn: ({ signal }) =>
      orgConstantsV2Service.list(
        {
          // `enabled` below keeps this from running without one.
          environmentId: environmentId as string,
          type,
          sort,
          source,
          search,
          page,
          perPage: ITEMS_PER_PAGE,
          localPins: readLocalPins(pinScope)[type],
        },
        { signal }
      ),
    enabled: enabled && !!environmentId,
    placeholderData: (previous, previousQuery) =>
      previousQuery?.queryKey[2] === environmentId && previousQuery?.queryKey[3] === type ? previous : undefined,
  });

  const { data, isError, errorUpdatedAt, isPlaceholderData } = query;

  // Rows can vanish elsewhere (or through our own delete), leaving this page past the end: step back to the last one.
  const lastPage = data ? Math.max(1, Math.ceil(data.total / data.page_size)) : 1;
  const pastEnd = !!data && !isPlaceholderData && page > lastPage;
  useEffect(() => {
    if (pastEnd) setPage(lastPage);
  }, [pastEnd, lastPage, setPage]);

  // A failed refetch keeps the rows on screen and says so once; the error state is for a view with nothing to show.
  const hasData = !!data;
  useEffect(() => {
    if (isError && hasData) toast.error('Could not refresh the list. Showing the rows loaded earlier.');
  }, [isError, hasData, errorUpdatedAt]);

  const meta = useMemo<ConstantsListMeta | null>(() => {
    if (!data) return null;
    const { items: _items, ...rest } = data;
    return rest;
  }, [data]);

  let status: ConstantsListStatus = 'success';
  if (isError && !data) status = 'error';
  else if (!data || pastEnd) status = 'loading';

  return { items: data?.items ?? EMPTY_ITEMS, meta, status, queryKey, refetch: query.refetch };
}
