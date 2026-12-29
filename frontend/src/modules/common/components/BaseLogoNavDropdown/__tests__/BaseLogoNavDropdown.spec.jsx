import React from 'react';
import { render, screen, fireEvent } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import BaseLogoNavDropdown from '../BaseLogoNavDropdown';

jest.mock('@/_components/AppLogo', () => ({
  __esModule: true,
  default: () => <span data-testid="app-logo" />,
}));

jest.mock('@/_services', () => ({
  authenticationService: { currentSessionValue: { current_organization_slug: 'ws1', admin: false } },
}));
jest.mock('@/_services/authentication.service', () => ({
  authenticationService: { currentSessionValue: { current_organization_slug: 'ws1', admin: false } },
}));

const renderAndOpen = async (type) => {
  render(
    <MemoryRouter>
      <BaseLogoNavDropdown type={type} />
    </MemoryRouter>
  );
  fireEvent.click(screen.getByTestId('app-logo'));
  return (await screen.findByText(/^Back to /)).closest('a');
};

// Back link for each supported app type.
describe('BaseLogoNavDropdown back link', () => {
  test.each([
    ['front-end', 'Back to apps', '/ws1'],
    ['module', 'Back to modules', '/ws1/modules'],
    ['workflow', 'Back to workflows', '/ws1/workflows'],
  ])('%s -> "%s" linking to %s', async (type, text, href) => {
    const link = await renderAndOpen(type);
    expect(link).toHaveTextContent(text);
    expect(link).toHaveAttribute('href', href);
  });
});

describe('BaseLogoNavDropdown Storage link', () => {
  const storageLinkFor = (session, props) => {
    // The component and the access helper import the service from different paths; both are mocked above.
    require('@/_services').authenticationService.currentSessionValue = session;
    require('@/_services/authentication.service').authenticationService.currentSessionValue = session;
    const { unmount } = render(
      <MemoryRouter>
        <BaseLogoNavDropdown {...props} />
      </MemoryRouter>
    );
    fireEvent.click(screen.getByTestId('app-logo'));
    const href = screen.queryByText('Storage')?.closest('a').getAttribute('href') ?? null;
    unmount();
    return href;
  };

  it('links to Storage for builders and admins when the App Builder says Storage is on', () => {
    expect([
      storageLinkFor({ admin: true, role: { name: 'admin' }, current_organization_slug: 'ws1' }, { showStorage: true }),
      storageLinkFor({ role: { name: 'builder' }, current_organization_slug: 'ws1' }, { showStorage: true }),
    ]).toEqual(['/ws1/storage', '/ws1/storage']);
  });

  it('leaves Storage out without the license, for end users, and by default', () => {
    expect([
      storageLinkFor({ admin: true, role: { name: 'admin' } }, { showStorage: false }),
      storageLinkFor({ role: { name: 'end-user' } }, { showStorage: true }),
      storageLinkFor({ admin: true, role: { name: 'admin' } }, {}),
    ]).toEqual([null, null, null]);
  });
});
