import { useQuery } from '@tanstack/react-query';
import { tooljetDatabaseService } from '@/_services/tooljetDatabase.service';

// A table's migration chain and what each environment has applied: ['tjdb', 'migrations', organizationId, tableId].
// By table, so a table opened before shows its numbers at once and refreshes behind them. The header and the export
// modal read the same entry.
export const MIGRATIONS_KEY = ['tjdb', 'migrations'] as const;
export const migrationsKey = (organizationId: string | null, tableId: string | undefined) =>
  [...MIGRATIONS_KEY, organizationId, tableId] as const;

export type TableMigrations = {
  migrations?: unknown[];
  environments?: Array<{ environment_id: string; [key: string]: unknown }>;
  [key: string]: unknown;
};

export const useTableMigrationsQuery = (
  organizationId: string | null,
  tableId: string | undefined,
  { enabled = true }: { enabled?: boolean } = {}
) =>
  useQuery<TableMigrations | null, Error>({
    queryKey: migrationsKey(organizationId, tableId),
    queryFn: async () => {
      const { data, error } = await tooljetDatabaseService.getTableMigrations(organizationId, tableId);
      if (error) throw new Error(error?.message ?? 'Failed to read the table migrations');
      return data?.result ?? null;
    },
    enabled: enabled && !!organizationId && !!tableId,
  });
