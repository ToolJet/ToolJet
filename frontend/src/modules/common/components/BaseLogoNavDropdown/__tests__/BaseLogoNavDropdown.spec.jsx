import React from 'react';
import { render, screen, userEvent, cleanup } from '@/test/test-utils';
import BaseLogoNavDropdown from '../BaseLogoNavDropdown';

jest.mock('@/_components/AppLogo', () => () => <span>logo</span>);

const { authenticationService } = require('@/_services');

const menuFor = async (session, props) => {
  authenticationService.updateCurrentSession({ admin: false, super_admin: false, ...session });
  render(<BaseLogoNavDropdown {...props} />);
  await userEvent.click(screen.getByText('logo'));
  const storage = screen.queryByRole('link', { name: 'Storage' });
  const result = storage ? storage.getAttribute('href') : null;
  cleanup();
  return result;
};

describe('BaseLogoNavDropdown', () => {
  it('links to Storage for builders and admins when the App Builder says Storage is on', async () => {
    expect([
      await menuFor({ admin: true, role: { name: 'admin' }, current_organization_slug: 'ws' }, { showStorage: true }),
      await menuFor({ role: { name: 'builder' }, current_organization_slug: 'ws' }, { showStorage: true }),
    ]).toEqual([expect.stringMatching(/\/storage$/), expect.stringMatching(/\/storage$/)]);
  });

  it('leaves Storage out without the license, for end users, and by default', async () => {
    expect([
      await menuFor({ admin: true, role: { name: 'admin' } }, { showStorage: false }),
      await menuFor({ role: { name: 'end-user' } }, { showStorage: true }),
      await menuFor({ admin: true, role: { name: 'admin' } }, {}),
    ]).toEqual([null, null, null]);
  });
});
