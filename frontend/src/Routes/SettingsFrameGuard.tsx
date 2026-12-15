import React, { ReactNode } from 'react';
import { useLocation } from 'react-router-dom';
import { isSettingsPage, isTopLevelDocument } from '@/_helpers/pageKinds';

/**
 * Settings pages work only as their tab's own page. Shown inside another page, they show a link to open them in a tab
 * of their own instead, so the page around them can't read or use them. Everything else, embedded apps included, still
 * works inside other pages.
 */
export const SettingsFrameGuard = ({ children }: { children: ReactNode }) => {
  useLocation(); // Re-render on every navigation.
  if (isTopLevelDocument() || !isSettingsPage(window.location.pathname)) return <>{children}</>;
  return (
    <div
      data-cy="settings-in-another-page"
      className="tw-flex tw-flex-col tw-items-center tw-justify-center tw-gap-2 tw-h-screen tw-text-default"
    >
      <p className="tw-font-title-default tw-m-0">Settings can&apos;t be shown inside another page.</p>
      <a
        className="tw-font-body-default tw-text-accent"
        href={window.location.href}
        target="_blank"
        rel="noopener noreferrer"
      >
        Open settings in a new tab
      </a>
    </div>
  );
};
