import React, { Suspense } from 'react';
import { act, render, screen } from '@testing-library/react';
import { MemoryRouter, Route, Routes, useNavigate } from 'react-router-dom';

import { BreadCrumbContext } from '@/App/BreadCrumbContext';
import AppsDashboardRoute from '../AppsDashboardRoute';

const mockLayout = jest.fn();
const mockLayoutMounted = jest.fn();
const mockMobile = { isMobile: false };

// The real Layout pulls in the whole shell; only how the route mounts it is under test.
jest.mock('@/_ui/Layout', () => {
  const { useEffect } = jest.requireActual('react');
  return (props: { children: React.ReactNode }) => {
    useEffect(() => {
      mockLayoutMounted();
    }, []);
    mockLayout(props);
    return <div data-testid="layout">{props.children}</div>;
  };
});
jest.mock('../PrivateRoute', () => ({
  PrivateRoute: ({ children }: { children: React.ReactNode }) => <>{children}</>,
}));
jest.mock('@/_hooks/useMobileRouteGuard', () => ({ useMobileRouteGuard: () => mockMobile }));
jest.mock('@/pages/AppsDashboard/MobileView/MobileAppsDashboard', () => ({
  __esModule: true,
  default: () => <div>mobile dashboard</div>,
}));
jest.mock('../MobileBlock', () => ({ MobileEmptyState: () => <div>desktop only</div> }));

let navigate: (to: string) => void;
const Page = ({ name }: { name: string }) => {
  navigate = useNavigate();
  return <div>{name}</div>;
};

let resolveLazy: () => void;
// Rebuilt per test: React caches a resolved lazy component, so a shared one would only suspend once.
let LazyPage: React.ComponentType;
const makeLazyPage = () =>
  React.lazy(
    () =>
      new Promise<{ default: React.ComponentType }>((resolve) => {
        resolveLazy = () => resolve({ default: () => <div>database page</div> });
      })
  );

function renderAt(path: string) {
  return render(
    <BreadCrumbContext.Provider value={{ updateSidebarNAV: jest.fn() } as never}>
      <MemoryRouter initialEntries={[path]}>
        <Suspense fallback={<div>outer fallback</div>}>
          <Routes>
            <Route element={<AppsDashboardRoute darkMode={false} switchDarkMode={() => {}} />}>
              <Route path="/ws" element={<Page name="apps" />} />
              <Route path="/ws/modules" element={<Page name="modules" />} />
              <Route path="/ws/database" element={<LazyPage />} />
              <Route path="/ws/data-sources" element={<Page name="data sources" />} />
            </Route>
          </Routes>
        </Suspense>
      </MemoryRouter>
    </BreadCrumbContext.Provider>
  );
}

const lastLayoutProps = () => mockLayout.mock.calls[mockLayout.mock.calls.length - 1][0];

beforeEach(() => {
  jest.clearAllMocks();
  LazyPage = makeLazyPage();
  mockMobile.isMobile = false;
});

describe('AppsDashboardRoute shell', () => {
  test('mounts Layout once across dashboards, database and data sources', async () => {
    renderAt('/ws');

    for (const path of ['/ws/modules', '/ws/database', '/ws/data-sources', '/ws']) {
      act(() => navigate(path));
      if (path === '/ws/database') await act(async () => resolveLazy());
    }

    expect(mockLayoutMounted).toHaveBeenCalledTimes(1);
  });

  test('keeps the shell on screen while a lazy page loads', () => {
    renderAt('/ws/database');

    expect(screen.queryByText('outer fallback')).toBeNull();
    expect(screen.queryByTestId('layout')).not.toBeNull();
  });

  test.each(['/ws', '/ws/modules', '/ws/data-sources'])('%s uses the full-height, unwrapped content body', (path) => {
    renderAt(path);

    expect(lastLayoutProps()).toMatchObject({ showNewHeader: true, shouldWrapContentBody: false });
    expect(lastLayoutProps().classes).toBeDefined();
  });

  test('database keeps the wrapped content body with no classes', async () => {
    renderAt('/ws/database');
    await act(async () => resolveLazy());

    expect(lastLayoutProps()).toMatchObject({ showNewHeader: true, shouldWrapContentBody: true });
    expect(lastLayoutProps().classes).toBeUndefined();
  });

  test('mobile shows the dashboard at the root and the desktop-only state elsewhere', async () => {
    mockMobile.isMobile = true;
    const { unmount } = renderAt('/ws');
    expect(await screen.findByText('mobile dashboard')).not.toBeNull();
    unmount();

    renderAt('/ws/database');
    expect(screen.queryByText('desktop only')).not.toBeNull();
  });
});
