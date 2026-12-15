/**
 * Settings pages work only as a tab's own page (SettingsFrameGuard.tsx). Shown inside another page, they offer to open
 * in a new tab instead. Everything else, embedded apps included, still works inside other pages.
 */
import React from 'react';
import { render, screen } from '@/test/test-utils';
import { SettingsFrameGuard } from '../SettingsFrameGuard';

describe('SettingsFrameGuard', () => {
  let top;

  afterEach(() => {
    top?.mockRestore();
    top = undefined;
    window.history.replaceState({}, '', '/');
  });

  const insideAnotherPage = () => {
    top = jest.spyOn(window, 'top', 'get').mockReturnValue({});
  };

  const renderAt = (path) => {
    window.history.replaceState({}, '', path);
    return render(
      <SettingsFrameGuard>
        <div>page content</div>
      </SettingsFrameGuard>,
      { route: path }
    );
  };

  it('shows a settings page in its own tab', () => {
    renderAt('/acme/workspace-settings/users');
    expect(screen.getByText('page content')).toBeInTheDocument();
  });

  it('shows a link to a new tab instead of a settings page inside another page', () => {
    insideAnotherPage();
    renderAt('/acme/workspace-settings/users');
    expect(screen.queryByText('page content')).not.toBeInTheDocument();
    const link = screen.getByRole('link', { name: 'Open settings in a new tab' });
    expect(link).toHaveAttribute('target', '_blank');
    expect(link).toHaveAttribute('rel', expect.stringContaining('noopener'));
  });

  it('keeps other pages working inside another page, like an embedded app', () => {
    insideAnotherPage();
    renderAt('/embed-apps/a1');
    expect(screen.getByText('page content')).toBeInTheDocument();
  });
});
