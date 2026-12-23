import React from 'react';
import queryString from 'query-string';

import { Button } from '@/components/ui/Button/Button';
import { getPrivateRoute } from '@/_helpers/routes';
import { validateName, hasBuilderRole } from '@/_helpers/utils';
import { appendBranchName } from '@/_helpers/active-branch';
import {
  getEnvironmentAccessFromPermissions as rawGetEnvironmentAccessFromPermissions,
  getDefaultEnvironment,
} from '@/_helpers/environmentAccess';
import { authenticationService } from '@/_services/authentication.service';
import { useLicenseStore } from '@/_stores/licenseStore';
import { useWorkspaceBranchesStore } from '@/_stores/workspaceBranchesStore';
import { generateCypressDataCy } from '@/modules/common/helpers/cypressHelpers';

import { canReadApp } from '../helper';
import { useIsModulesLocked } from '../hooks/useIsModulesLocked';

import type { TAppType } from '../helper';
import type { AppItem } from '../dummyData/types';
import type { ILicenseStore } from '@/_stores/types/licenseStore';
import type { IWorkspaceBranchesStore } from '@/_stores/types/workspaceBranchesStore';

// Untyped JS helper — cast at the import site.
const getEnvironmentAccessFromPermissions = rawGetEnvironmentAccessFromPermissions as (
  permissions: unknown,
  appId: string
) => Record<'development' | 'staging' | 'production' | 'released', boolean>;

interface ViewButtonProps {
  appDetails: AppItem;
  appType: TAppType;
  className?: string;
}

export default function ViewButton({ appDetails, appType, className }: ViewButtonProps) {
  const featureAccess = useLicenseStore((state: ILicenseStore) => state.featureAccess);
  const currentBranch = useWorkspaceBranchesStore((state: IWorkspaceBranchesStore) => state.currentBranch);
  const isModulesLocked = useIsModulesLocked(appType);

  // Editors get the Edit button instead; workflows have no preview.
  if (appType === 'workflow' || appDetails.actions?.edit || !canReadApp(appDetails, appType)) return null;

  const { id, slug } = appDetails;
  const slugOrId = validateName(slug, 'slug', true, false, false, false).status ? slug : id;

  // View button for module
  if (appType === 'module') {
    // A hard navigation drops the in-memory active-branch cache, so the branch travels in the URL.
    const handleViewModule = () => {
      // The button is disabled, but the DOM can be edited, so the handler refuses too.
      if (isModulesLocked) return;
      window.location.href = appendBranchName(getPrivateRoute('editor', { slug: slugOrId }), currentBranch?.name);
    };

    return (
      <Button
        variant="secondary"
        size="medium"
        className={className}
        disabled={isModulesLocked}
        onClick={handleViewModule}
        data-cy={`${generateCypressDataCy(appDetails.name)}-view-button`}
      >
        View
      </Button>
    );
  }

  const session = authenticationService.currentSessionValue;

  // Backend resolves all folder-derived permissions into editable_apps_id, viewable_apps_id,
  // and appSpecificEnvironmentAccess at session time — no frontend folder checks needed.
  const environmentAccess = getEnvironmentAccessFromPermissions(session?.app_group_permissions, id);
  const hasNonReleasedPreviewAccess =
    environmentAccess.development || environmentAccess.staging || environmentAccess.production;

  if (!hasNonReleasedPreviewAccess) return null;

  const handlePreview = () => {
    const isBuilder = hasBuilderRole(session?.role ?? {});
    const isLicenseInvalid = featureAccess?.licenseStatus?.isExpired || !featureAccess?.licenseStatus?.isLicenseValid;
    // The env param is dropped on an invalid license (basic plan), which has no multi-environment support.
    const previewQuery = isLicenseInvalid
      ? ''
      : queryString.stringify({ env: getDefaultEnvironment(environmentAccess, isBuilder, true) });

    // The list API doesn't return the app's home page handle (the old endpoint didn't either), so Preview opens `home`.
    window.open(`/applications/${slugOrId}/home${previewQuery ? `?${previewQuery}` : ''}`, '_blank');
  };

  // Preview button for front-end app
  return (
    <Button variant="secondary" size="medium" data-cy="preview-button" className={className} onClick={handlePreview}>
      Preview
    </Button>
  );
}
