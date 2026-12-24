import React from 'react';
import { render, screen, act } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';

jest.mock('@/_components/NotificationCenter', () => ({
  NotificationCenter: () => <div data-testid="notifications" />,
}));
jest.mock('@/_components/ToolTip', () => ({ ToolTip: ({ children }) => children }));
jest.mock('@/_ui/Icon/SolidIcons', () => () => null);
jest.mock('@/_helpers/routes', () => ({ getPrivateRoute: (name) => `/ws/${name}` }));
jest.mock('@/_helpers/utils', () => ({ canAccessTooljetDbDashboard: () => false }));
jest.mock('@/_helpers/active-branch', () => ({
  appendBranchName: (path, name) => (name ? `${path}?branch=${name}` : path),
}));
jest.mock('@/modules/dashboard/components', () => ({ SettingsMenu: () => null }));

const { useWorkspaceBranchesStore } = require('@/_stores/workspaceBranchesStore');
const BaseLeftNavSideBar = require('../BaseLeftNavSideBar').default;

describe('BaseLeftNavSideBar', () => {
  // A review inbox once took the bell's place on enterprise, and git-sync notifications had nowhere to
  // show. Reviews now post to the same bell.
  it('should show the notifications bell', () => {
    render(
      <MemoryRouter>
        <BaseLeftNavSideBar
          router={{ pathname: '/ws/home' }}
          checkForUnsavedChanges={jest.fn()}
          canCreateVariableOrConstant={() => false}
          featureAccess={{}}
        />
      </MemoryRouter>
    );

    expect(screen.getByTestId('notifications')).toBeInTheDocument();
  });

  // The branch switch only rewrites the URL (replaceState), so links built at render kept the old
  // `?branch=` and the next dashboard page switched the branch back.
  it('should point links at the new branch after a branch switch', () => {
    useWorkspaceBranchesStore.setState({ currentBranch: { id: 'b1', name: 'main' } });
    render(
      <MemoryRouter>
        <BaseLeftNavSideBar
          router={{ pathname: '/ws/dashboard' }}
          checkForUnsavedChanges={jest.fn()}
          canCreateVariableOrConstant={() => false}
          featureAccess={{}}
          workflowsEnabled
        />
      </MemoryRouter>
    );
    expect(screen.getByLabelText('Workflows')).toHaveAttribute('href', '/ws/workflows?branch=main');

    act(() => useWorkspaceBranchesStore.setState({ currentBranch: { id: 'b2', name: 'feat-branch-1' } }));

    expect(screen.getByLabelText('Workflows')).toHaveAttribute('href', '/ws/workflows?branch=feat-branch-1');
    expect(screen.getByLabelText('Apps')).toHaveAttribute('href', '/ws/dashboard?branch=feat-branch-1');
  });
});
