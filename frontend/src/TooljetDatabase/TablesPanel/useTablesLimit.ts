import { useQuery } from '@tanstack/react-query';
import { tooljetDatabaseService } from '@/_services/tooljetDatabase.service';
import { tablesLimitKey } from './tablesQuery';

export interface TablesLimit {
  current?: number;
  total?: number;
}

// The workspace's table quota. Call it once per page and share the result (context), not once per consumer.
// Read again only after a create or a delete (they invalidate its key): renames and tab switches must not cost a
// request. Waits for the first list load, `enabled`, so it does not race the list.
export function useTablesLimit(organizationId: string | null, enabled = true) {
  const { data } = useQuery<TablesLimit>({
    queryKey: tablesLimitKey(organizationId),
    queryFn: async () => {
      const response: { data?: { tablesCount?: TablesLimit } } = await tooljetDatabaseService.getTablesLimit();
      return response?.data?.tablesCount ?? {};
    },
    enabled: enabled && !!organizationId,
  });
  const limit = data ?? {};
  const reached = limit.current !== undefined && limit.total !== undefined && limit.current >= limit.total;
  return { limit, reached };
}
