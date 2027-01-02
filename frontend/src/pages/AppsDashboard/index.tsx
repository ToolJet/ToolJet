import React from 'react';
import { useLocation } from 'react-router-dom';

import { useHeaderSearchConfig } from '@/_hooks/useHeaderSearchConfig';
import { authenticationService } from '@/_services/authentication.service';

import { useAppsStore } from '@/_stores/appsStore';
import { useSearchStore } from '@/_stores/searchStore';
import { useIsWorkspaceBranchLocked } from '@/pages/AppsDashboard/hooks/useIsWorkspaceBranchLocked';
import { useResetDashboardPagination } from './hooks/useRootAppsQuery';
import { useDashboardView } from '@/pages/AppsDashboard/hooks/useDashboardView';
import { useAppTypeAccessGuard } from '@/pages/AppsDashboard/hooks/useAppTypeAccessGuard';
import { useAiOnboarding } from '@/pages/AppsDashboard/hooks/useAiOnboarding';
import { useFaviconAndTitle } from '@/pages/AppsDashboard/hooks/useFaviconAndTitle';
import { useGitSyncNotifications } from '@/pages/AppsDashboard/hooks/useGitSyncNotifications';
import { usePendingGitSyncToast } from '@/pages/AppsDashboard/hooks/usePendingGitSyncToast';
import { useRefreshBranchesOnMount } from '@/pages/AppsDashboard/hooks/useRefreshBranchesOnMount';
import { useTemplateLibraryDeepLink } from '@/pages/AppsDashboard/hooks/useTemplateLibraryDeepLink';

import { TJLoader } from '@/_ui/TJLoader/TJLoader';
import { Separator } from '@/components/ui/Rocket/Separator/Separator';
import PageHeader from '@/pages/components/PageHeader';
import PlanTag from '@/pages/shared/components/PlanTag';
import SsrfNoticeBanner from '@/pages/shared/components/SsrfNoticeBanner';
import WorkspaceLockedBanner from '@/_ui/WorkspaceLockedBanner';

import { DashboardEmptyState } from './components/EmptyStates';
import AddFolderButton from './components/AddFolderButton';
import AddNewAppButton from './components/AddNewAppButton';
import BuildWithAIButton from './components/BuildWithAIButton';
import MoreActionsMenu from './components/MoreActionsMenu';
import ViewTabs from './components/ViewTabs';
import Dialogs from './components/Dialogs';

import {
  appTypeToDisplayNameMapping,
  hasCreatePermissionForAppType,
  isEndUser,
  searchPlaceholderByAppType,
  staticContentMappingByAppType,
  type TAppType,
} from './helper';
import { getWorkflowTab, WORKFLOW_TABS } from './workflowTabs';

interface IAppsDashboardProps {
  appType: TAppType;
}

export default function AppsDashboard({ appType }: IAppsDashboardProps) {
  const { pathname } = useLocation();
  // Approvals/Executions guard their own access.
  const isWorkflowSubTab = appType === 'workflow' && getWorkflowTab(pathname) !== WORKFLOW_TABS.LIST;

  useHeaderSearchConfig({ placeholder: searchPlaceholderByAppType[appType] });

  const { isBranchLocked } = useIsWorkspaceBranchLocked();

  const { showPermissionDenied, closePermissionDenied } = useAiOnboarding(appType);

  useAppTypeAccessGuard(appType);
  useFaviconAndTitle();

  usePendingGitSyncToast();
  useGitSyncNotifications();
  useRefreshBranchesOnMount();

  useTemplateLibraryDeepLink(appType);

  const searchQuery: string = useSearchStore((state) => state.debouncedSearchQuery);
  useResetDashboardPagination(appType);
  const showAIOnboardingLoadingScreen = useAppsStore((state) => state.showAIOnboardingLoadingScreen);

  const { view, rootEmpty } = useDashboardView(appType, isWorkflowSubTab);

  const hasCreatePermission = hasCreatePermissionForAppType(appType);

  const hasItems = !rootEmpty || searchQuery.trim() !== '';

  if (showAIOnboardingLoadingScreen) return <TJLoader />;

  const content = staticContentMappingByAppType[appType];
  const endUserCopy = isEndUser(authenticationService.currentSessionValue?.role) ? content.endUser : undefined;

  return (
    <>
      <WorkspaceLockedBanner showNewBanner pageContext={`${appTypeToDisplayNameMapping[appType]}s`} />

      <main className="tw-flex tw-min-h-0 tw-flex-1 tw-flex-col tw-gap-4 tw-pt-10">
        <PageHeader
          title={content.title}
          description={endUserCopy?.description ?? content.description}
          actions={
            <PlanTag feature={appType} plan="team">
              {hasCreatePermission ? (
                <>
                  {hasItems && (
                    <>
                      <AddNewAppButton appType={appType} />
                      <BuildWithAIButton appType={appType} />
                    </>
                  )}

                  <AddFolderButton appType={appType} />
                  <MoreActionsMenu appType={appType} />
                </>
              ) : null}
            </PlanTag>
          }
        />

        {hasItems || appType === 'workflow' ? (
          <ViewTabs view={view} appType={appType} isEmpty={!hasItems} />
        ) : (
          <>
            <Separator className="tw-mx-[4.375rem] tw-w-auto" />

            <DashboardEmptyState appType={appType} />
          </>
        )}
      </main>

      <SsrfNoticeBanner />

      <Dialogs
        appType={appType}
        isBranchLocked={isBranchLocked}
        hasCreatePermission={hasCreatePermission}
        showInsufficentPermissionModalstate={showPermissionDenied}
        handleClosePermissionDeniedModal={closePermissionDenied}
      />
    </>
  );
}
