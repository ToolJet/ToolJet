import { useEffect } from 'react';
import { toast } from 'react-hot-toast';
import { useNavigate } from 'react-router-dom';

import { getWorkspaceId } from '@/_helpers/utils';
import { authenticationService } from '@/_services/authentication.service';

import { canUserPerformWorkflowAction, type TAppType } from '../helper';

// Sends users without access to this app type back to the workspace home.
export function useAppTypeAccessGuard(appType: TAppType) {
  const navigate = useNavigate();

  const { role } = authenticationService.currentSessionValue;
  const { hasViewPermission } = canUserPerformWorkflowAction();
  const canViewWorkflows = hasViewPermission;

  const shouldRedirect =
    (appType === 'module' && role?.name === 'end-user') || (appType === 'workflow' && !canViewWorkflows);

  useEffect(() => {
    if (!shouldRedirect) return;

    // Only workflows explain the redirect; end users are sent away from modules silently.
    if (appType === 'workflow') toast.error('You do not have permission to view workflows');

    navigate(`/${getWorkspaceId()}/home`);
  }, [shouldRedirect, appType, navigate]);
}
