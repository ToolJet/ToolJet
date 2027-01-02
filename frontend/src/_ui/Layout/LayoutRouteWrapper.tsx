import React, { useContext, useEffect, Suspense, useRef } from 'react';
import { Outlet, useLocation } from 'react-router-dom';

import { BreadCrumbContext } from '@/App/BreadCrumbContext';
import { TJLoader } from '@/_ui/TJLoader/TJLoader';
import Layout from './index';

type Guard = React.ComponentType<{ children: React.ReactNode; darkMode?: boolean }>;

type LayoutRouteWrapperProps = {
  darkMode: boolean;
  switchDarkMode: () => void;
  guard?: Guard;
  // Pages that don't use the default content body pass their own, so one mounted shell can serve them all.
  classes?: { contentContainer?: string; contentBody?: string };
  shouldWrapContentBody?: boolean;
  showNewHeader?: boolean;
};

const NoGuard: Guard = ({ children }) => <>{children}</>;

// Pages (matched on the end of the URL path) that render the redesigned header. A page that keeps its state in the
// path after these segments would silently fall back to the old header, so such state belongs in the query string.
const NEW_HEADER_PATHS = ['/workspace-constants', '/database'];

const LayoutRouteWrapper = ({
  darkMode,
  switchDarkMode,
  guard: Guard = NoGuard,
  classes,
  shouldWrapContentBody,
  showNewHeader: showNewHeaderOverride,
}: LayoutRouteWrapperProps) => {
  const location = useLocation();
  const showNewHeader = showNewHeaderOverride ?? NEW_HEADER_PATHS.some((path) => location.pathname.endsWith(path));

  const { updateSidebarNAV } = useContext(BreadCrumbContext) as { updateSidebarNAV: (value: string) => void };

  const initialMountRef = useRef(true);

  // Two places reset the breadcrumb:
  // 1. First mount (e.g. arriving here from a route outside this group, like HomePage): reset
  //    immediately in the effect body, since there's no previous effect instance to clean up yet —
  //    otherwise the breadcrumb from whatever page we came from would linger during the lazy-loaded
  //    page's chunk-loading gap.
  // 2. Every pathname change, including the first one after mount: reset in the cleanup. React runs
  //    every changed component's cleanup (this one, for the OLD pathname) before running any new
  //    effect bodies, so this clears the breadcrumb before the newly-matched page's own
  //    mount/location effect sets its real value — without clobbering it afterwards. Same-page
  //    sub-route navigation (e.g. workspace-settings/users -> workspace-settings/groups) is
  //    unaffected, since that page's own effect re-sets the correct breadcrumb in the same commit,
  //    after this cleanup runs.
  useEffect(() => {
    if (initialMountRef.current) {
      updateSidebarNAV('');
      initialMountRef.current = false;
    }

    return () => {
      updateSidebarNAV('');
    };
  }, [location.pathname]);

  return (
    <Guard darkMode={darkMode}>
      <Layout
        switchDarkMode={switchDarkMode}
        darkMode={darkMode}
        showNewHeader={showNewHeader}
        classes={classes}
        shouldWrapContentBody={shouldWrapContentBody}
      >
        <Suspense fallback={<TJLoader />}>
          <Outlet />
        </Suspense>
      </Layout>
    </Guard>
  );
};

export default LayoutRouteWrapper;
