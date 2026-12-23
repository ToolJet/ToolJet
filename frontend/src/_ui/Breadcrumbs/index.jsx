import React, { useContext } from 'react';
import { Link, useLocation } from 'react-router-dom';
import SolidIcon from '../Icon/SolidIcons';
import { BreadCrumbContext } from '@/App/BreadCrumbContext';
import cx from 'classnames';

// define some custom breadcrumbs for certain routes (optional)
const routes = [
  { path: '/:workspace_id/home', breadcrumb: 'Home' },
  { path: '/:worspace_id', breadcrumb: 'Applications' },
  { path: '/:workspace_id/modules', breadcrumb: 'Modules' },
  { path: '/:workspace_id/query-library', breadcrumb: 'Query library' },
  { path: '/:worspace_id/database', breadcrumb: 'Tables', props: { dataCy: 'tables-page-header' } },
  { path: '/workspace-settings', breadcrumb: 'Workspace settings' },
  { path: '/:worpsace_id/audit-logs', breadcrumb: ' ' },
  { path: '/:workspace_id/usage-analytics', breadcrumb: ' ' },
  { path: '/data-sources', breadcrumb: 'Data sources' },
  { path: '/:worspace_id/workspace-constants', breadcrumb: 'Workspace constants' },
  { path: '/integrations', breadcrumb: 'Integrations / plugins', props: { beta: true } },
  { path: '/license', breadcrumb: 'Enterprise Edition' },
  { path: '/settings/all-users', breadcrumb: 'Settings' },
  { path: '/settings/manage-instance-settings', breadcrumb: 'Settings' },
  { path: '/settings/all-workspaces', breadcrumb: 'Settings' },
  { path: '/settings/white-labelling', breadcrumb: 'Settings' },
  { path: '/settings/license', breadcrumb: 'Settings' },
  { path: '/settings/smtp', breadcrumb: 'Settings' },
  { path: '/settings/instance-login', breadcrumb: 'Settings' },
  { path: '/settings/llm-key', breadcrumb: 'Settings' },
  { path: '/settings/migrations', breadcrumb: 'Settings' },
  { path: '/settings/ai-credits-usage', breadcrumb: 'Settings' },
  { path: '/:worspace_id/workflows', breadcrumb: 'Workflows', props: { beta: true } },
  { path: '/integrations/installed', breadcrumb: 'Integrations' },
  { path: '/integrations/marketplace', breadcrumb: 'Integrations' },
];
import useBreadcrumbs from 'use-react-router-breadcrumbs';
import { decodeEntities } from '@/_helpers/utils';

/** Whether the page title repeats the route's own label, so the breadcrumb would read "Home > Home". */
export const isSameAsSection = (routeLabel, pageTitle) =>
  typeof routeLabel === 'string' &&
  typeof pageTitle === 'string' &&
  routeLabel.trim().toLowerCase() === pageTitle.trim().toLowerCase();

export const Breadcrumbs = ({ darkMode, dataCy }) => {
  const { sidebarNav } = useContext(BreadCrumbContext);
  const breadcrumbs = useBreadcrumbs(routes, { excludePaths: ['/'] });
  const location = useLocation();
  const search = location.search || '';
  return (
    <ol className="breadcrumb breadcrumb-arrows">
      {breadcrumbs.map(({ breadcrumb, beta, match }, i) => {
        if (i === 1 || breadcrumbs?.length === 1) {
          // A page whose title is its section's name (Home) shows it once, not as "Home > Home".
          if (breadcrumb && sidebarNav?.length > 0 && isSameAsSection(match?.route?.breadcrumb, sidebarNav)) {
            return (
              <div key={breadcrumb.key} className="tj-dashboard-header-title-wrap" data-cy={dataCy ?? ''}>
                <li className="breadcrumb-item font-weight-500" data-cy="breadcrumb-page-title">
                  {decodeEntities(sidebarNav)}
                </li>
              </div>
            );
          }
          return (
            breadcrumb &&
            sidebarNav?.length > 0 && (
              <div key={breadcrumb.key} className="tj-dashboard-header-title-wrap" data-cy={dataCy ?? ''}>
                <p className="tj-text-xsm">{breadcrumb}</p>
                <SolidIcon name="cheveronright" fill={darkMode ? '#FDFDFE' : '#131620'} />
                <li className="breadcrumb-item font-weight-500" data-cy="breadcrumb-page-title">
                  {sidebarNav && decodeEntities(sidebarNav)}
                </li>
              </div>
            )
          );
        }
        return null;
      })}
    </ol>
  );
};
