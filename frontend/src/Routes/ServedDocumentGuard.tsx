import React, { ReactNode, useEffect } from 'react';
import { useLocation } from 'react-router-dom';
import { needsOwnDocument } from '@/_helpers/viewerDocument';

/**
 * Reloads the page when a client-side navigation enters or leaves an app's viewer page, so the server serves (and
 * sandboxes, if it must) the document before any app code runs. Renders nothing until then.
 */
export const ServedDocumentGuard = ({ children }: { children: ReactNode }) => {
  useLocation(); // Re-render on every navigation.
  const path = window.location.pathname;
  const reload = needsOwnDocument(path);
  useEffect(() => {
    if (reload) window.location.replace(window.location.href);
  }, [reload, path]);
  return reload ? null : <>{children}</>;
};
