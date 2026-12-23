import { toast } from 'react-hot-toast';
import { useNavigate } from 'react-router-dom';
import { queryOptions, useMutation, useQuery } from '@tanstack/react-query';

import { getWorkspaceId } from '@/_helpers/utils';
import { libraryAppService } from '@/_services/library-app.service';
import { useWorkspaceBranchesStore } from '@/_stores/workspaceBranchesStore';
import { isAppNameTakenError } from '@/HomePage/helper';
import { useAppsStore } from '@/_stores/appsStore';
import { useDeleteAiCookies } from '@/_services/hooks/aiOnboardingServiceHooks';
import posthogHelper from '@/modules/common/helpers/posthogHelper';

export function useDeployTemplateApp() {
  const navigate = useNavigate();

  const activeBranchId = useWorkspaceBranchesStore((state) => state.activeBranchId);
  const setShowAIOnboardingLoadingScreen = useAppsStore((state) => state.setShowAIOnboardingLoadingScreen);

  const { mutate: deleteAiCookies } = useDeleteAiCookies();

  return useMutation({
    mutationFn: ({ identifier, appName, dependentPlugins = [], shouldAutoImportPlugin = false }) =>
      libraryAppService.deploy(identifier, appName, dependentPlugins, shouldAutoImportPlugin, activeBranchId),
    // Any deploy, success or failure, consumes the website-onboarding cookies so they can't deploy a second app.
    onSettled: () => {
      deleteAiCookies();
      setShowAIOnboardingLoadingScreen(false);
    },
    onError: (error) => {
      // A taken name is shown inline by the name dialog, so no toast.
      if (isAppNameTakenError(error)) return;
      toast.error(error?.error ?? '');
    },
    onSuccess: (response, variables) => {
      toast.success(`${variables.appTypeDisplayName} created successfully!`, { position: 'top-center' });

      posthogHelper.captureEvent('app_created', { entry_source: 'template' });

      navigate(`/${getWorkspaceId()}/apps/${response.app[0].id}`, {
        state: { commitEnabled: variables.isCommitEnabled ?? false },
      });
    },
  });
}

// The branch is part of the key: the default name is made unique among the apps of that branch.
export const templateDefaultAppNameQueryOptions = ({ templateId, branchId }) =>
  queryOptions({
    queryKey: ['templateDefaultAppName', { templateId, branchId }],
    queryFn: () => libraryAppService.defaultAppName(templateId, branchId),
    select: (response) => response?.name,
  });

export function useFetchTemplateDependentPlugins(templateId) {
  return useQuery({
    queryKey: ['templateDependentPlugins', templateId],
    queryFn: () => libraryAppService.findDependentPluginsInTemplate(templateId),
    enabled: !!templateId,
  });
}
