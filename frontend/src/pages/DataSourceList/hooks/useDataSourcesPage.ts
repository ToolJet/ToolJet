import { hashKey, useQuery } from '@tanstack/react-query';
import { useDashboardTelemetry } from '@/_hooks/useDashboardTelemetry';
import type { DataSourceSessionScope } from '@/_hooks/useDataSourceSessionScope';
import { dataSourcesQueryOptions, getListTiming } from '@/_services/globalDatasource.queries';
import type { DataSourcesQueryParams } from '@/_services/types/globalDatasource.types';

export function useDataSourcesPage(params: DataSourcesQueryParams, scope: DataSourceSessionScope, enabled: boolean) {
  const options = dataSourcesQueryOptions(params, scope);
  const query = useQuery({ ...options, enabled });
  const mode = params.folderId ? 'folder' : params.search?.trim() ? 'search' : 'root';
  useDashboardTelemetry(
    hashKey(options.queryKey),
    'data-source',
    mode,
    enabled,
    query.isSuccess && !query.isPlaceholderData,
    getListTiming(query.data)
  );
  return { queryKey: options.queryKey, query };
}
