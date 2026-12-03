import React from 'react';
import { render, screen, fireEvent } from '@testing-library/react';
import BaseOrganizationList from '../BaseOrganizationList';

jest.mock('@/modules/dashboard/components', () => ({
  WorkspaceDropDown: ({ options, onChange }) =>
    options.map((o) => (
      <button key={o.value} type="button" onClick={() => onChange(o.value)}>
        {o.name}
      </button>
    )),
}));
jest.mock('@/modules/common/components/OrganizationManager', () => ({ EditOrganization: () => null }));
jest.mock('@/_helpers/useSessionTransferRedirect', () => ({ useSessionTransferRedirect: () => jest.fn() }));
jest.mock('@/_stores/currentSessionStore', () => ({
  useCurrentSessionStore: (select) =>
    select({
      organizations: [
        { id: 'o1', name: 'Dev', slug: 'dev' },
        { id: 'o2', name: 'Team', slug: 'team' },
      ],
      isGettingOrganizations: false,
      actions: { fetchOrganizations: jest.fn() },
    }),
}));
jest.mock('@/_services', () => ({
  authenticationService: { currentSessionValue: { current_organization_id: 'o1', admin: false } },
}));

describe('BaseOrganizationList', () => {
  const { location } = window;
  afterEach(() => {
    window.location = location;
  });
  const at = (pathname) => {
    delete window.location;
    window.location = { ...location, pathname, origin: 'http://localhost' };
  };

  it('opens the same page in the picked workspace', () => {
    at('/dev/workspace-constants');
    render(<BaseOrganizationList />);

    fireEvent.click(screen.getByRole('button', { name: 'Team' }));

    expect(window.location).toBe('/team/workspace-constants');
  });

  it('opens the page a caller names when the current one only makes sense in this workspace', () => {
    at('/dev/storage/6f1c2b9e-3d4a-4e8b-9c7d-1a2b3c4d5e6f');
    render(<BaseOrganizationList switchPath="/dev/storage" />);

    fireEvent.click(screen.getByRole('button', { name: 'Team' }));

    expect(window.location).toBe('/team/storage');
  });
});
