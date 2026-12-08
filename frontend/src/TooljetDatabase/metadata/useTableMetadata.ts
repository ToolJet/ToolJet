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

// Every table's metadata sits under this prefix: ['tjdb', 'metadata', environmentId, tableName].
export const METADATA_KEY = ['tjdb', 'metadata'] as const;
export const metadataKey = (environmentId: string | null, tableName: string) =>
  [...METADATA_KEY, environmentId, tableName] as const;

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
export const useTableMetadata = (organizationId: string, tableName: string, { enabled }: { enabled: boolean }) => {
  const environmentId = useTjdbStore(
    (state: { selectedEnvironment: { id: string } | null }) => state.selectedEnvironment?.id ?? null
  );
  const read = useReadMetadata();
  return useQuery<TableMetadata, Error>({
    queryKey: metadataKey(environmentId, tableName),
    queryFn: () => read(organizationId, tableName, environmentId),
    enabled: enabled && !!environmentId && !!tableName && !!organizationId,
  });
};

// For the writes that change a table's schema: reads the metadata again and leaves it in the cache, so the table
// never comes back from the cache with the columns it had before the write. Resolves `null` when the read fails.
export const useRefreshTableMetadata = () => {
  const queryClient = useQueryClient();
  const read = useReadMetadata();
  return useCallback(
    async (organizationId: string | null, tableName: string | undefined): Promise<TableMetadata | null> => {
      if (!organizationId || !tableName) return null;
      const environmentId = currentEnvironmentId();
      try {
        return await queryClient.fetchQuery({
          queryKey: metadataKey(environmentId, tableName),
          queryFn: () => read(organizationId, tableName, environmentId),
          staleTime: 0,
        });
      } catch {
        return null;
      }
    },
    [queryClient, read]
  );
};
