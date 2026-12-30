import React from 'react';
import { render, screen } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import DesktopOnlyRoute from '../DesktopOnlyRoute';

jest.mock('../MobileBlock', () => ({ MobileEmptyState: () => <div>Desktop access only</div> }));
jest.mock('@/_helpers/appUtils', () => ({ isMobileDevice: jest.fn(() => false) }));

const setViewport = (narrow) => {
  window.matchMedia = jest.fn().mockImplementation(() => ({
    matches: narrow,
    addEventListener: jest.fn(),
    removeEventListener: jest.fn(),
  }));
};

const renderGuard = () =>
  render(
    <MemoryRouter>
      <DesktopOnlyRoute>
        <div>page</div>
      </DesktopOnlyRoute>
    </MemoryRouter>
  );

describe('DesktopOnlyRoute', () => {
  afterEach(() => require('@/_helpers/appUtils').isMobileDevice.mockReturnValue(false));

  it('renders the page on a wide desktop window', () => {
    setViewport(false);
    renderGuard();
    expect(screen.getByText('page')).toBeInTheDocument();
  });

  it('shows the desktop-only screen when the window is narrow, whatever the user agent', () => {
    setViewport(true);
    renderGuard();
    expect(screen.getByText('Desktop access only')).toBeInTheDocument();
    expect(screen.queryByText('page')).not.toBeInTheDocument();
  });

  it('shows the desktop-only screen on a mobile device with a wide viewport', () => {
    setViewport(false);
    require('@/_helpers/appUtils').isMobileDevice.mockReturnValue(true);
    renderGuard();
    expect(screen.getByText('Desktop access only')).toBeInTheDocument();
  });
});
