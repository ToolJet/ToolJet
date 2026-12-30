import { useQuery } from '@tanstack/react-query';

import { appsLimitQueryOptions, workflowLimitQueryOptions } from '@/_services/hooks/appsServiceHooks';
import { getResourceLimitState, type ResourceLimitState } from '@/_helpers/resourceLimit';
import type { TAppType } from '../helper';

const NO_LIMIT = getResourceLimitState(null);

// Workflows are limited per instance and per workspace; whichever is tighter decides what the dialog shows.
// Reached beats reaching, and the instance limit wins a tie because it can't be lifted from this workspace.
function pickTighterLimit(instance: ResourceLimitState, workspace: ResourceLimitState): ResourceLimitState {
  if (instance.isLimitReached) return instance;
  if (workspace.isLimitReached) return workspace;
  if (instance.isLimitReaching) return instance;
  if (workspace.isLimitReaching) return workspace;
  return NO_LIMIT;
}

// Front-end apps use the license's apps limit; workflows their instance and workspace limits; modules have no limit API.
export function useAppTypeLimit(appType: TAppType): ResourceLimitState {
  const isWorkflow = appType === 'workflow';

  // `appsLimit` is invalidated by the create and delete mutations, so an infinite stale time is safe.
  const { data: appsLimit } = useQuery({
    ...appsLimitQueryOptions(),
    enabled: appType === 'front-end',
    staleTime: Infinity,
  });

  const { data: workflowInstanceLimit } = useQuery({
    ...workflowLimitQueryOptions('instance'),
    enabled: isWorkflow,
    staleTime: Infinity,
  });
  const { data: workflowWorkspaceLimit } = useQuery({
    ...workflowLimitQueryOptions('workspace'),
    enabled: isWorkflow,
    staleTime: Infinity,
  });

  if (appType === 'front-end') return getResourceLimitState(appsLimit);

  if (isWorkflow) {
    // A workflow total of 0 means nothing may be created.
    const options = { treatZeroTotalAsReached: true };
    return pickTighterLimit(
      getResourceLimitState(workflowInstanceLimit, options),
      getResourceLimitState(workflowWorkspaceLimit, options)
    );
  }

  return NO_LIMIT;
}
