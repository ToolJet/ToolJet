import { queryOptions, useQuery } from '@tanstack/react-query';
import { appEnvironmentService } from '@/_services/app_environment.service';

export interface WorkspaceEnvironment {
  id: string;
  name: string;
  is_default: boolean;
  enabled: boolean;
  priority: number;
}

// The workspace's environments, shared by every page that lists them (Constants, Database): one key, one request.
export const workspaceEnvironmentsQuery = (workspaceId: string) =>
  queryOptions({
    queryKey: ['environments', workspaceId],
    queryFn: async (): Promise<WorkspaceEnvironment[]> =>
      (await appEnvironmentService.getAllEnvironments()).environments ?? [],
  });

// `environments` is null until they load.
export function useWorkspaceEnvironments(workspaceId: string) {
  const query = useQuery(workspaceEnvironmentsQuery(workspaceId));
  return { environments: query.data ?? null, failed: query.isError, refetch: query.refetch };
}
