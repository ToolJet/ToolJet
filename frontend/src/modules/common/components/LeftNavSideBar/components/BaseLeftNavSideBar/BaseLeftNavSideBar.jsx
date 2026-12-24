import React from 'react';
import { Link } from 'react-router-dom';
import { Home, Blocks, ToyBrick, Workflow, Table2, Puzzle, KeyRound, Moon, Sun, Library } from 'lucide-react';

import { cn } from '@/lib/utils';
import { ToolTip, HOVER_TOOLTIP_DELAY } from '@/_components/ToolTip';
import { NotificationCenter } from '@/_components/NotificationCenter';
import { getPrivateRoute } from '@/_helpers/routes';
import { canAccessTooljetDbDashboard } from '@/_helpers/utils';
import { appendBranchName } from '@/_helpers/active-branch';
import { useWorkspaceBranchesStore } from '@/_stores/workspaceBranchesStore';
import { authenticationService } from '@/_services/authentication.service';
import { canAccessModules } from '@/modules/common/helpers/utils';
import { SettingsMenu } from '@/modules/dashboard/components';
import { isQueryLibraryEnabled } from '@/AppBuilder/QueryLibrary/queryLibraryApp';
import ProfileMenu from '@/modules/common/components/ProfileMenu/ProfileMenu';

const routeLinkClassName = (isRouteActive) => cn('tj-leftsidebar-icon-items', { active: isRouteActive });

const BaseLeftNavSideBar = ({
  checkForUnsavedChanges,
  router,
  workflowsEnabled,
  showNewHomePage,
  darkMode,
  switchDarkMode,
  isAuthorizedForGDS,
  canCreateVariableOrConstant,
  featureAccess,
}) => {
  // Subscribed so links re-render on a branch switch; the URL changes via replaceState, which never re-renders the sidebar.
  // null (not undefined) skips appendBranchName's URL/tab fallback, so links carry a branch only once the store resolves one.
  const activeBranchName = useWorkspaceBranchesStore((state) => state.currentBranch?.name ?? null);

  const hasModuleAccess = canAccessModules(authenticationService.currentSessionValue);
  // Prefix match: dashboard tabs keep the icon active.
  const workflowsRoute = getPrivateRoute('workflows');
  const isWorkflowsRoute = router.pathname === workflowsRoute || router.pathname.startsWith(`${workflowsRoute}/`);
  const showQueryLibraryNavItem =
    isQueryLibraryEnabled(featureAccess) && authenticationService.currentSessionValue?.role?.name !== 'end-user';

  return (
    <div>
      <ul className="sidebar-inner nav nav-vertical">
        {showNewHomePage && (
          <li className="text-center">
            <ToolTip delay={HOVER_TOOLTIP_DELAY} message="Home" placement="right">
              <Link
                to={getPrivateRoute('home')}
                onClick={(event) => checkForUnsavedChanges(getPrivateRoute('home'), event)}
                className={routeLinkClassName(router.pathname === getPrivateRoute('home'))}
                data-cy="icon-home"
                aria-label="Home"
              >
                <Home size={16} />
              </Link>
            </ToolTip>
          </li>
        )}
        <li className="text-center">
          <ToolTip delay={HOVER_TOOLTIP_DELAY} message="Apps" placement="right">
            <Link
              to={appendBranchName(getPrivateRoute('dashboard'), activeBranchName)}
              onClick={(event) => checkForUnsavedChanges(getPrivateRoute('dashboard'), event)}
              className={routeLinkClassName(
                router.pathname === '/:workspaceId' || router.pathname === getPrivateRoute('dashboard')
              )}
              data-cy="icon-dashboard"
              aria-label="Apps"
            >
              <Blocks size={16} />
            </Link>
          </ToolTip>
        </li>

        {hasModuleAccess && (
          <li className="text-center">
            <ToolTip delay={HOVER_TOOLTIP_DELAY} message="Modules" placement="right">
              <Link
                to={appendBranchName(getPrivateRoute('modules'), activeBranchName)}
                onClick={(event) => checkForUnsavedChanges(getPrivateRoute('modules'), event)}
                className={routeLinkClassName(router.pathname === getPrivateRoute('modules'))}
                data-cy="icon-modules"
                aria-label="Modules"
              >
                <ToyBrick size={16} />
              </Link>
            </ToolTip>
          </li>
        )}

        {workflowsEnabled && (
          <li className="text-center">
            <ToolTip delay={HOVER_TOOLTIP_DELAY} message="Workflows" placement="right">
              <Link
                to={appendBranchName(getPrivateRoute('workflows'), activeBranchName)}
                onClick={(event) => checkForUnsavedChanges(getPrivateRoute('workflows'), event)}
                className={routeLinkClassName(isWorkflowsRoute)}
                aria-label="Workflows"
                data-cy="icon-workflows"
              >
                <Workflow size={16} />
              </Link>
            </ToolTip>
          </li>
        )}

        {showQueryLibraryNavItem && (
          <li className="text-center">
            <ToolTip delay={HOVER_TOOLTIP_DELAY} message="Query library" placement="right">
              <Link
                to={appendBranchName(getPrivateRoute('query_library'), activeBranchName)}
                onClick={(event) => checkForUnsavedChanges(getPrivateRoute('query_library'), event)}
                className={routeLinkClassName(router.pathname === getPrivateRoute('query_library'))}
                aria-label="Query library"
                data-cy="icon-query-library"
              >
                <Library size={16} />
              </Link>
            </ToolTip>
          </li>
        )}

        {canAccessTooljetDbDashboard() && (
          <li className="text-center" data-cy={`database-icon`}>
            <ToolTip delay={HOVER_TOOLTIP_DELAY} message="ToolJet Database" placement="right">
              <Link
                to={getPrivateRoute('database')}
                onClick={(event) => checkForUnsavedChanges(getPrivateRoute('database'), event)}
                className={routeLinkClassName(router.pathname === getPrivateRoute('database'))}
                data-cy="icon-database"
                aria-label="ToolJet Database"
              >
                <Table2 size={16} />
              </Link>
            </ToolTip>
          </li>
        )}

        {/* DATASOURCES */}
        {isAuthorizedForGDS && (
          <li className="text-center">
            <ToolTip delay={HOVER_TOOLTIP_DELAY} message="Data sources" placement="right">
              <Link
                to={appendBranchName(getPrivateRoute('data_sources'), activeBranchName)}
                onClick={(event) => checkForUnsavedChanges(getPrivateRoute('data_sources'), event)}
                className={routeLinkClassName(router.pathname === getPrivateRoute('data_sources'))}
                data-cy="icon-global-datasources"
                aria-label="Data sources"
              >
                <Puzzle size={16} />
              </Link>
            </ToolTip>
          </li>
        )}
        {canCreateVariableOrConstant() && (
          <li className="text-center">
            <ToolTip delay={HOVER_TOOLTIP_DELAY} message="Workspace constants" placement="right">
              <Link
                to={getPrivateRoute('workspace_constants')}
                onClick={(event) => checkForUnsavedChanges(getPrivateRoute('workspace_constants'), event)}
                className={routeLinkClassName(router.pathname === getPrivateRoute('workspace_constants'))}
                data-cy="icon-workspace-constants"
                aria-label="Workspace constants"
              >
                <KeyRound size={16} />
              </Link>
            </ToolTip>
          </li>
        )}

        <li className="tj-leftsidebar-icon-items-bottom text-center">
          <ToolTip delay={HOVER_TOOLTIP_DELAY} message="Mode" placement="right">
            <button
              type="button"
              className="cursor-pointer tj-leftsidebar-icon-items"
              onClick={() => switchDarkMode(!darkMode)}
              data-cy="mode-switch-button"
              aria-label={darkMode ? 'Switch to light mode' : 'Switch to dark mode'}
            >
              {darkMode ? <Sun size={16} /> : <Moon size={16} />}
            </button>
          </ToolTip>

          <NotificationCenter darkMode={darkMode} />

          <SettingsMenu
            featureAccess={featureAccess}
            darkMode={darkMode}
            checkForUnsavedChanges={checkForUnsavedChanges}
          />

          <ProfileMenu checkForUnsavedChanges={checkForUnsavedChanges} />
        </li>
      </ul>
    </div>
  );
};

export default BaseLeftNavSideBar;
