import { useEffect, useRef, useState } from 'react';
import { toast } from 'react-hot-toast';
import { sample } from 'lodash';

import { authenticationService } from '@/_services/authentication.service';
import { useCreateApp } from '@/_services/hooks/appsServiceHooks';
import { useDeleteAiCookies } from '@/_services/hooks/aiOnboardingServiceHooks';
import { useDeployTemplateApp } from '@/_services/hooks/libraryAppServiceHooks';
import { libraryAppService } from '@/_services/library-app.service';
import { useAppsStore } from '@/_stores/appsStore';
import { useWorkspaceBranchesStore } from '@/_stores/workspaceBranchesStore';
import appIconConfig from '@/HomePage/Configs/AppIcon.json';
import { websitePromptApp } from '@/HomePage/websitePrompt';

import { appTypeToDisplayNameMapping, type TAppType } from '../helper';

interface IUseAiOnboardingResult {
  showPermissionDenied: boolean;
  closePermissionDenied: () => void;
}

// The JS mutation hooks infer `void` variables; cast once here.
type TMutateAsync = (variables: Record<string, unknown>) => Promise<unknown>;

const hasBuilderAccess = () => {
  const roleName = authenticationService.currentSessionValue?.role?.name;
  return roleName === 'admin' || roleName === 'builder';
};

// Cloud onboarding: a prompt or template chosen on the website arrives as session cookies; create that app once on first load.
export function useAiOnboarding(appType: TAppType): IUseAiOnboardingResult {
  const hasRunRef = useRef(false);

  const [showPermissionDenied, setShowPermissionDenied] = useState(false);

  const { mutateAsync: createApp } = useCreateApp() as unknown as { mutateAsync: TMutateAsync };
  const { mutateAsync: deployTemplateApp } = useDeployTemplateApp() as unknown as { mutateAsync: TMutateAsync };
  const setShowAIOnboardingLoadingScreen = useAppsStore((state) => state.setShowAIOnboardingLoadingScreen);
  const { mutate: deleteAiCookies } = useDeleteAiCookies();

  useEffect(() => {
    // Guards StrictMode's double effect: a second run would create a second app.
    if (hasRunRef.current) return;
    hasRunRef.current = true;

    const aiCookies = authenticationService.currentSessionValue?.ai_cookies;
    const latestPrompt: string | undefined = aiCookies?.tj_ai_prompt;
    const templateId: string | undefined = aiCookies?.tj_template_id;

    if (!latestPrompt && !templateId) return;

    if (!hasBuilderAccess()) {
      setShowPermissionDenied(true);
      return;
    }

    const run = async () => {
      setShowAIOnboardingLoadingScreen(true);
      // Once a mutation starts, its onSettled erases the cookies and hides the loader.
      let hasMutationStarted = false;

      try {
        const { currentBranch, actions } = useWorkspaceBranchesStore.getState();

        if (currentBranch && appType !== 'workflow') {
          if (!actions.checkBranchExistsOnRemote(currentBranch.name)) {
            toast.error(
              'Branch does not exist in git. Delete this branch and create a new one to continue to make changes.'
            );
            return;
          }
        }

        // Errors are toasted by the mutation hooks; this only has to clean up.
        if (latestPrompt) {
          const { name, prompt, buildMode } = await websitePromptApp(latestPrompt);
          hasMutationStarted = true;
          await createApp({
            body: {
              name,
              type: appType,
              icon: sample(appIconConfig.iconList),
              prompt,
              ...(buildMode && { buildMode }),
            },
            isCommitEnabled: false,
          });
        } else if (templateId) {
          const fallbackName = templateId.replace(/-/g, ' ');
          const { activeBranchId } = useWorkspaceBranchesStore.getState();
          const appName: string = await libraryAppService
            .defaultAppName(templateId, activeBranchId)
            .then(({ name }: { name?: string } = {}) => name || fallbackName)
            .catch(() => fallbackName);

          hasMutationStarted = true;
          await deployTemplateApp({
            identifier: templateId,
            appName,
            appTypeDisplayName: appTypeToDisplayNameMapping[appType],
            isCommitEnabled: false,
          });
        }
      } catch {
        // Already surfaced by the mutation's onError.
      } finally {
        // Exits before any mutation ran (branch missing, lookup threw) must still clean up.
        if (!hasMutationStarted) {
          deleteAiCookies();
          setShowAIOnboardingLoadingScreen(false);
        }
      }
    };

    run();
  }, []);

  const closePermissionDenied = () => {
    setShowPermissionDenied(false);
    deleteAiCookies();
  };

  return { showPermissionDenied, closePermissionDenied };
}
