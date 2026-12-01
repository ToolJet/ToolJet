import React from 'react';
import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import useStore from '@/AppBuilder/_stores/store';
import { ManageAppUsers } from '../../ManageAppUsers';

const WARNING = "Anonymous visitors can only see files marked public. Private files won't load in this app.";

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
});
