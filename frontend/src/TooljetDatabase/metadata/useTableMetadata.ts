import { useCallback } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { currentEnvironmentId, useTjdbActions, useTjdbStore } from '../_stores/tjdbStore';

export type TableMetadata = {
  rawColumns: unknown[];
  columns: Array<{ Header: string; accessor: string; [key: string]: unknown }>;
  foreignKeys: unknown[];
  configurations: Record<string, unknown>;
};

type FetchTableMetadata = (
  organizationId: string,
  tableName: string,
  environmentId?: string | null
) => Promise<TableMetadata | null>;

// Every table's metadata sits under this prefix: ['tjdb', 'metadata', environmentId, tableId]. By id, not name: a
// table that is deleted and created again under the same name must not be served the old table's columns.
export const METADATA_KEY = ['tjdb', 'metadata'] as const;
export const metadataKey = (environmentId: string | null, tableId: string) =>
  [...METADATA_KEY, environmentId, tableId] as const;

// The store action reports a failed read with a toast and `null`; a query needs a throw.
const useReadMetadata = () => {
  const { fetchTableMetadata } = useTjdbActions() as { fetchTableMetadata: FetchTableMetadata };
  return useCallback(
    async (organizationId: string, tableName: string, environmentId: string | null) => {
      const metadata = await fetchTableMetadata(organizationId, tableName, environmentId);
      if (!metadata) throw new Error(`Could not read the columns of "${tableName}"`);
      return metadata;
    },
    [fetchTableMetadata]
  );
};

// The columns, relations and configuration of a table in the selected environment. Cached per environment and table,
// so a table that was open before shows its header at once and refreshes behind it.
export const useTableMetadata = (
  organizationId: string,
  table: { id: string; table_name: string },
  { enabled }: { enabled: boolean }
) => {
  const environmentId = useTjdbStore(
    (state: { selectedEnvironment: { id: string } | null }) => state.selectedEnvironment?.id ?? null
  );
  const read = useReadMetadata();
  return useQuery<TableMetadata, Error>({
    queryKey: metadataKey(environmentId, table.id),
    queryFn: () => read(organizationId, table.table_name, environmentId),
    enabled: enabled && !!environmentId && !!table.id && !!table.table_name && !!organizationId,
  });
};

// Reads a table's metadata into the cache and resolves it, `null` when the read fails. `staleTime` 0 forces a read;
// leaving it out serves a cached read the query client still counts as fresh.
const useFetchTableMetadata = (staleTime?: number) => {
  const queryClient = useQueryClient();
  const read = useReadMetadata();
  return useCallback(
    async (
      organizationId: string | null,
      tableName: string | undefined,
      tableId: string | undefined
    ): Promise<TableMetadata | null> => {
      if (!organizationId || !tableName || !tableId) return null;
      const environmentId = currentEnvironmentId();
      try {
        return await queryClient.fetchQuery({
          queryKey: metadataKey(environmentId, tableId),
          queryFn: () => read(organizationId, tableName, environmentId),
          ...(staleTime === undefined ? {} : { staleTime }),
        });
      } catch {
        return null;
      }
    },
    [queryClient, read, staleTime]
  );
};

// For the writes that change a table's schema: reads the metadata again and leaves it in the cache, so the table
// never comes back from the cache with the columns it had before the write. Resolves `null` when the read fails.
export const useRefreshTableMetadata = () => useFetchTableMetadata(0);

// For a panel action on a table that may not be open: the cached read when it is fresh, else a read that fills the
// cache. Resolves `null` when the read fails.
export const useReadTableMetadata = () => useFetchTableMetadata();
