import '@testing-library/jest-dom';
import React from 'react';
import { render, screen, fireEvent } from '@testing-library/react';

import ViewButton from '../ViewButton';
import { authenticationService } from '@/_services/authentication.service';
import { useLicenseStore } from '@/_stores/licenseStore';
import { useWorkspaceBranchesStore } from '@/_stores/workspaceBranchesStore';

jest.mock('@/_services/authentication.service', () => ({
  authenticationService: { currentSessionValue: null },
}));
jest.mock('@/_stores/licenseStore', () => {
  let state = { featureAccess: {} };
  const useLicenseStore = (selector) => selector(state);
  useLicenseStore.setState = (next) => {
    state = { ...state, ...next };
  };
  return { useLicenseStore };
});
jest.mock('@/_stores/workspaceBranchesStore', () => {
  let state = { currentBranch: null };
  const useWorkspaceBranchesStore = (selector) => selector(state);
  useWorkspaceBranchesStore.setState = (next) => {
    state = { ...state, ...next };
  };
  return { useWorkspaceBranchesStore };
});
jest.mock('@/_helpers/routes', () => ({
  getPrivateRoute: (name, { slug }) => `/ws/apps/${slug}`,
}));
jest.mock('@/_helpers/active-branch', () => ({
  appendBranchName: (url, branch) => (branch ? `${url}?branch=${branch}` : url),
}));

const app = (overrides = {}) => ({
  kind: 'app',
  id: '11111111-1111-1111-1111-111111111111',
  name: 'Orders',
  slug: 'orders',
  actions: { edit: false, launch: null },
  ...overrides,
});

const setSession = (envAccess, permissions = {}) => {
  authenticationService.currentSessionValue = {
    role: { name: 'end-user' },
    app_group_permissions: {
      environment_access: envAccess,
      editable_apps_id: [],
      viewable_apps_id: [],
      is_all_viewable: true,
      ...permissions,
    },
  };
};

describe('ViewButton', () => {
  const open = jest.spyOn(window, 'open').mockImplementation(() => null);
  const setHref = jest.fn();

  beforeAll(() => {
    Object.defineProperty(window, 'location', {
      value: {
        ...window.location,
        set href(url) {
          setHref(url);
        },
      },
      writable: true,
    });
  });

  beforeEach(() => {
    open.mockClear();
    setHref.mockClear();
    useLicenseStore.setState({ featureAccess: { licenseStatus: { isExpired: false, isLicenseValid: true } } });
    useWorkspaceBranchesStore.setState({ currentBranch: null });
    setSession({ development: false, staging: false, production: true, released: true });
  });

  test('renders nothing when the user can edit the app', () => {
    render(<ViewButton appDetails={app({ actions: { edit: true, launch: null } })} appType="front-end" />);

    expect(screen.queryByRole('button')).not.toBeInTheDocument();
  });

  test('renders nothing for workflows', () => {
    render(<ViewButton appDetails={app()} appType="workflow" />);

    expect(screen.queryByRole('button')).not.toBeInTheDocument();
  });

  test('renders nothing when the user has no non-released environment access', () => {
    setSession({ development: false, staging: false, production: false, released: true });
    render(<ViewButton appDetails={app()} appType="front-end" />);

    expect(screen.queryByRole('button')).not.toBeInTheDocument();
  });

  test('renders nothing when the user has no read permission on the app', () => {
    setSession({ development: true, staging: false, production: false, released: true }, { is_all_viewable: false });
    render(<ViewButton appDetails={app()} appType="front-end" />);

    expect(screen.queryByRole('button')).not.toBeInTheDocument();
  });

  test('renders for an app listed in viewable_apps_id', () => {
    setSession(
      { development: true, staging: false, production: false, released: true },
      { is_all_viewable: false, viewable_apps_id: ['11111111-1111-1111-1111-111111111111'] }
    );
    render(<ViewButton appDetails={app()} appType="front-end" />);

    expect(screen.getByRole('button', { name: /preview/i })).toBeInTheDocument();
  });

  test('Preview opens the home page in a new tab with the first accessible environment', () => {
    render(<ViewButton appDetails={app({})} appType="front-end" />);

    fireEvent.click(screen.getByRole('button', { name: /preview/i }));

    expect(open).toHaveBeenCalledWith('/applications/orders/home?env=production', '_blank');
  });

  test('Preview falls back to the home handle and the app id for an invalid slug', () => {
    render(<ViewButton appDetails={app({ slug: 'Not A Slug!' })} appType="front-end" />);

    fireEvent.click(screen.getByRole('button', { name: /preview/i }));

    expect(open).toHaveBeenCalledWith(
      '/applications/11111111-1111-1111-1111-111111111111/home?env=production',
      '_blank'
    );
  });

  test('Preview leaves out the env param on an invalid license', () => {
    useLicenseStore.setState({ featureAccess: { licenseStatus: { isExpired: true, isLicenseValid: false } } });
    render(<ViewButton appDetails={app()} appType="front-end" />);

    fireEvent.click(screen.getByRole('button', { name: /preview/i }));

    expect(open).toHaveBeenCalledWith('/applications/orders/home', '_blank');
  });

  test('module View opens the editor with the active branch, without needing environment access', () => {
    setSession({ development: false, staging: false, production: false, released: false });
    authenticationService.currentSessionValue.module_group_permissions = { is_all_viewable: true };
    useLicenseStore.setState({ featureAccess: { modulesEnabled: true } });
    useWorkspaceBranchesStore.setState({ currentBranch: { name: 'feature-x' } });
    render(<ViewButton appDetails={app()} appType="module" />);

    fireEvent.click(screen.getByRole('button', { name: /view/i }));

    expect(setHref).toHaveBeenCalledWith('/ws/apps/orders?branch=feature-x');
    expect(open).not.toHaveBeenCalled();
  });

  test('module View is named for Cypress after the module', () => {
    authenticationService.currentSessionValue.module_group_permissions = { is_all_viewable: true };
    useLicenseStore.setState({ featureAccess: { modulesEnabled: true } });
    render(<ViewButton appDetails={app()} appType="module" />);

    expect(screen.getByRole('button', { name: /view/i })).toHaveAttribute('data-cy', 'orders-view-button');
  });

  test('module View is disabled while the license does not include modules', () => {
    authenticationService.currentSessionValue.module_group_permissions = { is_all_viewable: true };
    useLicenseStore.setState({ featureAccess: { modulesEnabled: false } });
    render(<ViewButton appDetails={app()} appType="module" />);

    expect(screen.getByRole('button', { name: /view/i })).toBeDisabled();
  });

  test('module View does nothing when `disabled` is removed from the DOM', () => {
    authenticationService.currentSessionValue.module_group_permissions = { is_all_viewable: true };
    useLicenseStore.setState({ featureAccess: { modulesEnabled: false } });
    render(<ViewButton appDetails={app()} appType="module" />);
    const button = screen.getByRole('button', { name: /view/i });
    button.removeAttribute('disabled');

    fireEvent.click(button);

    expect(setHref).not.toHaveBeenCalled();
  });

  test('module View is hidden without read permission on the module', () => {
    authenticationService.currentSessionValue = {
      role: { name: 'end-user' },
      module_group_permissions: { is_all_viewable: false, viewable_apps_id: [] },
    };
    render(<ViewButton appDetails={app()} appType="module" />);

    expect(screen.queryByRole('button')).not.toBeInTheDocument();
  });
});
