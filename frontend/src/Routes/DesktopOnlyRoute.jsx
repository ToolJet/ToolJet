import React from 'react';
import { useMobileRouteGuard } from '@/_hooks/useMobileRouteGuard';
import { useIsMobileView } from '@/_hooks/useIsMobileView';
import { MobileEmptyState } from './MobileBlock';

/**
 * Wrapper component that restricts route access on mobile devices
 * and displays an empty state for mobile users
 */
const DesktopOnlyRoute = ({ children, darkMode }) => {
  const { isMobile: isMobileDevice } = useMobileRouteGuard();
  // The Apps and Workflows dashboards switch on the viewport width, so a narrow desktop window is blocked here too.
  const isNarrowViewport = useIsMobileView();

  // Show mobile empty state for desktop-only routes
  if (isMobileDevice || isNarrowViewport) {
    return <MobileEmptyState darkMode={darkMode} />;
  }

  return children;
};

export default DesktopOnlyRoute;
