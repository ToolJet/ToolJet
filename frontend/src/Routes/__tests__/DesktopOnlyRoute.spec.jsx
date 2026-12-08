import React from 'react';
import { render, screen } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import DesktopOnlyRoute from '../DesktopOnlyRoute';

jest.mock('../MobileBlock', () => ({ MobileEmptyState: () => <div>desktop-only screen</div> }));

const IPHONE = 'Mozilla/5.0 (iPhone; CPU iPhone OS 17_0 like Mac OS X) AppleWebKit/605.1.15';

const renderDatabaseRoute = () =>
  render(
    <MemoryRouter initialEntries={['/ws/database']}>
      <DesktopOnlyRoute>
        <div>database page</div>
      </DesktopOnlyRoute>
    </MemoryRouter>
  );

describe('DesktopOnlyRoute on the database page', () => {
  const originalAgent = window.navigator.userAgent;
  afterEach(() => {
    Object.defineProperty(window.navigator, 'userAgent', { value: originalAgent, configurable: true });
  });

  test('should show the desktop-only screen on a phone', () => {
    Object.defineProperty(window.navigator, 'userAgent', { value: IPHONE, configurable: true });
    renderDatabaseRoute();
    expect(screen.getByText('desktop-only screen')).toBeInTheDocument();
    expect(screen.queryByText('database page')).not.toBeInTheDocument();
  });

  test('should show the page on a desktop browser', () => {
    renderDatabaseRoute();
    expect(screen.getByText('database page')).toBeInTheDocument();
  });
});
