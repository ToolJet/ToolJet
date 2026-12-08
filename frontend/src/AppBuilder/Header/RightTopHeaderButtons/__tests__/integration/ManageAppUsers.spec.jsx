import React from 'react';
import { act, cleanup, render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import useStore from '@/AppBuilder/_stores/store';
import { ManageAppUsers } from '../../ManageAppUsers';

const WARNING =
  'Once public, everyone using this app, including logged-in members, can only upload through queries that allow it and get links to public files.';

const openShareModal = async ({ isPublic, featureAccess }) => {
  useStore.setState({ license: { featureAccess } });
  render(<ManageAppUsers appId="app-1" slug="my-app" pageHandle="home" isPublic={isPublic} />);
  await userEvent.click(screen.getByRole('button', { name: 'Share' }));
};

describe('the make-public panel of the share modal', () => {
  beforeEach(() => {
    window.public_config = { TOOLJET_HOST: 'http://localhost:8082' };
  });

  afterEach(() => {
    // Unmount first: the modal now follows the store, and the store reset would re-render it without a host.
    cleanup();
    delete window.public_config;
  });

  it('shows the storage warning when the app is public and storage is licensed', async () => {
    await openShareModal({ isPublic: true, featureAccess: { storage: true } });

    expect(screen.getByText(WARNING)).toBeInTheDocument();
  });

  it('hides it otherwise', async () => {
    await openShareModal({ isPublic: false, featureAccess: { storage: true } });
    expect(screen.queryByText(WARNING)).not.toBeInTheDocument();
  });

  it('hides it when the app is public but storage is not licensed (CE: empty featureAccess)', async () => {
    await openShareModal({ isPublic: true, featureAccess: {} });
    expect(screen.queryByText(WARNING)).not.toBeInTheDocument();
  });

  it('shows it once the license loads after the modal opened', async () => {
    await openShareModal({ isPublic: true, featureAccess: {} });
    act(() => useStore.setState({ license: { featureAccess: { storage: true } } }));
    expect(screen.getByText(WARNING)).toBeInTheDocument();
  });
});
