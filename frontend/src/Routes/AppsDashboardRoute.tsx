import React, { Suspense } from 'react';
import { useLocation, useMatch } from 'react-router-dom';

import { useMobileRouteGuard } from '@/_hooks/useMobileRouteGuard';
import { TJLoader } from '@/_ui/TJLoader';
import LayoutRouteWrapper from '@/_ui/Layout/LayoutRouteWrapper';

import { PrivateRoute } from './PrivateRoute';
import { MobileEmptyState } from './MobileBlock';

const MobileAppsDashboard = React.lazy(() => import('@/pages/AppsDashboard/MobileView/MobileAppsDashboard'));

interface IAppsDashboardRouteProps {
  darkMode: boolean;
  switchDarkMode: () => void;
}

const dashboardClasses = { contentContainer: 'tw-h-dvh tw-flex tw-flex-col', contentBody: 'tw-pt-0' };

// The database page scrolls inside the default content body; every other page here owns its full-height layout.
const usesDefaultContentBody = (pathname: string) => pathname.endsWith('/database');

export default function AppsDashboardRoute({ darkMode, switchDarkMode }: IAppsDashboardRouteProps) {
  const { isMobile: isMobileView } = useMobileRouteGuard();

  const isAppsDashboard = useMatch('/:workspaceId');
  const { pathname } = useLocation();
  const defaultContentBody = usesDefaultContentBody(pathname);

  return (
    <PrivateRoute>
      {isMobileView ? (
        isAppsDashboard ? (
          <Suspense fallback={<TJLoader />}>
            <MobileAppsDashboard />
          </Suspense>
        ) : (
          <MobileEmptyState darkMode={darkMode} />
        )
      ) : (
        <LayoutRouteWrapper
          showNewHeader
          classes={defaultContentBody ? undefined : dashboardClasses}
          shouldWrapContentBody={defaultContentBody}
          darkMode={darkMode}
          switchDarkMode={switchDarkMode}
        />
      )}
    </PrivateRoute>
  );
}
