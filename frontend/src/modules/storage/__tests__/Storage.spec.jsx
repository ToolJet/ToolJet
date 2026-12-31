import React, { act } from 'react';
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

  it('loads the license itself when the page is opened directly, instead of waiting forever', async () => {
    authenticationService.updateCurrentSession({ admin: true, super_admin: false, role: { name: 'admin' } });
    const fetchFeatureAccess = jest.fn(() =>
      useLicenseStore.setState({ featureAccess: { storage: true }, featuresLoaded: true })
    );
    const { actions } = useLicenseStore.getState();
    useLicenseStore.setState({
      featureAccess: null,
      featuresLoaded: false,
      actions: { ...actions, fetchFeatureAccess },
    });
    await act(async () => {
      render(
        <MemoryRouter initialEntries={['/storage']}>
          <Routes>
            <Route path="/storage" element={<Storage />} />
          </Routes>
        </MemoryRouter>
      );
    });
    expect({
      fetched: fetchFeatureAccess.mock.calls.length,
      page: screen.getByText(/storage module|loading/).textContent,
    }).toEqual({
      fetched: 1,
      page: 'storage module',
    });
    useLicenseStore.setState({ actions });
  });

  it('sends the user home when the license request fails', async () => {
    authenticationService.updateCurrentSession({
      admin: true,
      super_admin: false,
      role: { name: 'admin' },
      current_organization_id: 'o1',
    });
    const { licenseService } = require('@/_services');
    const failed = jest.spyOn(licenseService, 'getFeatureAccess').mockRejectedValue(new Error('down'));
    const logged = jest.spyOn(console, 'error').mockImplementation(() => {});
    useLicenseStore.setState({ featureAccess: {}, featuresLoaded: false });
    await act(async () => {
      render(
        <MemoryRouter initialEntries={['/storage']}>
          <Routes>
            <Route path="/" element={<div>home</div>} />
            <Route path="/storage" element={<Storage />} />
          </Routes>
        </MemoryRouter>
      );
    });
    expect(screen.getByText(/storage module|loading|home/).textContent).toBe('home');
    failed.mockRestore();
    logged.mockRestore();
  });

  it('sends the user home when the license load ends without an answer, instead of spinning forever', async () => {
    authenticationService.updateCurrentSession({ admin: true, super_admin: false, role: { name: 'admin' } });
    const { actions } = useLicenseStore.getState();
    // A load that another request superseded resolves without marking the features loaded.
    const fetchFeatureAccess = jest.fn(() => Promise.resolve());
    useLicenseStore.setState({ featureAccess: {}, featuresLoaded: false, actions: { ...actions, fetchFeatureAccess } });
    await act(async () => {
      render(
        <MemoryRouter initialEntries={['/storage']}>
          <Routes>
            <Route path="/" element={<div>home</div>} />
            <Route path="/storage" element={<Storage />} />
          </Routes>
        </MemoryRouter>
      );
    });
    expect(screen.getByText(/storage module|loading|home/).textContent).toBe('home');
    useLicenseStore.setState({ actions });
  });
});
