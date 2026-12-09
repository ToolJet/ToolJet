import { useQuery } from '@tanstack/react-query';
import { appEnvironmentService } from '@/_services/app_environment.service';

interface WorkspaceEnvironment {
  id: string;
  name: string;
  is_default: boolean;
  enabled: boolean;
  priority: number;
}

// The workspace's environments. `environments` is null until they load; the list waits for them.
export function useWorkspaceEnvironments(workspaceId: string) {
  const query = useQuery<WorkspaceEnvironment[]>({
    queryKey: ['environments', workspaceId],
    queryFn: async () => (await appEnvironmentService.getAllEnvironments()).environments,
  });
  return { environments: query.data ?? null, failed: query.isError, refetch: query.refetch };
}
