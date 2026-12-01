import React from 'react';
import { cleanup, render, screen } from '@testing-library/react';
import { MemoryRouter, Route, Routes } from 'react-router-dom';

jest.mock('@/modules/common/helpers', () => ({
  withEditionSpecificModule: () => () => <div>storage module</div>,
}));
jest.mock('@/_ui/TJLoader', () => ({ TJLoader: () => <div>loading</div> }));

const { authenticationService } = require('@/_services');
const { useLicenseStore } = require('@/_stores/licenseStore');
const Storage = require('..').default;

const pageFor = (session, featureAccess) => {
  authenticationService.updateCurrentSession({ super_admin: false, admin: false, ...session });
  useLicenseStore.setState({ featureAccess, featuresLoaded: true });
  render(
    <MemoryRouter initialEntries={['/storage']}>
      <Routes>
        <Route path="/" element={<div>home</div>} />
        <Route path="/storage" element={<Storage />} />
      </Routes>
    </MemoryRouter>
  );
  const text = screen.getByText(/storage module|home/).textContent;
  cleanup();
  return text;
};

describe('Storage route', () => {
  it('opens for builders and admins when the license has storage', () => {
    expect([
      pageFor({ admin: true, role: { name: 'admin' } }, { storage: true }),
      pageFor({ role: { name: 'builder' } }, { storage: true }),
      pageFor({ super_admin: true, role: { name: 'end-user' } }, { storage: true }),
    ]).toEqual(['storage module', 'storage module', 'storage module']);
  });

  it('sends end users home, the same place a missing license does', () => {
    expect([
      pageFor({ role: { name: 'end-user' } }, { storage: true }),
      pageFor({ admin: true, role: { name: 'admin' } }, { storage: false }),
    ]).toEqual(['home', 'home']);
  });
});
