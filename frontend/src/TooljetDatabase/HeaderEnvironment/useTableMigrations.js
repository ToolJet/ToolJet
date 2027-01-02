import { useCallback, useContext, useEffect, useRef } from 'react';
import { useQueryClient } from '@tanstack/react-query';

import { TooljetDatabaseContext } from '../context';
import { useTjdbStore } from '../_stores/tjdbStore';
import { tablesKey, useRefreshTables } from '../TablesPanel/tablesQuery';
import { MIGRATIONS_KEY, useTableMigrationsQuery } from './tableMigrationsQuery';

/**
 * The open table's migration chain, plus which of it each environment has applied (null until loaded, and while no
 * table is open). Cached per table; a recorded migration (`migrationsVersion`) marks every table's chain stale and
 * refetches the open one.
 * `refetchTables` marks the table list stale for the per-environment `has_relation`: a promote creates a relation in a
 * new environment, and that has to be read again, not inferred client-side.
 */
export function useTableMigrations() {
  const { organizationId, selectedTable } = useContext(TooljetDatabaseContext);
  const migrationsVersion = useTjdbStore((state) => state.migrationsVersion);
  const queryClient = useQueryClient();
  const refreshTables = useRefreshTables(organizationId);
  const { data, refetch } = useTableMigrationsQuery(organizationId, selectedTable?.id);

  // Stored before resolving: the next schema read looks up its table name there, ahead of the page's own effect.
  const refetchTables = useCallback(
    () =>
      refreshTables().then(() => {
        useTjdbStore.getState().actions.setTables(queryClient.getQueryData(tablesKey(organizationId)) ?? []);
      }),
    [refreshTables, queryClient, organizationId]
  );

  // A recorded migration changes the chain and where the table is pending, which the table list's sync dots show. The
  // page read both when it opened, so only a later bump reads them again.
  const seenMigrationsVersionRef = useRef(migrationsVersion);
  useEffect(() => {
    if (seenMigrationsVersionRef.current === migrationsVersion) return;
    seenMigrationsVersionRef.current = migrationsVersion;
    queryClient.invalidateQueries({ queryKey: MIGRATIONS_KEY });
    refetchTables();
  }, [migrationsVersion, queryClient, refetchTables]);

  return { tableMigrations: data ?? null, refetchTableMigrations: refetch, refetchTables };
}
