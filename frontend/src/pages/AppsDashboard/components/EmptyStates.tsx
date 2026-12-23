import React from 'react';

import EmptyState from '@/pages/components/EmptyState';
import { authenticationService } from '@/_services/authentication.service';
import NoResultFoundIllustration from '../illustrations/NoResultsFound';
import { hasCreatePermissionForAppType, isEndUser, staticContentMappingByAppType, type TAppType } from '../helper';
import AddNewAppButton from './AddNewAppButton';
import BuildWithAIButton from './BuildWithAIButton';
import PlanTag from '@ee/pages/shared/components/PlanTag';

interface NoAppsExistProps {
  icon: React.ReactNode;
  title: string;
  description?: string;
  /** Actions shown under the text, e.g. the add and build-with-AI buttons. */
  children?: React.ReactNode;
}

export function NoAppsExist({ icon, title, description, children }: NoAppsExistProps) {
  return (
    <EmptyState
      icon={icon}
      title={title}
      description={description}
      classes={{ description: 'tw-whitespace-pre-line' }}
      data-cy="dashboard-no-apps"
    >
      {children}
    </EmptyState>
  );
}

export function DashboardEmptyState({ appType }: { appType: TAppType }) {
  const content = staticContentMappingByAppType[appType];
  const endUserCopy = isEndUser(authenticationService.currentSessionValue?.role) ? content.endUser : undefined;
  return (
    <NoAppsExist {...content.emptyState} {...endUserCopy?.emptyState}>
      <PlanTag feature={appType} plan="team">
        {hasCreatePermissionForAppType(appType) && (
          <>
            <AddNewAppButton appType={appType} />
            <BuildWithAIButton appType={appType} />
          </>
        )}
      </PlanTag>
    </NoAppsExist>
  );
}

interface NoResultsProps {
  title: string;
  description?: string;
  'data-cy': string;
}

function NoResults({ title, description, 'data-cy': dataCy }: NoResultsProps) {
  return (
    <EmptyState illustration={<NoResultFoundIllustration />} title={title} description={description} data-cy={dataCy} />
  );
}

export function NoMatchesFound() {
  return <NoResults title="No matches found!" data-cy="dashboard-no-matches" />;
}

export function FolderNotFound() {
  return (
    <NoResults
      title="Folder not found"
      description="It may have been deleted, or you may not have access to it."
      data-cy="dashboard-folder-not-found"
    />
  );
}

export function NoFilterMatches() {
  return (
    <NoResults
      title="No apps match your filters"
      description="Try adjusting or removing your filters to see more apps."
      data-cy="dashboard-no-filter-matches"
    />
  );
}
